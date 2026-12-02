import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so quotation tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_quotations_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "quotations-user",
    password: "quotations-password",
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

function customerPayload(overrides = {}) {
    return {
        name: "Ada Solar",
        email: "ada@example.com",
        phone: "+63 917 555 0100",
        address: "12 Sunrise Road, Manila",
        ...overrides,
    };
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
        validUntil: "2027-01-31T00:00:00.000Z",
        notes: "Supply and install",
        items,
        ...overrides,
    };
}

async function createCustomer(overrides = {}) {
    const response = await agent
        .post("/api/customers")
        .send(customerPayload(overrides));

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

describe("quotation route authentication", () => {
    it("requires a session for every quotation endpoint", async () => {
        const responses = await Promise.all([
            request(app).get("/api/quotations"),
            request(app)
                .post("/api/quotations")
                .send({ customerId: 1, items: [] }),
            request(app).get("/api/quotations/1"),
            request(app).patch("/api/quotations/1").send({ notes: "Updated" }),
            request(app)
                .post("/api/quotations/1/approve")
                .send({ customerApprovedAt: new Date().toISOString() }),
            request(app).post("/api/quotations/1/reject"),
            request(app)
                .patch("/api/quotations/1/validity")
                .send({ validUntil: "2030-01-01T00:00:00.000Z" }),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});

describe("POST /api/quotations", () => {
    it("creates a draft with multiple items, snapshots, and totals", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            name: "Solar Panel",
            unitPrice: "180.00",
        });
        const inverter = await createProduct({
            name: "Inverter",
            sku: "INV-001",
            unitPrice: "25.50",
        });

        const response = await agent.post("/api/quotations").send(
            quotationPayload(customer.id, [
                { productId: panel.id, quantity: 2 },
                { productId: inverter.id, quantity: 3, unitPrice: "20.00" },
            ]),
        );

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            id: expect.any(Number),
            number: expect.stringMatching(/^QT-\d{4}-0001$/),
            status: "DRAFT",
            customerId: customer.id,
            customer: {
                id: customer.id,
                name: "Ada Solar",
            },
            customerApprovedAt: null,
            approvedAt: null,
            notes: "Supply and install",
            itemCount: 2,
            total: "420.00",
        });
        expect(response.body.validUntil).toBe(
            "2027-01-31T00:00:00.000Z",
        );

        const panelItem = response.body.items.find(
            (item) => item.productId === panel.id,
        );
        const inverterItem = response.body.items.find(
            (item) => item.productId === inverter.id,
        );

        expect(panelItem).toMatchObject({
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "180.00",
            lineTotal: "360.00",
        });
        expect(inverterItem).toMatchObject({
            nameSnapshot: "Inverter",
            quantity: 3,
            unitPrice: "20.00",
            lineTotal: "60.00",
        });

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: response.body.id },
            include: { items: { orderBy: { id: "asc" } } },
        });

        expect(stored.status).toBe("DRAFT");
        expect(stored.items).toHaveLength(2);
        expect(stored.items.map((item) => item.nameSnapshot)).toEqual([
            "Solar Panel",
            "Inverter",
        ]);
    });

    it("generates unique yearly numbers in sequence", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const year = new Date().getUTCFullYear();

        const first = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const second = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        expect(first.number).toBe(`QT-${year}-0001`);
        expect(second.number).toBe(`QT-${year}-0002`);
        expect(first.number).not.toBe(second.number);
    });

    it("keeps snapshots stable when the product changes later", async () => {
        const customer = await createCustomer();
        const product = await createProduct({
            name: "Solar Panel",
            unitPrice: "180.00",
        });
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        await agent
            .patch(`/api/products/${product.id}`)
            .send({ name: "Premium Solar Panel", unitPrice: "250.00" })
            .expect(200);

        const response = await agent.get(`/api/quotations/${quotation.id}`);

        expect(response.status).toBe(200);
        expect(response.body.items[0]).toMatchObject({
            nameSnapshot: "Solar Panel",
            unitPrice: "180.00",
            lineTotal: "360.00",
        });
        expect(response.body.total).toBe("360.00");
    });

    it("records a QUOTATION_CREATED activity event", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const events = await prisma.activity.findMany({
            where: { type: "QUOTATION_CREATED" },
        });

        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            entityType: "Quotation",
            entityId: quotation.id,
            summary: expect.stringContaining(quotation.number),
            metadata: expect.objectContaining({
                quotationNumber: quotation.number,
                customerId: customer.id,
                customerName: "Ada Solar",
                itemCount: 1,
                total: "360.00",
            }),
        });
    });

    it("rolls back the whole creation when a product is missing", async () => {
        const customer = await createCustomer();
        const product = await createProduct();

        const response = await agent.post("/api/quotations").send(
            quotationPayload(customer.id, [
                { productId: product.id, quantity: 1 },
                { productId: 999_999, quantity: 1 },
            ]),
        );

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
        expect(await prisma.quotation.count()).toBe(0);
        expect(await prisma.quotationItem.count()).toBe(0);
        expect(await prisma.activity.count()).toBe(0);
    });

    it("returns 404 when the customer does not exist", async () => {
        const product = await createProduct();

        const response = await agent.post("/api/quotations").send(
            quotationPayload(999_999, [
                { productId: product.id, quantity: 1 },
            ]),
        );

        expect(response.status).toBe(404);
        expect(response.body.error).toMatchObject({
            code: "NOT_FOUND",
            message: "Customer not found",
        });
        expect(await prisma.quotation.count()).toBe(0);
    });

    it.each([
        [
            "missing customer",
            { items: [{ productId: 1, quantity: 1 }] },
            "customerId",
        ],
        [
            "missing items",
            { customerId: 1 },
            "items",
        ],
        [
            "empty items",
            { customerId: 1, items: [] },
            "items",
        ],
        [
            "duplicate products",
            {
                customerId: 1,
                items: [
                    { productId: 1, quantity: 1 },
                    { productId: 1, quantity: 2 },
                ],
            },
            "items",
        ],
        [
            "zero quantity",
            { customerId: 1, items: [{ productId: 1, quantity: 0 }] },
            "items[0].quantity",
        ],
        [
            "negative price",
            {
                customerId: 1,
                items: [{ productId: 1, quantity: 1, unitPrice: -5 }],
            },
            "items[0].unitPrice",
        ],
        [
            "invalid date",
            {
                customerId: 1,
                validUntil: "not-a-date",
                items: [{ productId: 1, quantity: 1 }],
            },
            "validUntil",
        ],
    ])(
        "rejects %s with a standard validation error",
        async (_label, payload, field) => {
            const response = await agent
                .post("/api/quotations")
                .send(payload);

            expect(response.status).toBe(400);
            expect(response.body.error).toMatchObject({
                code: "VALIDATION_ERROR",
                details: [expect.objectContaining({ field })],
            });
            expect(await prisma.quotation.count()).toBe(0);
        },
    );
});

describe("GET /api/quotations", () => {
    it("lists quotations newest-first with customer and totals", async () => {
        const ada = await createCustomer({ name: "Ada Solar" });
        const grace = await createCustomer({
            name: "Grace Power",
            email: "grace@example.com",
        });
        const product = await createProduct();

        const first = await createQuotation(ada.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const second = await createQuotation(grace.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const response = await agent.get("/api/quotations");

        expect(response.status).toBe(200);
        expect(response.body.total).toBe(2);
        expect(response.body.items).toHaveLength(2);
        expect(response.body.items[0]).toMatchObject({
            id: second.id,
            number: second.number,
            customer: { id: grace.id, name: "Grace Power" },
            total: "360.00",
        });
        expect(response.body.items[1]).toMatchObject({
            id: first.id,
            number: first.number,
            customer: { id: ada.id, name: "Ada Solar" },
            total: "180.00",
        });
    });

    it("filters by customer, status, and search", async () => {
        const ada = await createCustomer({ name: "Ada Solar" });
        const grace = await createCustomer({
            name: "Grace Power",
            email: "grace@example.com",
        });
        const product = await createProduct();

        const adaQuote = await createQuotation(ada.id, [
            { productId: product.id, quantity: 1 },
        ]);
        const graceQuote = await createQuotation(grace.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await prisma.quotation.update({
            where: { id: graceQuote.id },
            data: { status: "APPROVED" },
        });

        const byCustomer = await agent.get(
            `/api/quotations?customerId=${ada.id}`,
        );
        expect(byCustomer.status).toBe(200);
        expect(byCustomer.body.total).toBe(1);
        expect(byCustomer.body.items[0].id).toBe(adaQuote.id);

        const byStatus = await agent.get("/api/quotations?status=approved");
        expect(byStatus.status).toBe(200);
        expect(byStatus.body.total).toBe(1);
        expect(byStatus.body.items[0].id).toBe(graceQuote.id);

        const byName = await agent.get("/api/quotations?search=ada");
        expect(byName.body.total).toBe(1);
        expect(byName.body.items[0].id).toBe(adaQuote.id);

        const byNumber = await agent.get(
            `/api/quotations?search=${adaQuote.number.toLowerCase()}`,
        );
        expect(byNumber.body.total).toBe(1);
        expect(byNumber.body.items[0].id).toBe(adaQuote.id);

        const unmatched = await agent.get("/api/quotations?search=nobody");
        expect(unmatched.body).toEqual({ items: [], total: 0 });
    });

    it("paginates with a default of 20 and a maximum of 100", async () => {
        const customer = await createCustomer();

        for (let index = 1; index <= 21; index += 1) {
            await prisma.quotation.create({
                data: {
                    number: `QT-2026-${String(9000 + index).padStart(4, "0")}`,
                    customerId: customer.id,
                },
            });
        }

        const firstPage = await agent.get("/api/quotations");
        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(21);
        expect(firstPage.body.items).toHaveLength(20);

        const secondPage = await agent.get("/api/quotations?page=2");
        expect(secondPage.status).toBe(200);
        expect(secondPage.body.total).toBe(21);
        expect(secondPage.body.items).toHaveLength(1);

        const tooLarge = await agent.get("/api/quotations?limit=101");
        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error.code).toBe("VALIDATION_ERROR");
    });

    it.each([
        ["invalid customerId", "customerId=abc"],
        ["zero customerId", "customerId=0"],
        ["invalid status", "status=SENT"],
        ["invalid page", "page=0"],
        ["invalid limit", "limit=0"],
    ])("rejects %s", async (_label, query) => {
        const response = await agent.get(`/api/quotations?${query}`);

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("GET /api/quotations/:id", () => {
    it("returns a quotation with items and computed total", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const response = await agent.get(`/api/quotations/${quotation.id}`);

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: quotation.id,
            number: quotation.number,
            status: "DRAFT",
            total: "360.00",
            itemCount: 1,
        });
        expect(response.body.items[0]).toMatchObject({
            productId: product.id,
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "180.00",
        });
    });

    it("returns 404 for an unknown quotation", async () => {
        const response = await agent.get("/api/quotations/999999");

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
    });

    it("rejects an invalid id", async () => {
        const response = await agent.get("/api/quotations/not-a-number");

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("PATCH /api/quotations/:id", () => {
    it("updates draft fields and replaces the item list", async () => {
        const ada = await createCustomer({ name: "Ada Solar" });
        const grace = await createCustomer({
            name: "Grace Power",
            email: "grace@example.com",
        });
        const panel = await createProduct({
            name: "Solar Panel",
            unitPrice: "180.00",
        });
        const inverter = await createProduct({
            name: "Inverter",
            sku: "INV-001",
            unitPrice: "25.50",
        });
        const quotation = await createQuotation(ada.id, [
            { productId: panel.id, quantity: 2 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({
                customerId: grace.id,
                validUntil: "2027-03-31T00:00:00.000Z",
                notes: "Revised quotation",
                items: [
                    { productId: inverter.id, quantity: 4 },
                ],
            });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: quotation.id,
            number: quotation.number,
            status: "DRAFT",
            customerId: grace.id,
            customer: { id: grace.id, name: "Grace Power" },
            notes: "Revised quotation",
            itemCount: 1,
            total: "102.00",
        });
        expect(response.body.items[0]).toMatchObject({
            productId: inverter.id,
            nameSnapshot: "Inverter",
            quantity: 4,
            unitPrice: "25.50",
            lineTotal: "102.00",
        });
        expect(response.body.validUntil).toBe(
            "2027-03-31T00:00:00.000Z",
        );

        const storedItems = await prisma.quotationItem.findMany({
            where: { quotationId: quotation.id },
        });
        expect(storedItems).toHaveLength(1);
        expect(storedItems[0]).toMatchObject({
            productId: inverter.id,
            quantity: 4,
        });
    });

    it("updates notes without disturbing item snapshots", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({ notes: "Customer requested a later date" });

        expect(response.status).toBe(200);
        expect(response.body.notes).toBe("Customer requested a later date");
        expect(response.body.items).toEqual(quotation.items);
        expect(response.body.total).toBe(quotation.total);
    });

    it("re-snapshots the product when items are replaced", async () => {
        const customer = await createCustomer();
        const product = await createProduct({
            name: "Solar Panel",
            unitPrice: "180.00",
        });
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        await agent
            .patch(`/api/products/${product.id}`)
            .send({ name: "Premium Solar Panel", unitPrice: "250.00" })
            .expect(200);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({ items: [{ productId: product.id, quantity: 3 }] });

        expect(response.status).toBe(200);
        expect(response.body.items[0]).toMatchObject({
            nameSnapshot: "Premium Solar Panel",
            unitPrice: "250.00",
            lineTotal: "750.00",
        });
        expect(response.body.total).toBe("750.00");
    });

    it("rejects edits to a non-draft quotation", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await prisma.quotation.update({
            where: { id: quotation.id },
            data: { status: "APPROVED" },
        });

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({ notes: "Should not apply" });

        expect(response.status).toBe(409);
        expect(response.body.error).toMatchObject({
            code: "INVALID_STATE",
        });

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.notes).toBe("Supply and install");
    });

    it("returns 404 for an unknown quotation", async () => {
        const response = await agent
            .patch("/api/quotations/999999")
            .send({ notes: "Updated" });

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
    });

    it("rejects an invalid id", async () => {
        const response = await agent
            .patch("/api/quotations/not-a-number")
            .send({ notes: "Updated" });

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("rejects an empty update", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({});

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 404 for a missing customer without changing the quotation", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({ customerId: 999999 });

        expect(response.status).toBe(404);
        expect(response.body.error.message).toBe("Customer not found");

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.customerId).toBe(customer.id);
    });

    it("returns 404 for a missing product without replacing items", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}`)
            .send({ items: [{ productId: 999999, quantity: 1 }] });

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");

        const items = await prisma.quotationItem.findMany({
            where: { quotationId: quotation.id },
        });
        expect(items).toHaveLength(1);
        expect(items[0].productId).toBe(product.id);
    });
});

describe("POST /api/quotations/:id/approve", () => {
    const customerApprovedAt = "2026-12-01T09:30:00.000Z";

    it("records both approval timestamps and a QUOTATION_APPROVED event", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const before = Date.now();
        const response = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt });
        const after = Date.now();

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: quotation.id,
            number: quotation.number,
            status: "APPROVED",
            customerApprovedAt,
            total: "360.00",
        });

        const ownerApprovedAt = new Date(response.body.approvedAt).getTime();
        expect(ownerApprovedAt).toBeGreaterThanOrEqual(before);
        expect(ownerApprovedAt).toBeLessThanOrEqual(after);

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.status).toBe("APPROVED");
        expect(stored.customerApprovedAt.toISOString()).toBe(customerApprovedAt);
        expect(stored.approvedAt.getTime()).toBe(ownerApprovedAt);

        const events = await prisma.activity.findMany({
            where: { type: "QUOTATION_APPROVED" },
        });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            entityType: "Quotation",
            entityId: quotation.id,
            summary: expect.stringContaining(quotation.number),
            metadata: expect.objectContaining({
                quotationNumber: quotation.number,
                customerId: customer.id,
                customerName: "Ada Solar",
                itemCount: 1,
                total: "360.00",
                customerApprovedAt,
            }),
        });
        expect(events[0].metadata.approvedAt).toBe(
            response.body.approvedAt,
        );
    });

    it("requires a customerApprovedAt timestamp", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({});

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field: "customerApprovedAt" })],
        });

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.status).toBe("DRAFT");
        expect(
            await prisma.activity.count({
                where: { type: "QUOTATION_APPROVED" },
            }),
        ).toBe(0);
    });

    it("rejects an invalid customerApprovedAt timestamp", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt: "not-a-date" });

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("blocks approval of an expired quotation until validity is extended", async () => {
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
        expect(stored.approvedAt).toBeNull();
        expect(stored.customerApprovedAt).toBeNull();

        const extended = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: "2030-01-01T00:00:00.000Z" });

        expect(extended.status).toBe(200);
        expect(extended.body.validUntil).toBe("2030-01-01T00:00:00.000Z");

        const approved = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt });

        expect(approved.status).toBe(200);
        expect(approved.body.status).toBe("APPROVED");

        stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.status).toBe("APPROVED");
    });

    it.each(["REJECTED", "CONVERTED", "APPROVED"])(
        "rejects approval from %s",
        async (status) => {
            const customer = await createCustomer();
            const product = await createProduct();
            const quotation = await createQuotation(customer.id, [
                { productId: product.id, quantity: 1 },
            ]);

            await prisma.quotation.update({
                where: { id: quotation.id },
                data: { status },
            });

            const response = await agent
                .post(`/api/quotations/${quotation.id}/approve`)
                .send({ customerApprovedAt });

            expect(response.status).toBe(409);
            expect(response.body.error.code).toBe("INVALID_STATE");
        },
    );

    it("returns 404 for an unknown quotation and 400 for an invalid id", async () => {
        const missing = await agent
            .post("/api/quotations/999999/approve")
            .send({ customerApprovedAt });
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const invalid = await agent
            .post("/api/quotations/not-a-number/approve")
            .send({ customerApprovedAt });
        expect(invalid.status).toBe(400);
        expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("POST /api/quotations/:id/reject", () => {
    it("rejects a draft quotation and makes rejection terminal", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent.post(
            `/api/quotations/${quotation.id}/reject`,
        );

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: quotation.id,
            status: "REJECTED",
        });

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.status).toBe("REJECTED");

        const approve = await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt: new Date().toISOString() });
        expect(approve.status).toBe(409);
        expect(approve.body.error.code).toBe("INVALID_STATE");

        const renew = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: "2030-01-01T00:00:00.000Z" });
        expect(renew.status).toBe(409);

        const again = await agent.post(
            `/api/quotations/${quotation.id}/reject`,
        );
        expect(again.status).toBe(409);
    });

    it("can reject an approved quotation", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" })
            .expect(200);

        const response = await agent.post(
            `/api/quotations/${quotation.id}/reject`,
        );

        expect(response.status).toBe(200);
        expect(response.body.status).toBe("REJECTED");
    });

    it("rejects a converted quotation with 409", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await prisma.quotation.update({
            where: { id: quotation.id },
            data: { status: "CONVERTED" },
        });

        const response = await agent.post(
            `/api/quotations/${quotation.id}/reject`,
        );

        expect(response.status).toBe(409);
        expect(response.body.error.code).toBe("INVALID_STATE");
    });

    it("returns 404 for an unknown quotation and 400 for an invalid id", async () => {
        const missing = await agent.post(
            "/api/quotations/999999/reject",
        );
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const invalid = await agent.post(
            "/api/quotations/not-a-number/reject",
        );
        expect(invalid.status).toBe(400);
        expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("PATCH /api/quotations/:id/validity", () => {
    it("extends validity for a draft quotation without changing snapshots", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 2 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: "2031-06-30T00:00:00.000Z" });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: quotation.id,
            status: "DRAFT",
            validUntil: "2031-06-30T00:00:00.000Z",
            total: quotation.total,
        });
        expect(response.body.items).toEqual(quotation.items);
        expect(response.body.notes).toBe(quotation.notes);
    });

    it("extends validity for an approved quotation", async () => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        await agent
            .post(`/api/quotations/${quotation.id}/approve`)
            .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" })
            .expect(200);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send({ validUntil: "2032-12-31T00:00:00.000Z" });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            status: "APPROVED",
            validUntil: "2032-12-31T00:00:00.000Z",
        });
    });

    it.each(["REJECTED", "CONVERTED"])(
        "rejects validity changes for a %s quotation",
        async (status) => {
            const customer = await createCustomer();
            const product = await createProduct();
            const quotation = await createQuotation(customer.id, [
                { productId: product.id, quantity: 1 },
            ]);

            await prisma.quotation.update({
                where: { id: quotation.id },
                data: { status },
            });

            const response = await agent
                .patch(`/api/quotations/${quotation.id}/validity`)
                .send({ validUntil: "2030-01-01T00:00:00.000Z" });

            expect(response.status).toBe(409);
            expect(response.body.error.code).toBe("INVALID_STATE");
        },
    );

    it.each([
        ["missing validUntil", {}],
        ["empty validUntil", { validUntil: "" }],
        ["invalid validUntil", { validUntil: "not-a-date" }],
    ])("rejects %s", async (_label, payload) => {
        const customer = await createCustomer();
        const product = await createProduct();
        const quotation = await createQuotation(customer.id, [
            { productId: product.id, quantity: 1 },
        ]);

        const response = await agent
            .patch(`/api/quotations/${quotation.id}/validity`)
            .send(payload);

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field: "validUntil" })],
        });

        const stored = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
        expect(stored.validUntil.toISOString()).toBe(
            quotation.validUntil,
        );
    });

    it("returns 404 for an unknown quotation and 400 for an invalid id", async () => {
        const missing = await agent
            .patch("/api/quotations/999999/validity")
            .send({ validUntil: "2030-01-01T00:00:00.000Z" });
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const invalid = await agent
            .patch("/api/quotations/not-a-number/validity")
            .send({ validUntil: "2030-01-01T00:00:00.000Z" });
        expect(invalid.status).toBe(400);
        expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    });
});
