import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T23 covers quotation conversion and the invoice read API. A throwaway
// PostgreSQL database keeps these tests away from the development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_invoices_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "invoices-user",
    password: "invoices-password",
};

let admin;
let app;
let prisma;
let agent;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function futureDate(days = 365) {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function pastDate(days = 1) {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function productPayload(overrides = {}) {
    return {
        name: "Solar Panel",
        sku: `PANEL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        onHand: 20,
        lowStockThreshold: 5,
        unitCost: "120.50",
        unitPrice: "180.00",
        defaultWarrantyMonths: 12,
        ...overrides,
    };
}

async function createCustomer(overrides = {}) {
    const response = await agent.post("/api/customers").send({
        name: "Ada Solar",
        email: "ada@example.com",
        phone: "+63 917 555 0100",
        address: "12 Sunrise Road, Manila",
        ...overrides,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function createProduct(overrides = {}) {
    const response = await agent
        .post("/api/products")
        .send(productPayload(overrides));

    expect(response.status).toBe(201);

    return response.body;
}

async function createQuotation(customerId, items, overrides = {}) {
    const response = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
        notes: "Supply and install",
        items,
        ...overrides,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function approveQuotation(quotationId) {
    const response = await agent
        .post(`/api/quotations/${quotationId}/approve`)
        .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" });

    expect(response.status).toBe(200);

    return response.body;
}

async function createApprovedQuotation(customerId, items, overrides = {}) {
    const quotation = await createQuotation(customerId, items, overrides);
    await approveQuotation(quotation.id);

    return quotation;
}

async function convertQuotation(quotationId) {
    return agent.post(`/api/quotations/${quotationId}/convert`);
}

function approveInvoice(invoiceId) {
    return agent.post(`/api/invoices/${invoiceId}/approve`);
}

async function voidInvoice(invoiceId, reason) {
    return agent
        .post(`/api/invoices/${invoiceId}/void`)
        .send(reason === undefined ? {} : { reason });
}

let installationSequence = 0;

async function createInstallationFixture(invoice, overrides = {}) {
    installationSequence += 1;

    return prisma.installation.create({
        data: {
            number: `INS-TEST-${process.pid}-${installationSequence}`,
            customerId: invoice.customerId,
            invoiceId: invoice.id,
            status: overrides.status ?? "PENDING",
            items: {
                create: [
                    {
                        productId: invoice.items[0].productId,
                        invoiceItemId: invoice.items[0].id,
                        quantity: invoice.items[0].quantity,
                        releasedQty: overrides.releasedQty ?? 0,
                        consumedQty: overrides.consumedQty ?? 0,
                        returnedQty: overrides.returnedQty ?? 0,
                        damagedQty: overrides.damagedQty ?? 0,
                    },
                ],
            },
        },
        include: { items: true },
    });
}

async function clearBusinessData() {
    await prisma.warranty.deleteMany();
    await prisma.installationItem.deleteMany();
    await prisma.installation.deleteMany();
    await prisma.invoiceItem.deleteMany();
    await prisma.invoice.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.activity.deleteMany();
    await prisma.inventoryMovement.deleteMany();
    await prisma.product.deleteMany();
    await prisma.customer.deleteMany();
}

beforeAll(async () => {
    admin = new Client({ connectionString: adminConnectionString() });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);

    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${databaseName}`;

    execFileSync("npx", ["prisma", "migrate", "deploy"], {
        cwd: serverDirectory,
        env: { ...process.env, DATABASE_URL: url.toString() },
        stdio: "pipe",
    });

    process.env.DATABASE_URL = url.toString();

    ({ prisma } = await import("../lib/prisma.js"));
    ({ app } = await import("../src/app.js"));

    await prisma.user.create({
        data: {
            username: credentials.username,
            passwordHash: await bcrypt.hash(credentials.password, 10),
        },
    });

    agent = request.agent(app);
    await agent.post("/api/auth/login").send(credentials).expect(200);
}, 60000);

beforeEach(async () => {
    await clearBusinessData();
});

afterAll(async () => {
    await app?.locals.sessionStore?.close?.();
    await prisma?.$disconnect();

    if (admin) {
        await admin.query(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
            [databaseName],
        );
        await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
        await admin.end();
    }
});

describe("invoice route authentication", () => {
    it("requires a session for every invoice endpoint", async () => {
        const responses = await Promise.all([
            request(app).get("/api/invoices"),
            request(app).get("/api/invoices/1"),
            request(app).post("/api/invoices/1/approve"),
            request(app).post("/api/invoices/1/void").send({ reason: "x" }),
            request(app).post("/api/quotations/1/convert"),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});

describe("quotation conversion", () => {
    it("creates a PENDING invoice and marks the quotation converted", async () => {
        const customer = await createCustomer();
        const panel = await createProduct();
        const inverter = await createProduct({
            name: "Inverter",
            unitPrice: "25.50",
        });

        const quotation = await createQuotation(customer.id, [
            { productId: panel.id, quantity: 2 },
            { productId: inverter.id, quantity: 3 },
        ]);

        await approveQuotation(quotation.id);

        const response = await convertQuotation(quotation.id);

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            status: "PENDING",
            customerId: customer.id,
            quotationId: quotation.id,
            quotationNumber: quotation.number,
            itemCount: 2,
            total: "436.50",
            reservedQty: 0,
            consumedQty: 0,
            hasShortage: false,
            approvedAt: null,
            voidedAt: null,
        });
        expect(response.body.number).toMatch(/^INV-\d{4}-0001$/);
        expect(response.body.customer).toMatchObject({
            id: customer.id,
            name: customer.name,
        });
        expect(response.body.items[0]).toMatchObject({
            productId: panel.id,
            nameSnapshot: panel.name,
            quantity: 2,
            unitPrice: "180.00",
            reservedQty: 0,
            consumedQty: 0,
            hasShortage: false,
        });
        expect(response.body.items[1]).toMatchObject({
            productId: inverter.id,
            nameSnapshot: "Inverter",
            quantity: 3,
            unitPrice: "25.50",
            lineTotal: "76.50",
        });

        const updatedQuotation = await agent.get(
            `/api/quotations/${quotation.id}`,
        );

        expect(updatedQuotation.body.status).toBe("CONVERTED");

        const invoices = await prisma.invoice.findMany();
        expect(invoices).toHaveLength(1);

        const activity = await prisma.activity.findFirst({
            where: { type: "INVOICE_ISSUED", entityId: response.body.id },
        });

        expect(activity).not.toBeNull();
        expect(activity.metadata).toMatchObject({
            invoiceNumber: response.body.number,
            quotationId: quotation.id,
            quotationNumber: quotation.number,
            itemCount: 2,
            total: "436.50",
        });
    });

    it("rejects a second conversion of the same quotation", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const first = await convertQuotation(quotation.id);
        expect(first.status).toBe(201);

        const second = await convertQuotation(quotation.id);

        expect(second.status).toBe(409);
        expect(second.body.error.code).toBe("INVALID_STATE");
        expect(await prisma.invoice.count()).toBe(1);
    });

    it("rejects conversion of a draft or rejected quotation", async () => {
        const customer = await createCustomer();
        const product = await createProduct();

        const draft = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const draftResponse = await convertQuotation(draft.id);

        expect(draftResponse.status).toBe(409);
        expect(draftResponse.body.error.code).toBe("INVALID_STATE");

        await approveQuotation(draft.id);
        await agent
            .post(`/api/quotations/${draft.id}/reject`)
            .expect(200);

        const rejectedResponse = await convertQuotation(draft.id);

        expect(rejectedResponse.status).toBe(409);
        expect(rejectedResponse.body.error.code).toBe("INVALID_STATE");
        expect(await prisma.invoice.count()).toBe(0);
    });

    it("blocks an expired quotation until validity is extended", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: pastDate() })
            .expect(200);

        const blocked = await convertQuotation(quotation.id);

        expect(blocked.status).toBe(409);
        expect(blocked.body.error.code).toBe("INVALID_STATE");
        expect(blocked.body.error.details).toEqual([
            {
                field: "validUntil",
                message:
                    "Quotation has expired; extend its validity before conversion",
            },
        ]);
        expect(await prisma.invoice.count()).toBe(0);

        await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: futureDate() })
            .expect(200);

        const converted = await convertQuotation(quotation.id);
        expect(converted.status).toBe(201);
    });

    it("keeps invoice snapshots stable after product changes", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const converted = await convertQuotation(quotation.id);
        expect(converted.status).toBe(201);

        await agent
            .patch(`/api/products/${product.id}`)
            .send({ name: "Renamed Panel", unitPrice: "999.00" })
            .expect(200);

        const detail = await agent.get(`/api/invoices/${converted.body.id}`);

        expect(detail.status).toBe(200);
        expect(detail.body.items[0]).toMatchObject({
            nameSnapshot: product.name,
            unitPrice: "180.00",
            lineTotal: "360.00",
        });
        expect(detail.body.total).toBe("360.00");
    });

    it("uses sequential yearly invoice numbers", async () => {
        const customer = await createCustomer();
        const product = await createProduct();

        const firstQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const secondQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const first = await convertQuotation(firstQuote.id);
        const second = await convertQuotation(secondQuote.id);

        const year = new Date().getUTCFullYear();

        expect(first.body.number).toBe(`INV-${year}-0001`);
        expect(second.body.number).toBe(`INV-${year}-0002`);
    });

    it("returns 404 for an unknown quotation and 400 for a malformed id", async () => {
        const missing = await convertQuotation(999999);
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const malformed = await convertQuotation("abc");
        expect(malformed.status).toBe(400);
        expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("invoice reads", () => {
    it("returns an invoice with items and reservation aggregates", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 4 },
        ]);
        const converted = await convertQuotation(quotation.id);

        const response = await agent.get(`/api/invoices/${converted.body.id}`);

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: converted.body.id,
            number: converted.body.number,
            status: "PENDING",
            customerId: customer.id,
            quotationId: quotation.id,
            quotationNumber: quotation.number,
            itemCount: 1,
            total: "720.00",
            reservedQty: 0,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
            hasShortage: false,
        });
        expect(response.body.canVoid).toBe(true);
        expect(response.body.voidBlockers).toEqual([]);
        expect(response.body.items[0]).toMatchObject({
            quantity: 4,
            unitPrice: "180.00",
            reservedQty: 0,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
        });
    });

    it("computes hasShortage from approved reservations", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 5 },
        ]);
        const converted = await convertQuotation(quotation.id);

        await prisma.invoice.update({
            where: { id: converted.body.id },
            data: { status: "APPROVED", approvedAt: new Date() },
        });
        await prisma.invoiceItem.update({
            where: { id: converted.body.items[0].id },
            data: { reservedQty: 3 },
        });

        const partial = await agent.get(`/api/invoices/${converted.body.id}`);

        expect(partial.body.hasShortage).toBe(true);
        expect(partial.body.items[0]).toMatchObject({
            reservedQty: 3,
            remainingDemand: 2,
            hasShortage: true,
        });

        await prisma.invoiceItem.update({
            where: { id: converted.body.items[0].id },
            data: { reservedQty: 5 },
        });

        const complete = await agent.get(`/api/invoices/${converted.body.id}`);

        expect(complete.body.hasShortage).toBe(false);
        expect(complete.body.items[0]).toMatchObject({
            reservedQty: 5,
            remainingDemand: 0,
            hasShortage: false,
        });
    });

    it("lists invoices newest-first with customer and status filters", async () => {
        const firstCustomer = await createCustomer({ name: "Ada Solar" });
        const secondCustomer = await createCustomer({ name: "Grace Wind" });
        const product = await createProduct();

        const firstQuote = await createApprovedQuotation(firstCustomer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const secondQuote = await createApprovedQuotation(secondCustomer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const firstInvoice = await convertQuotation(firstQuote.id);
        const secondInvoice = await convertQuotation(secondQuote.id);

        const all = await agent.get("/api/invoices");

        expect(all.status).toBe(200);
        expect(all.body.total).toBe(2);
        expect(all.body.items.map((invoice) => invoice.id)).toEqual([
            secondInvoice.body.id,
            firstInvoice.body.id,
        ]);

        const byCustomer = await agent
            .get("/api/invoices")
            .query({ customerId: firstCustomer.id });

        expect(byCustomer.body.total).toBe(1);
        expect(byCustomer.body.items[0].id).toBe(firstInvoice.body.id);

        const byStatus = await agent
            .get("/api/invoices")
            .query({ status: "pending" });

        expect(byStatus.body.total).toBe(2);

        const approved = await agent
            .get("/api/invoices")
            .query({ status: "APPROVED" });

        expect(approved.body.total).toBe(0);
    });

    it("filters by computed shortage", async () => {
        const customer = await createCustomer();
        const product = await createProduct();

        const shortQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 5 },
        ]);
        const coveredQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 5 },
        ]);

        const shortInvoice = await convertQuotation(shortQuote.id);
        const coveredInvoice = await convertQuotation(coveredQuote.id);

        for (const [invoice, reservedQty] of [
            [shortInvoice.body, 2],
            [coveredInvoice.body, 5],
        ]) {
            await prisma.invoice.update({
                where: { id: invoice.id },
                data: { status: "APPROVED", approvedAt: new Date() },
            });
            await prisma.invoiceItem.update({
                where: { id: invoice.items[0].id },
                data: { reservedQty },
            });
        }

        const withShortage = await agent
            .get("/api/invoices")
            .query({ shortage: "true" });

        expect(withShortage.status).toBe(200);
        expect(withShortage.body.total).toBe(1);
        expect(withShortage.body.items[0].id).toBe(shortInvoice.body.id);

        const withoutShortage = await agent
            .get("/api/invoices")
            .query({ shortage: "false" });

        expect(withoutShortage.status).toBe(200);
        expect(withoutShortage.body.total).toBe(1);
        expect(withoutShortage.body.items[0].id).toBe(coveredInvoice.body.id);
    });

    it("paginates with a default of 20 and a maximum of 100", async () => {
        const customer = await prisma.customer.create({
            data: { name: "Bulk Customer", address: "1 Main Street" },
        });

        for (let index = 1; index <= 21; index += 1) {
            await prisma.invoice.create({
                data: {
                    number: `INV-2026-${String(9000 + index)}`,
                    customerId: customer.id,
                    status: "PENDING",
                },
            });
        }

        const firstPage = await agent.get("/api/invoices");

        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(21);
        expect(firstPage.body.items).toHaveLength(20);

        const secondPage = await agent.get("/api/invoices").query({ page: 2 });

        expect(secondPage.body.items).toHaveLength(1);

        const tooLarge = await agent.get("/api/invoices").query({ limit: 101 });

        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("has no update or delete endpoints", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const converted = await convertQuotation(quotation.id);

        const patch = await agent
            .patch(`/api/invoices/${converted.body.id}`)
            .send({ status: "APPROVED" });
        const remove = await agent.delete(`/api/invoices/${converted.body.id}`);

        expect(patch.status).toBe(404);
        expect(remove.status).toBe(404);
    });

    it("validates filters and ids", async () => {
        const badStatus = await agent
            .get("/api/invoices")
            .query({ status: "BOGUS" });
        const badCustomer = await agent
            .get("/api/invoices")
            .query({ customerId: "abc" });
        const badShortage = await agent
            .get("/api/invoices")
            .query({ shortage: "yes" });

        for (const response of [badStatus, badCustomer, badShortage]) {
            expect(response.status).toBe(400);
            expect(response.body.error.code).toBe("VALIDATION_ERROR");
        }

        const malformed = await agent.get("/api/invoices/abc");
        expect(malformed.status).toBe(400);

        const missing = await agent.get("/api/invoices/999999");
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");
    });
});

describe("invoice approval and reservation", () => {
    it("approves in FIFO order, reserves stock, and reports shortages", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 3 });

        const firstQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);
        const secondQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const first = await convertQuotation(firstQuote.id);
        const second = await convertQuotation(secondQuote.id);

        const firstApproval = await approveInvoice(first.body.id);

        expect(firstApproval.status).toBe(200);
        expect(firstApproval.body.invoice).toMatchObject({
            id: first.body.id,
            status: "APPROVED",
            approvedAt: expect.any(String),
            reservedQty: 2,
            hasShortage: false,
        });
        expect(firstApproval.body.invoice.items[0]).toMatchObject({
            reservedQty: 2,
            remainingDemand: 0,
        });
        expect(firstApproval.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: first.body.id,
                quantity: 2,
            }),
        ]);

        const secondApproval = await approveInvoice(second.body.id);

        expect(secondApproval.status).toBe(200);
        expect(secondApproval.body.invoice).toMatchObject({
            status: "APPROVED",
            reservedQty: 1,
            hasShortage: true,
        });
        expect(secondApproval.body.invoice.items[0]).toMatchObject({
            reservedQty: 1,
            remainingDemand: 1,
            hasShortage: true,
        });
        expect(secondApproval.body.allocation.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: second.body.id,
                quantity: 1,
            }),
        ]);

        const storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });

        expect(storedProduct).toMatchObject({
            onHand: 3,
            reserved: 3,
        });

        const reserveMovements = await prisma.inventoryMovement.findMany({
            where: { type: "RESERVE" },
            orderBy: { id: "asc" },
        });

        expect(reserveMovements).toHaveLength(2);
        expect(reserveMovements[0]).toMatchObject({
            productId: product.id,
            quantity: 2,
            referenceType: "INVOICE",
            referenceId: first.body.id,
        });
        expect(reserveMovements[1]).toMatchObject({
            productId: product.id,
            quantity: 1,
            referenceType: "INVOICE",
            referenceId: second.body.id,
        });

        const reservationEvents = await prisma.activity.findMany({
            where: { type: "INVENTORY_RESERVATION" },
        });

        expect(reservationEvents).toHaveLength(2);
    });

    it("clears a shortage when new stock is received", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 2 });
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 5 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        await approveInvoice(invoice.body.id).expect(200);

        const short = await agent.get(`/api/invoices/${invoice.body.id}`);
        expect(short.body).toMatchObject({
            status: "APPROVED",
            reservedQty: 2,
            hasShortage: true,
        });

        const receipt = await agent
            .post("/api/inventory/stock-in")
            .send({ productId: product.id, quantity: 3 });

        expect(receipt.status).toBe(201);
        expect(receipt.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: invoice.body.id,
                quantity: 3,
            }),
        ]);

        const cleared = await agent.get(`/api/invoices/${invoice.body.id}`);

        expect(cleared.body).toMatchObject({
            reservedQty: 5,
            hasShortage: false,
        });
        expect(cleared.body.items[0]).toMatchObject({
            reservedQty: 5,
            remainingDemand: 0,
            hasShortage: false,
        });

        const storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 5, reserved: 5 });
    });

    it("rejects approval from non-pending states and invalid ids", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        await approveInvoice(invoice.body.id).expect(200);

        const repeated = await approveInvoice(invoice.body.id);
        expect(repeated.status).toBe(409);
        expect(repeated.body.error.code).toBe("INVALID_STATE");

        const missing = await approveInvoice(999999);
        expect(missing.status).toBe(404);

        const malformed = await approveInvoice("abc");
        expect(malformed.status).toBe(400);
        expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("invoice voiding", () => {
    it("releases remaining reservations, retains history, and records activity", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 5 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        await approveInvoice(invoice.body.id).expect(200);

        const itemId = invoice.body.items[0].id;

        // Simulate reconciliation history: two units remain reserved while one
        // unit each was consumed, returned, and damaged.
        await prisma.invoiceItem.update({
            where: { id: itemId },
            data: {
                reservedQty: 2,
                consumedQty: 1,
                returnedQty: 1,
                damagedQty: 1,
            },
        });
        await prisma.product.update({
            where: { id: product.id },
            data: { reserved: 2 },
        });

        const response = await voidInvoice(
            invoice.body.id,
            "  Customer cancelled  ",
        );

        expect(response.status).toBe(200);
        expect(response.body.invoice).toMatchObject({
            id: invoice.body.id,
            status: "VOID",
            voidReason: "Customer cancelled",
            voidedAt: expect.any(String),
            reservedQty: 0,
            consumedQty: 1,
            returnedQty: 1,
            damagedQty: 1,
            hasShortage: false,
        });
        expect(response.body.invoice.items[0]).toMatchObject({
            reservedQty: 0,
            consumedQty: 1,
            returnedQty: 1,
            damagedQty: 1,
        });

        const storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 5, reserved: 0 });

        const returnMovement = await prisma.inventoryMovement.findFirst({
            where: { type: "RETURN", referenceId: invoice.body.id },
        });
        expect(returnMovement).toMatchObject({
            quantity: 2,
            referenceType: "INVOICE",
        });

        const activity = await prisma.activity.findFirst({
            where: { type: "INVOICE_VOIDED", entityId: invoice.body.id },
        });
        expect(activity).not.toBeNull();
        expect(activity.metadata).toMatchObject({
            invoiceNumber: invoice.body.number,
            reason: "Customer cancelled",
            releasedQuantity: 2,
            itemCount: 1,
            total: "900.00",
        });

        const detail = await agent.get(`/api/invoices/${invoice.body.id}`);
        expect(detail.body.status).toBe("VOID");

        const repeated = await voidInvoice(invoice.body.id, "Again");
        expect(repeated.status).toBe(409);
        expect(repeated.body.error.code).toBe("INVALID_STATE");

        const approveAfterVoid = await approveInvoice(invoice.body.id);
        expect(approveAfterVoid.status).toBe(409);
        expect(approveAfterVoid.body.error.code).toBe("INVALID_STATE");
    });

    it("voids a pending invoice without touching stock", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 4 });
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        const response = await voidInvoice(invoice.body.id, "Wrong customer");

        expect(response.status).toBe(200);
        expect(response.body.invoice).toMatchObject({
            status: "VOID",
            reservedQty: 0,
            voidReason: "Wrong customer",
        });
        expect(response.body.allocation.allocated).toEqual([]);

        const storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 4, reserved: 0 });

        expect(
            await prisma.inventoryMovement.count({ where: { type: "RETURN" } }),
        ).toBe(0);
        expect(
            await prisma.activity.count({ where: { type: "INVOICE_VOIDED" } }),
        ).toBe(1);
    });

    it("requires a reason and leaves the invoice unchanged when rejected", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        for (const reason of [undefined, "", "   "]) {
            const response = await voidInvoice(invoice.body.id, reason);
            expect(response.status).toBe(400);
            expect(response.body.error.code).toBe("VALIDATION_ERROR");
        }

        const detail = await agent.get(`/api/invoices/${invoice.body.id}`);
        expect(detail.body).toMatchObject({
            status: "PENDING",
            voidedAt: null,
            voidReason: null,
        });
    });

    it("blocks void while a linked installation is active", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 3 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        await approveInvoice(invoice.body.id).expect(200);

        const installation = await createInstallationFixture(invoice.body, {
            status: "PENDING",
        });

        for (const status of ["PENDING", "SCHEDULED", "IN_PROGRESS"]) {
            await prisma.installation.update({
                where: { id: installation.id },
                data: { status },
            });

            const blocked = await voidInvoice(invoice.body.id, "Cancelled");

            expect(blocked.status).toBe(409);
            expect(blocked.body.error.code).toBe("INVALID_STATE");
            expect(blocked.body.error.message).toContain(status);

            const blockedDetail = await agent.get(
                `/api/invoices/${invoice.body.id}`,
            );
            expect(blockedDetail.body.canVoid).toBe(false);
            expect(blockedDetail.body.voidBlockers).toEqual([
                expect.objectContaining({
                    type: "ACTIVE_INSTALLATION",
                    status,
                }),
            ]);
        }

        const unchanged = await agent.get(`/api/invoices/${invoice.body.id}`);
        expect(unchanged.body).toMatchObject({
            status: "APPROVED",
            reservedQty: 3,
        });

        await prisma.installation.update({
            where: { id: installation.id },
            data: { status: "COMPLETED" },
        });

        const voided = await voidInvoice(invoice.body.id, "Cancelled");
        expect(voided.status).toBe(200);
        expect(voided.body.invoice.status).toBe("VOID");
    });

    it("blocks void while released stock is unreconciled", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const quotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 3 },
        ]);
        const invoice = await convertQuotation(quotation.id);

        await approveInvoice(invoice.body.id).expect(200);

        const installation = await createInstallationFixture(invoice.body, {
            status: "COMPLETED",
            releasedQty: 2,
        });

        const blocked = await voidInvoice(invoice.body.id, "Cancelled");

        expect(blocked.status).toBe(409);
        expect(blocked.body.error.code).toBe("INVALID_STATE");
        expect(blocked.body.error.details).toEqual([
            {
                field: "releasedQty",
                message: expect.stringContaining("unreconciled"),
            },
        ]);

        const blockedDetail = await agent.get(`/api/invoices/${invoice.body.id}`);
        expect(blockedDetail.body.canVoid).toBe(false);
        expect(blockedDetail.body.voidBlockers).toEqual([
            expect.objectContaining({
                type: "OUTSTANDING_RELEASED",
                outstandingReleased: 2,
            }),
        ]);

        await prisma.installationItem.update({
            where: { id: installation.items[0].id },
            data: { consumedQty: 2 },
        });

        const voided = await voidInvoice(invoice.body.id, "Cancelled");
        expect(voided.status).toBe(200);
        expect(voided.body.invoice.status).toBe("VOID");
    });

    it("reallocates released stock to other outstanding invoices", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 4 });

        const firstQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 3 },
        ]);
        const secondQuote = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 3 },
        ]);

        const first = await convertQuotation(firstQuote.id);
        const second = await convertQuotation(secondQuote.id);

        await approveInvoice(first.body.id).expect(200);
        await approveInvoice(second.body.id).expect(200);

        const beforeVoid = await agent.get(`/api/invoices/${second.body.id}`);
        expect(beforeVoid.body).toMatchObject({
            reservedQty: 1,
            hasShortage: true,
        });

        const voided = await voidInvoice(first.body.id, "Duplicate order");

        expect(voided.status).toBe(200);
        expect(voided.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: second.body.id,
                quantity: 2,
            }),
        ]);

        const afterVoid = await agent.get(`/api/invoices/${second.body.id}`);
        expect(afterVoid.body).toMatchObject({
            reservedQty: 3,
            hasShortage: false,
        });

        const storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 4, reserved: 3 });
    });

    it("returns 404 for unknown invoices and 400 for malformed ids", async () => {
        const missing = await voidInvoice(999999, "Missing");
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const malformed = await voidInvoice("abc", "Bad id");
        expect(malformed.status).toBe(400);
        expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
    });
});

