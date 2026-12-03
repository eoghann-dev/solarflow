import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T27 exercises the invoice slice as a workflow: convert an approved
// quotation, approve the invoice, force a partial reservation, receive stock,
// reallocate, and void while retaining history. It uses a throwaway PostgreSQL
// database so the development database is never touched.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_invoices_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "invoices-e2e-user",
    password: "invoices-e2e-password",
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

function productPayload(overrides = {}) {
    return {
        name: "Solar Panel",
        sku: `PANEL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        onHand: 1,
        lowStockThreshold: 1,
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

async function createApprovedQuotation(customerId, items, overrides = {}) {
    const created = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
        notes: "Supply and install",
        items,
        ...overrides,
    });

    expect(created.status).toBe(201);

    const approved = await agent
        .post(`/api/quotations/${created.body.id}/approve`)
        .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" });

    expect(approved.status).toBe(200);

    return created.body;
}

async function convertQuotation(quotationId) {
    const response = await agent.post(`/api/quotations/${quotationId}/convert`);

    expect(response.status).toBe(201);

    return response.body;
}

function approveInvoice(invoiceId) {
    return agent.post(`/api/invoices/${invoiceId}/approve`);
}

function voidInvoice(invoiceId, reason) {
    return agent.post(`/api/invoices/${invoiceId}/void`).send({ reason });
}

async function getInvoice(invoiceId) {
    const response = await agent.get(`/api/invoices/${invoiceId}`);

    expect(response.status).toBe(200);

    return response.body;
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

describe("invoice end-to-end workflow", () => {
    it("converts, partially reserves, reallocates, and voids while preserving history", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 1 });

        const olderQuotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);
        const newerQuotation = await createApprovedQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const olderInvoice = await convertQuotation(olderQuotation.id);
        const newerInvoice = await convertQuotation(newerQuotation.id);

        const year = new Date().getUTCFullYear();

        expect(olderInvoice).toMatchObject({
            status: "PENDING",
            customerId: customer.id,
            quotationId: olderQuotation.id,
            total: "360.00",
            reservedQty: 0,
            hasShortage: false,
        });
        expect(olderInvoice.number).toBe(`INV-${year}-0001`);
        expect(newerInvoice.number).toBe(`INV-${year}-0002`);
        expect(newerInvoice.items[0]).toMatchObject({
            productId: product.id,
            nameSnapshot: product.name,
            quantity: 2,
            unitPrice: "180.00",
        });

        // Only one unit exists, so the first approved invoice gets it in full
        // and the second starts with a shortage until more stock arrives.
        const firstApproval = await approveInvoice(olderInvoice.id);

        expect(firstApproval.status).toBe(200);
        expect(firstApproval.body.invoice).toMatchObject({
            status: "APPROVED",
            approvedAt: expect.any(String),
            reservedQty: 1,
            hasShortage: true,
        });
        expect(firstApproval.body.invoice.items[0]).toMatchObject({
            reservedQty: 1,
            remainingDemand: 1,
            hasShortage: true,
        });
        expect(firstApproval.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: olderInvoice.id,
                quantity: 1,
            }),
        ]);

        const secondApproval = await approveInvoice(newerInvoice.id);

        expect(secondApproval.status).toBe(200);
        expect(secondApproval.body.invoice).toMatchObject({
            status: "APPROVED",
            reservedQty: 0,
            hasShortage: true,
        });
        expect(secondApproval.body.invoice.items[0]).toMatchObject({
            reservedQty: 0,
            remainingDemand: 2,
            hasShortage: true,
        });
        expect(secondApproval.body.allocation.allocated).toEqual([]);
        expect(secondApproval.body.allocation.remainingShortages).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    invoiceId: olderInvoice.id,
                    quantity: 1,
                }),
                expect.objectContaining({
                    invoiceId: newerInvoice.id,
                    quantity: 2,
                }),
            ]),
        );

        // FIFO proof: the only unit went to the first-approved invoice.
        let storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({
            onHand: 1,
            reserved: 1,
        });

        const shortagesBefore = await agent
            .get("/api/invoices")
            .query({ shortage: "true" });

        expect(shortagesBefore.status).toBe(200);
        expect(shortagesBefore.body.total).toBe(2);

        // Receiving stock allocates it to the oldest outstanding demand first:
        // the older invoice completes, and the newer invoice gets the remainder.
        const receipt = await agent.post("/api/inventory/stock-in").send({
            productId: product.id,
            quantity: 2,
            reference: "E2E-RECEIPT",
        });

        expect(receipt.status).toBe(201);
        expect(receipt.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: olderInvoice.id,
                quantity: 1,
            }),
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                quantity: 1,
            }),
        ]);

        const olderAfterReceipt = await getInvoice(olderInvoice.id);
        expect(olderAfterReceipt).toMatchObject({
            status: "APPROVED",
            reservedQty: 2,
            hasShortage: false,
        });
        expect(olderAfterReceipt.items[0]).toMatchObject({
            reservedQty: 2,
            remainingDemand: 0,
        });

        const newerAfterReceipt = await getInvoice(newerInvoice.id);
        expect(newerAfterReceipt).toMatchObject({
            status: "APPROVED",
            reservedQty: 1,
            hasShortage: true,
        });
        expect(newerAfterReceipt.items[0]).toMatchObject({
            reservedQty: 1,
            remainingDemand: 1,
            hasShortage: true,
        });

        const shortagesAfterReceipt = await agent
            .get("/api/invoices")
            .query({ shortage: "true" });

        expect(shortagesAfterReceipt.body.total).toBe(1);
        expect(shortagesAfterReceipt.body.items[0].id).toBe(newerInvoice.id);

        // Manual allocation is idempotent: no stock is available, so it reports
        // the same shortage and writes no additional ledger rows or activity.
        const movementCountBefore = await prisma.inventoryMovement.count();
        const reservationActivityCountBefore = await prisma.activity.count({
            where: { type: "INVENTORY_RESERVATION" },
        });

        const manualAllocation = await agent
            .post("/api/inventory/reservations/allocate")
            .send({});

        expect(manualAllocation.status).toBe(200);
        expect(manualAllocation.body.allocated).toEqual([]);
        expect(manualAllocation.body.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                quantity: 1,
            }),
        ]);
        expect(await prisma.inventoryMovement.count()).toBe(movementCountBefore);
        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RESERVATION" },
            }),
        ).toBe(reservationActivityCountBefore);

        // Voiding the older invoice releases its reservation and immediately
        // reallocates the freed stock to the newer invoice.
        const voided = await voidInvoice(
            olderInvoice.id,
            "  Customer cancelled the older order  ",
        );

        expect(voided.status).toBe(200);
        expect(voided.body.invoice).toMatchObject({
            id: olderInvoice.id,
            status: "VOID",
            voidReason: "Customer cancelled the older order",
            voidedAt: expect.any(String),
            reservedQty: 0,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
            hasShortage: false,
        });
        expect(voided.body.invoice.items[0]).toMatchObject({
            nameSnapshot: product.name,
            quantity: 2,
            unitPrice: "180.00",
            reservedQty: 0,
            remainingDemand: 2,
        });
        expect(voided.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                quantity: 1,
            }),
        ]);

        const olderAfterVoid = await getInvoice(olderInvoice.id);
        expect(olderAfterVoid).toMatchObject({
            status: "VOID",
            total: "360.00",
            voidReason: "Customer cancelled the older order",
            reservedQty: 0,
        });
        expect(olderAfterVoid.items[0]).toMatchObject({
            nameSnapshot: product.name,
            quantity: 2,
            unitPrice: "180.00",
            lineTotal: "360.00",
        });

        const newerAfterVoid = await getInvoice(newerInvoice.id);
        expect(newerAfterVoid).toMatchObject({
            status: "APPROVED",
            reservedQty: 2,
            hasShortage: false,
        });
        expect(newerAfterVoid.items[0]).toMatchObject({
            reservedQty: 2,
            remainingDemand: 0,
            hasShortage: false,
        });

        // The void release used RETURN (reduces reserved only) and the
        // reallocation used RESERVE; on-hand is untouched by both.
        storedProduct = await prisma.product.findUnique({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({
            onHand: 3,
            reserved: 2,
        });

        const returnMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "RETURN",
                referenceType: "INVOICE",
                referenceId: olderInvoice.id,
            },
        });
        expect(returnMovement).toMatchObject({
            productId: product.id,
            quantity: 2,
        });

        const reserveMovements = await prisma.inventoryMovement.findMany({
            where: { type: "RESERVE" },
            orderBy: { id: "asc" },
        });
        expect(reserveMovements).toHaveLength(4);
        expect(
            reserveMovements.reduce((sum, movement) => sum + movement.quantity, 0),
        ).toBe(4);
        expect(
            reserveMovements
                .filter((movement) => movement.referenceId === olderInvoice.id)
                .reduce((sum, movement) => sum + movement.quantity, 0),
        ).toBe(2);
        expect(
            reserveMovements
                .filter((movement) => movement.referenceId === newerInvoice.id)
                .reduce((sum, movement) => sum + movement.quantity, 0),
        ).toBe(2);

        const voidActivity = await prisma.activity.findFirst({
            where: { type: "INVOICE_VOIDED", entityId: olderInvoice.id },
        });
        expect(voidActivity).not.toBeNull();
        expect(voidActivity.metadata).toMatchObject({
            invoiceNumber: olderInvoice.number,
            reason: "Customer cancelled the older order",
            releasedQuantity: 2,
            reallocatedQuantity: 1,
            total: "360.00",
        });

        expect(
            await prisma.activity.count({ where: { type: "INVOICE_ISSUED" } }),
        ).toBe(2);
        expect(
            await prisma.activity.count({ where: { type: "INVOICE_VOIDED" } }),
        ).toBe(1);

        // Invoice history remains readable after voiding, and no approved
        // invoice still reports an outstanding shortage.
        const allInvoices = await agent.get("/api/invoices");
        expect(allInvoices.status).toBe(200);
        expect(allInvoices.body.total).toBe(2);
        expect(
            allInvoices.body.items.map((invoice) => ({
                id: invoice.id,
                status: invoice.status,
            })),
        ).toEqual(
            expect.arrayContaining([
                { id: olderInvoice.id, status: "VOID" },
                { id: newerInvoice.id, status: "APPROVED" },
            ]),
        );

        const noShortages = await agent
            .get("/api/invoices")
            .query({ shortage: "true" });

        expect(noShortages.body.total).toBe(0);

        const voidedList = await agent
            .get("/api/invoices")
            .query({ status: "VOID" });

        expect(voidedList.body.total).toBe(1);
        expect(voidedList.body.items[0].id).toBe(olderInvoice.id);
    }, 60000);
});
