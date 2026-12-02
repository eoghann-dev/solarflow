import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { PDFParse } from "pdf-parse";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T22 exercises the quotation slice as a workflow: draft creation, editing,
// approval, PDF download, snapshot stability, expiry handling, and terminal
// rejection. It uses a throwaway PostgreSQL database so the development
// database is never touched.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_quotations_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "quotations-e2e-user",
    password: "quotations-e2e-password",
};

const customerApprovedAt = "2026-12-01T09:30:00.000Z";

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
        onHand: 20,
        lowStockThreshold: 5,
        unitCost: "120.50",
        unitPrice: "180.00",
        defaultWarrantyMonths: 12,
        ...overrides,
    };
}

function quotationPayload(customerId, items, overrides = {}) {
    return {
        customerId,
        validUntil: futureDate(),
        notes: "Supply and install",
        items,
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
    const response = await agent
        .post("/api/quotations")
        .send(quotationPayload(customerId, items, overrides));

    expect(response.status).toBe(201);

    return response.body;
}

function binaryParser(response, callback) {
    const chunks = [];

    response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    response.on("end", () => callback(null, Buffer.concat(chunks)));
}

async function downloadPdf(quotationId) {
    return agent
        .get(`/api/quotations/${quotationId}/pdf`)
        .buffer(true)
        .parse(binaryParser);
}

async function extractText(buffer) {
    const parser = new PDFParse({ data: buffer });

    try {
        const result = await parser.getText();
        return result.text;
    } finally {
        await parser.destroy();
    }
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

describe("quotation end-to-end workflow", () => {
    it("creates, edits, approves, and downloads a snapshot-stable PDF", async () => {
        const customer = await createCustomer({ name: "Grace Power" });
        const panel = await createProduct({
            name: "Solar Panel",
            unitPrice: "180.00",
        });
        const inverter = await createProduct({
            name: "Inverter",
            unitPrice: "25.50",
        });

        const created = await createQuotation(customer.id, [
            { productId: panel.id, quantity: 2 },
            { productId: inverter.id, quantity: 3, unitPrice: "20.00" },
        ]);

        const year = new Date().getUTCFullYear();

        expect(created).toMatchObject({
            id: expect.any(Number),
            number: `QT-${year}-0001`,
            status: "DRAFT",
            customerId: customer.id,
            customer: {
                id: customer.id,
                name: "Grace Power",
                email: "ada@example.com",
                phone: "+63 917 555 0100",
            },
            itemCount: 2,
            total: "420.00",
            customerApprovedAt: null,
            approvedAt: null,
            notes: "Supply and install",
        });
        expect(created.items).toEqual([
            expect.objectContaining({
                productId: panel.id,
                nameSnapshot: "Solar Panel",
                quantity: 2,
                unitPrice: "180.00",
                lineTotal: "360.00",
            }),
            expect.objectContaining({
                productId: inverter.id,
                nameSnapshot: "Inverter",
                quantity: 3,
                unitPrice: "20.00",
                lineTotal: "60.00",
            }),
        ]);

        const list = await agent.get("/api/quotations");

        expect(list.status).toBe(200);
        expect(list.body.total).toBe(1);
        expect(list.body.items[0]).toMatchObject({
            id: created.id,
            number: created.number,
            customer: expect.objectContaining({ name: "Grace Power" }),
            total: "420.00",
        });

        const searched = await agent
            .get("/api/quotations")
            .query({ search: "grace" });

        expect(searched.status).toBe(200);
        expect(searched.body.total).toBe(1);
        expect(searched.body.items[0].id).toBe(created.id);

        const draftOnly = await agent
            .get("/api/quotations")
            .query({ status: "DRAFT" });

        expect(draftOnly.body.total).toBe(1);

        const approvedOnly = await agent
            .get("/api/quotations")
            .query({ status: "APPROVED" });

        expect(approvedOnly.body).toEqual({ items: [], total: 0 });

        const edited = await agent
            .patch(`/api/quotations/${created.id}`)
            .send({
                notes: "Revised scope",
                items: [{ productId: panel.id, quantity: 3 }],
            });

        expect(edited.status).toBe(200);
        expect(edited.body).toMatchObject({
            id: created.id,
            number: created.number,
            status: "DRAFT",
            notes: "Revised scope",
            itemCount: 1,
            total: "540.00",
        });
        expect(edited.body.items).toEqual([
            expect.objectContaining({
                productId: panel.id,
                nameSnapshot: "Solar Panel",
                quantity: 3,
                unitPrice: "180.00",
                lineTotal: "540.00",
            }),
        ]);

        const beforeApproval = Date.now();
        const approved = await agent
            .post(`/api/quotations/${created.id}/approve`)
            .send({ customerApprovedAt });
        const afterApproval = Date.now();

        expect(approved.status).toBe(200);
        expect(approved.body).toMatchObject({
            id: created.id,
            number: created.number,
            status: "APPROVED",
            customerApprovedAt,
            total: "540.00",
        });

        const ownerApprovedAt = new Date(approved.body.approvedAt).getTime();

        expect(ownerApprovedAt).toBeGreaterThanOrEqual(beforeApproval);
        expect(ownerApprovedAt).toBeLessThanOrEqual(afterApproval);

        const events = await prisma.activity.findMany({
            where: { entityType: "Quotation", entityId: created.id },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });

        expect(events.map((event) => event.type)).toEqual([
            "QUOTATION_CREATED",
            "QUOTATION_APPROVED",
        ]);
        expect(events[1].metadata).toMatchObject({
            quotationNumber: created.number,
            customerName: "Grace Power",
            itemCount: 1,
            total: "540.00",
            customerApprovedAt,
            approvedAt: approved.body.approvedAt,
        });

        const blockedEdit = await agent
            .patch(`/api/quotations/${created.id}`)
            .send({ notes: "Should not apply" });

        expect(blockedEdit.status).toBe(409);
        expect(blockedEdit.body.error.code).toBe("INVALID_STATE");

        const pdf = await downloadPdf(created.id);

        expect(pdf.status).toBe(200);
        expect(pdf.headers["content-type"]).toMatch(/^application\/pdf/);
        expect(pdf.headers["content-disposition"]).toBe(
            `attachment; filename="${created.number}.pdf"`,
        );
        expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");

        const beforeText = await extractText(pdf.body);

        expect(beforeText).toContain("QUOTATION");
        expect(beforeText).toContain(created.number);
        expect(beforeText).toContain("APPROVED");
        expect(beforeText).toContain("Grace Power");
        expect(beforeText).toContain("Solar Panel");
        expect(beforeText).toContain("180.00");
        expect(beforeText).toContain("540.00");
        expect(beforeText).toContain("Revised scope");
        expect(beforeText).not.toContain("Inverter");

        await agent
            .patch(`/api/products/${panel.id}`)
            .send({ name: "Renamed Panel", unitPrice: "999.00" })
            .expect(200);

        const detail = await agent.get(`/api/quotations/${created.id}`);

        expect(detail.status).toBe(200);
        expect(detail.body.items).toEqual([
            expect.objectContaining({
                productId: panel.id,
                nameSnapshot: "Solar Panel",
                quantity: 3,
                unitPrice: "180.00",
                lineTotal: "540.00",
            }),
        ]);
        expect(detail.body.total).toBe("540.00");

        const storedItem = await prisma.quotationItem.findFirstOrThrow({
            where: { quotationId: created.id },
        });

        expect(storedItem.nameSnapshot).toBe("Solar Panel");
        expect(storedItem.unitPrice.toFixed(2)).toBe("180.00");

        const afterPdf = await downloadPdf(created.id);
        const afterText = await extractText(afterPdf.body);

        expect(afterPdf.status).toBe(200);
        expect(afterText).toBe(beforeText);
        expect(afterText).toContain("Solar Panel");
        expect(afterText).toContain("180.00");
        expect(afterText).not.toContain("Renamed Panel");
        expect(afterText).not.toContain("999.00");
    }, 30000);

    it("blocks an expired quotation until validity is extended, then approves it", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(
            customer.id,
            [{ productId: product.id, quantity: 1 }],
            { validUntil: "2020-01-01T00:00:00.000Z" },
        );

        const blocked = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt });

        expect(blocked.status).toBe(409);
        expect(blocked.body.error).toMatchObject({
            code: "INVALID_STATE",
            details: [expect.objectContaining({ field: "validUntil" })],
        });

        let stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });

        expect(stored.status).toBe("DRAFT");
        expect(stored.customerApprovedAt).toBeNull();
        expect(stored.approvedAt).toBeNull();

        const extendedValidity = futureDate();
        const extended = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: extendedValidity });

        expect(extended.status).toBe(200);
        expect(extended.body.status).toBe("DRAFT");
        expect(extended.body.validUntil).toBe(extendedValidity);

        const approved = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt });

        expect(approved.status).toBe(200);
        expect(approved.body.status).toBe("APPROVED");

        stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });

        expect(stored.status).toBe("APPROVED");
        expect(stored.customerApprovedAt.toISOString()).toBe(
            customerApprovedAt,
        );
        expect(stored.approvedAt).not.toBeNull();
    }, 30000);

    it("rejects a quotation terminally and preserves the record", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const rejected = await agent.post(
            `/api/quotations/${quotation.id}/reject`,
        );

        expect(rejected.status).toBe(200);
        expect(rejected.body).toMatchObject({
            id: quotation.id,
            status: "REJECTED",
        });

        const approveAfterReject = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt });

        expect(approveAfterReject.status).toBe(409);
        expect(approveAfterReject.body.error.code).toBe("INVALID_STATE");

        const rejectAgain = await agent.post(
            `/api/quotations/${quotation.id}/reject`,
        );

        expect(rejectAgain.status).toBe(409);
        expect(rejectAgain.body.error.code).toBe("INVALID_STATE");

        const renewRejected = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: futureDate() });

        expect(renewRejected.status).toBe(409);
        expect(renewRejected.body.error.code).toBe("INVALID_STATE");

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });

        expect(stored.status).toBe("REJECTED");
        expect(stored.customerApprovedAt).toBeNull();
        expect(stored.approvedAt).toBeNull();

        const pdf = await downloadPdf(quotation.id);
        const text = await extractText(pdf.body);

        expect(pdf.status).toBe(200);
        expect(text).toContain(quotation.number);
        expect(text).toContain("REJECTED");
        expect(text).toContain("Solar Panel");

        const approvedQuotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await agent
            .post(`/api/quotations/${approvedQuotation.id}/approve`)
            .send({ customerApprovedAt })
            .expect(200);

        const rejectedAfterApproval = await agent.post(
            `/api/quotations/${approvedQuotation.id}/reject`,
        );

        expect(rejectedAfterApproval.status).toBe(200);
        expect(rejectedAfterApproval.body.status).toBe("REJECTED");
    }, 30000);

    it("paginates the quotation list with the documented default and cap", async () => {
        const customer = await createCustomer();
        const year = new Date().getUTCFullYear();

        for (let index = 0; index < 25; index += 1) {
            await prisma.quotation.create({
                data: {
                    number: `QT-${year}-${String(index + 1).padStart(4, "0")}`,
                    customerId: customer.id,
                    status: index % 2 === 0 ? "DRAFT" : "APPROVED",
                    validUntil: new Date(futureDate()),
                },
            });
        }

        const firstPage = await agent.get("/api/quotations");

        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(25);
        expect(firstPage.body.items).toHaveLength(20);

        const secondPage = await agent.get("/api/quotations").query({
            page: 2,
            limit: 10,
        });

        expect(secondPage.status).toBe(200);
        expect(secondPage.body.total).toBe(25);
        expect(secondPage.body.items).toHaveLength(10);

        const tooLarge = await agent
            .get("/api/quotations")
            .query({ limit: 101 });

        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "limit must not exceed 100",
        });
    }, 30000);
});
