import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { PDFParse } from "pdf-parse";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so invoice PDF tests never touch
// the development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_invoice_pdf_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "invoice-pdf-user",
    password: "invoice-pdf-password",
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
        onHand: 20,
        lowStockThreshold: 5,
        unitCost: "120.50",
        unitPrice: "180.00",
        defaultWarrantyMonths: 12,
        ...overrides,
    };
}

async function createCustomer(name = "Ada Solar") {
    const response = await agent.post("/api/customers").send({
        name,
        email: "ada@example.com",
        phone: "+63 917 555 0100",
        address: "12 Sunrise Road, Manila",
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

async function createQuotation(customerId, items) {
    const response = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
        notes: "Supply and install",
        items,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function createInvoice(customerId, items) {
    const quotation = await createQuotation(customerId, items);

    await agent
        .post(`/api/quotations/${quotation.id}/approve`)
        .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" })
        .expect(200);

    const converted = await agent
        .post(`/api/quotations/${quotation.id}/convert`)
        .expect(201);

    return converted.body;
}

function binaryParser(response, callback) {
    const chunks = [];

    response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    response.on("end", () => callback(null, Buffer.concat(chunks)));
}

async function downloadPdf(invoiceId) {
    return agent
        .get(`/api/invoices/${invoiceId}/pdf`)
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

describe("GET /api/invoices/:id/pdf", () => {
    it("requires authentication", async () => {
        const response = await request(app).get("/api/invoices/1/pdf");

        expect(response.status).toBe(401);
        expect(response.body.error.code).toBe("UNAUTHORIZED");
    });

    it("returns an application/pdf attachment with the document content", async () => {
        const customer = await createCustomer("Grace Power");
        const panel = await createProduct({
            name: "Solar Panel",
            unitPrice: "180.00",
        });
        const inverter = await createProduct({
            name: "Inverter",
            unitPrice: "25.50",
        });
        const invoice = await createInvoice(customer.id, [
            { productId: panel.id, quantity: 2 },
            { productId: inverter.id, quantity: 3, unitPrice: "20.00" },
        ]);

        await agent.post(`/api/invoices/${invoice.id}/approve`).expect(200);

        const response = await downloadPdf(invoice.id);

        expect(response.status).toBe(200);
        expect(response.headers["content-type"]).toMatch(/^application\/pdf/);
        expect(response.headers["content-disposition"]).toBe(
            `attachment; filename="${invoice.number}.pdf"`,
        );
        expect(Buffer.isBuffer(response.body)).toBe(true);
        expect(response.body.subarray(0, 5).toString()).toBe("%PDF-");

        const text = await extractText(response.body);

        expect(text).toContain("INVOICE");
        expect(text).toContain(invoice.number);
        expect(text).toContain("Grace Power");
        expect(text).toContain("Solar Panel");
        expect(text).toContain("Inverter");
        expect(text).toContain("180.00");
        expect(text).toContain("360.00");
        expect(text).toContain("20.00");
        expect(text).toContain("60.00");
        expect(text).toContain("420.00");
        expect(text).toContain("APPROVED");
    });

    it("keeps historical PDF content stable after product changes", async () => {
        const customer = await createCustomer();
        const product = await createProduct({
            name: "Original Panel",
            unitPrice: "180.00",
        });
        const invoice = await createInvoice(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const before = await downloadPdf(invoice.id);
        const beforeText = await extractText(before.body);

        await agent
            .patch(`/api/products/${product.id}`)
            .send({ name: "Renamed Panel", unitPrice: "999.00" })
            .expect(200);

        const after = await downloadPdf(invoice.id);
        const afterText = await extractText(after.body);

        expect(beforeText).toContain("Original Panel");
        expect(beforeText).toContain("180.00");
        expect(afterText).toBe(beforeText);
        expect(afterText).toContain("Original Panel");
        expect(afterText).toContain("180.00");
        expect(afterText).not.toContain("Renamed Panel");
        expect(afterText).not.toContain("999.00");
    });

    it("returns standard errors for missing and malformed invoice ids", async () => {
        const missing = await agent.get("/api/invoices/999999/pdf");
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const malformed = await agent.get("/api/invoices/not-a-number/pdf");
        expect(malformed.status).toBe(400);
        expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
    });
});
