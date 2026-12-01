import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so inventory tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_inventory_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "inventory-user",
    password: "inventory-password",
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

function productPayload(overrides = {}) {
    return {
        name: "Solar Panel",
        sku: "PANEL-001",
        onHand: 0,
        lowStockThreshold: 5,
        unitCost: "120.50",
        unitPrice: "180.00",
        defaultWarrantyMonths: 12,
        ...overrides,
    };
}

async function createProduct(overrides = {}) {
    const response = await agent
        .post("/api/products")
        .send(productPayload(overrides));

    expect(response.status).toBe(201);

    return response.body;
}

let invoiceCounter = 0;

async function createApprovedInvoice({
    approvedAt = new Date("2026-12-01T08:00:00Z"),
} = {}) {
    invoiceCounter += 1;

    const customer = await prisma.customer.create({
        data: {
            name: `Customer ${invoiceCounter}`,
            address: "1 Main Street",
        },
    });

    return prisma.invoice.create({
        data: {
            number: `INV-2026-${String(invoiceCounter).padStart(4, "0")}`,
            customerId: customer.id,
            status: "APPROVED",
            approvedAt,
        },
    });
}

function createInvoiceItem(invoice, product, quantity) {
    return prisma.invoiceItem.create({
        data: {
            invoiceId: invoice.id,
            productId: product.id,
            nameSnapshot: product.name,
            quantity,
            unitPrice: "180.00",
        },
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

describe("inventory route authentication", () => {
    it("requires a session for every inventory endpoint", async () => {
        const responses = await Promise.all([
            request(app)
                .post("/api/inventory/stock-in")
                .send({ productId: 1, quantity: 1 }),
            request(app)
                .post("/api/inventory/adjustments")
                .send({ productId: 1, delta: -1, reason: "Recount" }),
            request(app).get("/api/inventory/movements"),
            request(app).get("/api/inventory/alerts"),
            request(app).post("/api/inventory/reservations/allocate").send({}),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});

describe("POST /api/inventory/stock-in", () => {
    it("increases on-hand stock and appends one STOCK_IN movement", async () => {
        const product = await createProduct();

        const response = await agent.post("/api/inventory/stock-in").send({
            productId: product.id,
            quantity: 5,
            reference: "  PO-100  ",
            notes: "  Delivered to warehouse  ",
        });

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            movement: {
                id: expect.any(Number),
                productId: product.id,
                type: "STOCK_IN",
                quantity: 5,
                reason: "PO-100 — Delivered to warehouse",
                referenceType: "MANUAL",
                referenceId: null,
            },
            product: {
                id: product.id,
                sku: "PANEL-001",
                onHand: 5,
                reserved: 0,
                available: 5,
            },
        });

        const stored = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(stored.onHand).toBe(5);
        expect(stored.reserved).toBe(0);

        const movements = await prisma.inventoryMovement.findMany({
            where: { productId: product.id },
        });
        expect(movements).toHaveLength(1);
        expect(movements[0]).toMatchObject({
            type: "STOCK_IN",
            quantity: 5,
            reason: "PO-100 — Delivered to warehouse",
            referenceType: "MANUAL",
            referenceId: null,
        });

        const activities = await prisma.activity.findMany({
            where: { type: "INVENTORY_RECEIPT" },
        });
        expect(activities).toHaveLength(1);
        expect(activities[0]).toMatchObject({
            entityType: "Product",
            entityId: product.id,
            metadata: expect.objectContaining({
                productId: product.id,
                sku: "PANEL-001",
                quantity: 5,
                reference: "PO-100",
                notes: "Delivered to warehouse",
                onHand: 5,
                reserved: 0,
                available: 5,
            }),
        });
        expect(activities[0].metadata.movementId).toBe(
            response.body.movement.id,
        );
    });

    it("keeps reserved stock unchanged and availability consistent", async () => {
        const product = await createProduct({ onHand: 4 });

        await prisma.product.update({
            where: { id: product.id },
            data: { reserved: 2 },
        });

        const response = await agent.post("/api/inventory/stock-in").send({
            productId: product.id,
            quantity: 3,
        });

        expect(response.status).toBe(201);
        expect(response.body.product).toMatchObject({
            onHand: 7,
            reserved: 2,
            available: 5,
        });
        expect(response.body.movement.reason).toBeNull();
    });

    it.each([
        ["missing product", { quantity: 1 }, "productId"],
        ["missing quantity", { productId: 1 }, "quantity"],
        ["zero quantity", { productId: 1, quantity: 0 }, "quantity"],
        ["negative quantity", { productId: 1, quantity: -2 }, "quantity"],
        ["fractional quantity", { productId: 1, quantity: 1.5 }, "quantity"],
    ])("rejects %s without writing", async (_label, payload, field) => {
        const product = await createProduct();

        const response = await agent.post("/api/inventory/stock-in").send({
            ...payload,
            productId: payload.productId === 1 ? product.id : payload.productId,
        });

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field })],
        });
        expect(await prisma.inventoryMovement.count()).toBe(0);
        expect(await prisma.activity.count()).toBe(0);

        const stored = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(stored.onHand).toBe(0);
    });

    it("returns 404 for an unknown product", async () => {
        const response = await agent.post("/api/inventory/stock-in").send({
            productId: 999999,
            quantity: 1,
        });

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
        expect(await prisma.inventoryMovement.count()).toBe(0);
        expect(await prisma.activity.count()).toBe(0);
    });
});

describe("POST /api/inventory/adjustments", () => {
    it("applies a negative signed delta and appends one ADJUSTMENT", async () => {
        const product = await createProduct({ onHand: 10 });

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -3,
                reason: "Damaged in storage",
            });

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            movement: {
                productId: product.id,
                type: "ADJUSTMENT",
                quantity: -3,
                reason: "Damaged in storage",
                referenceType: "MANUAL",
            },
            product: {
                onHand: 7,
                reserved: 0,
                available: 7,
            },
        });

        const stored = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(stored.onHand).toBe(7);

        const activities = await prisma.activity.findMany({
            where: { type: "INVENTORY_ADJUSTMENT" },
        });
        expect(activities).toHaveLength(1);
        expect(activities[0].metadata).toMatchObject({
            productId: product.id,
            delta: -3,
            reason: "Damaged in storage",
            onHand: 7,
            reserved: 0,
            available: 7,
        });
    });

    it("applies a positive signed delta with reserved stock present", async () => {
        const product = await createProduct({ onHand: 10 });

        await prisma.product.update({
            where: { id: product.id },
            data: { reserved: 4 },
        });

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: 2,
                reason: "Recount correction",
            });

        expect(response.status).toBe(201);
        expect(response.body.product).toMatchObject({
            onHand: 12,
            reserved: 4,
            available: 8,
        });
        expect(response.body.movement.quantity).toBe(2);
    });

    it("rejects an adjustment that would make on-hand lower than reserved", async () => {
        const product = await createProduct({ onHand: 5 });

        await prisma.product.update({
            where: { id: product.id },
            data: { reserved: 4 },
        });

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -2,
                reason: "Recount correction",
            });

        expect(response.status).toBe(409);
        expect(response.body.error).toMatchObject({
            code: "INVALID_STATE",
            message:
                "Adjustment would make on-hand stock lower than reserved stock",
        });

        const stored = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(stored.onHand).toBe(5);
        expect(stored.reserved).toBe(4);
        expect(await prisma.inventoryMovement.count()).toBe(0);
        expect(await prisma.activity.count()).toBe(0);
    });

    it("rejects an adjustment that would make on-hand negative", async () => {
        const product = await createProduct({ onHand: 2 });

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -3,
                reason: "Recount correction",
            });

        expect(response.status).toBe(409);
        expect(response.body.error).toMatchObject({
            code: "INVALID_STATE",
            message: "Adjustment would make on-hand stock negative",
        });
        expect(await prisma.inventoryMovement.count()).toBe(0);
    });

    it.each([
        ["missing reason", { delta: -1 }, "reason"],
        ["blank reason", { delta: -1, reason: "   " }, "reason"],
        ["zero delta", { delta: 0, reason: "Recount" }, "delta"],
        ["fractional delta", { delta: 1.5, reason: "Recount" }, "delta"],
        ["missing delta", { reason: "Recount" }, "delta"],
    ])("rejects %s without writing", async (_label, payload, field) => {
        const product = await createProduct({ onHand: 10 });

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({ productId: product.id, ...payload });

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field })],
        });
        expect(await prisma.inventoryMovement.count()).toBe(0);
        expect(await prisma.activity.count()).toBe(0);
    });

    it("returns 404 for an unknown product", async () => {
        const response = await agent
            .post("/api/inventory/adjustments")
            .send({ productId: 999999, delta: 1, reason: "Recount" });

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
    });
});

describe("GET /api/inventory/movements", () => {
    async function seedMovement(productId, overrides = {}) {
        return prisma.inventoryMovement.create({
            data: {
                productId,
                type: "STOCK_IN",
                quantity: 1,
                referenceType: "MANUAL",
                ...overrides,
            },
        });
    }

    it("lists movements newest-first with product context and filters", async () => {
        const panel = await createProduct();
        const inverter = await createProduct({
            name: "Inverter",
            sku: "INV-001",
        });

        const first = await seedMovement(panel.id, {
            quantity: 5,
            createdAt: new Date("2026-12-01T08:00:00Z"),
        });
        const second = await seedMovement(panel.id, {
            type: "ADJUSTMENT",
            quantity: -1,
            reason: "Damaged",
            createdAt: new Date("2026-12-01T12:00:00Z"),
        });
        const third = await seedMovement(inverter.id, {
            type: "RESERVE",
            quantity: 2,
            referenceType: "INVOICE",
            referenceId: 3,
            createdAt: new Date("2026-12-01T16:00:00Z"),
        });

        const all = await agent.get("/api/inventory/movements");

        expect(all.status).toBe(200);
        expect(all.body.total).toBe(3);
        expect(all.body.items.map((item) => item.id)).toEqual([
            third.id,
            second.id,
            first.id,
        ]);
        expect(all.body.items[0]).toMatchObject({
            type: "RESERVE",
            quantity: 2,
            referenceType: "INVOICE",
            referenceId: 3,
            product: { id: inverter.id, name: "Inverter", sku: "INV-001" },
        });

        const byProduct = await agent.get(
            `/api/inventory/movements?productId=${panel.id}`,
        );
        expect(byProduct.status).toBe(200);
        expect(byProduct.body.total).toBe(2);
        expect(
            byProduct.body.items.every((item) => item.productId === panel.id),
        ).toBe(true);

        const byType = await agent.get(
            "/api/inventory/movements?type=adjustment",
        );
        expect(byType.status).toBe(200);
        expect(byType.body.total).toBe(1);
        expect(byType.body.items[0].id).toBe(second.id);

        const byDate = await agent.get(
            "/api/inventory/movements?from=2026-12-01&to=2026-12-01",
        );
        expect(byDate.status).toBe(200);
        expect(byDate.body.total).toBe(3);

        const byTime = await agent.get(
            "/api/inventory/movements?from=2026-12-01T09:00:00Z&to=2026-12-01T17:00:00Z",
        );
        expect(byTime.status).toBe(200);
        expect(byTime.body.items.map((item) => item.id)).toEqual([
            third.id,
            second.id,
        ]);
    });

    it("paginates with a default of 20 and a maximum of 100", async () => {
        const product = await createProduct();

        await prisma.inventoryMovement.createMany({
            data: Array.from({ length: 25 }, (_value, index) => ({
                productId: product.id,
                type: "STOCK_IN",
                quantity: index + 1,
                createdAt: new Date(
                    `2026-12-01T${String(index).padStart(2, "0")}:00:00Z`,
                ),
            })),
        });

        const firstPage = await agent.get("/api/inventory/movements");

        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(25);
        expect(firstPage.body.items).toHaveLength(20);
        expect(firstPage.body.items[0].quantity).toBe(25);

        const secondPage = await agent.get(
            "/api/inventory/movements?page=2&limit=10",
        );

        expect(secondPage.status).toBe(200);
        expect(secondPage.body.total).toBe(25);
        expect(secondPage.body.items).toHaveLength(10);

        const tooLarge = await agent.get(
            "/api/inventory/movements?limit=101",
        );

        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "limit must not exceed 100",
        });
    });

    it("rejects invalid filters", async () => {
        const cases = [
            "?productId=0",
            "?type=TRANSFER",
            "?from=not-a-date",
            "?from=2026-12-02&to=2026-12-01",
        ];

        for (const query of cases) {
            const response = await agent.get(
                `/api/inventory/movements${query}`,
            );

            expect(response.status).toBe(400);
            expect(response.body.error.code).toBe("VALIDATION_ERROR");
        }
    });

    it("exposes no update or delete route for ledger rows", async () => {
        const product = await createProduct();
        const movement = await seedMovement(product.id);

        const responses = await Promise.all([
            agent.patch(`/api/inventory/movements/${movement.id}`).send({
                quantity: 99,
            }),
            agent.delete(`/api/inventory/movements/${movement.id}`),
            agent.post("/api/inventory/movements").send({
                productId: product.id,
                type: "STOCK_IN",
                quantity: 1,
            }),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(404);
        }

        expect(await prisma.inventoryMovement.count()).toBe(1);
    });
});

describe("GET /api/inventory/alerts", () => {
    it("returns only products at or below a non-zero threshold", async () => {
        const below = await createProduct({
            name: "Below Threshold",
            sku: "LOW-BELOW",
            onHand: 4,
            lowStockThreshold: 5,
        });
        const atThreshold = await createProduct({
            name: "At Threshold",
            sku: "LOW-AT",
            onHand: 5,
            lowStockThreshold: 5,
        });
        await createProduct({
            name: "Above Threshold",
            sku: "LOW-ABOVE",
            onHand: 6,
            lowStockThreshold: 5,
        });
        await createProduct({
            name: "Disabled Alert",
            sku: "LOW-DISABLED",
            onHand: 0,
            lowStockThreshold: 0,
        });
        const zeroAvailable = await createProduct({
            name: "Zero Available",
            sku: "LOW-ZERO",
            onHand: 0,
            lowStockThreshold: 1,
        });
        const reservedStock = await createProduct({
            name: "Reserved Stock",
            sku: "LOW-RESERVED",
            onHand: 8,
            lowStockThreshold: 3,
        });
        await prisma.product.update({
            where: { id: reservedStock.id },
            data: { reserved: 5 },
        });

        const response = await agent.get("/api/inventory/alerts");

        expect(response.status).toBe(200);
        expect(response.body.total).toBe(4);
        expect(response.body.items.map((item) => item.sku)).toEqual([
            "LOW-AT",
            "LOW-BELOW",
            "LOW-RESERVED",
            "LOW-ZERO",
        ]);
        expect(response.body.items[0]).toMatchObject({
            id: atThreshold.id,
            available: 5,
            lowStockThreshold: 5,
            isLowStock: true,
            unitCost: "120.50",
        });
        expect(response.body.items[1]).toMatchObject({
            id: below.id,
            available: 4,
            isLowStock: true,
        });
        // Availability, not on-hand, drives the alert: 8 on hand - 5 reserved.
        expect(response.body.items[2]).toMatchObject({
            id: reservedStock.id,
            onHand: 8,
            reserved: 5,
            available: 3,
            isLowStock: true,
        });
        expect(response.body.items[3]).toMatchObject({
            id: zeroAvailable.id,
            available: 0,
            isLowStock: true,
        });
    });

    it("returns an empty alert list when no threshold is configured", async () => {
        await createProduct({ onHand: 0, lowStockThreshold: 0 });

        const response = await agent.get("/api/inventory/alerts");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ items: [], total: 0 });
    });
});

describe("POST /api/inventory/reservations/allocate", () => {
    it("allocates approved demand FIFO and reports remaining shortages", async () => {
        const product = await createProduct({
            onHand: 3,
            lowStockThreshold: 0,
        });
        const oldestInvoice = await createApprovedInvoice({
            approvedAt: new Date("2026-12-01T08:00:00Z"),
        });
        const oldestItem = await createInvoiceItem(
            oldestInvoice,
            product,
            2,
        );
        const newerInvoice = await createApprovedInvoice({
            approvedAt: new Date("2026-12-02T08:00:00Z"),
        });
        const newerItem = await createInvoiceItem(newerInvoice, product, 4);

        const response = await agent
            .post("/api/inventory/reservations/allocate")
            .send({});

        expect(response.status).toBe(200);
        expect(response.body.allocated).toHaveLength(2);
        expect(response.body.allocated[0]).toMatchObject({
            invoiceId: oldestInvoice.id,
            invoiceNumber: oldestInvoice.number,
            invoiceItemId: oldestItem.id,
            productId: product.id,
            sku: "PANEL-001",
            productName: "Solar Panel",
            quantity: 2,
            reservedQty: 2,
        });
        expect(response.body.allocated[1]).toMatchObject({
            invoiceId: newerInvoice.id,
            invoiceNumber: newerInvoice.number,
            invoiceItemId: newerItem.id,
            quantity: 1,
            reservedQty: 1,
        });
        expect(response.body.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                invoiceItemId: newerItem.id,
                productId: product.id,
                quantity: 3,
                reservedQty: 1,
                orderedQuantity: 4,
                consumedQty: 0,
            }),
        ]);

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct.onHand).toBe(3);
        expect(storedProduct.reserved).toBe(3);

        const items = await prisma.invoiceItem.findMany({
            orderBy: { id: "asc" },
        });
        expect(items.map((item) => item.reservedQty)).toEqual([2, 1]);

        expect(
            await prisma.inventoryMovement.count({ where: { type: "RESERVE" } }),
        ).toBe(2);
        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RESERVATION" },
            }),
        ).toBe(2);
    });

    it("is idempotent when repeated without new stock", async () => {
        const product = await createProduct({
            onHand: 3,
            lowStockThreshold: 0,
        });
        const invoice = await createApprovedInvoice();
        const item = await createInvoiceItem(invoice, product, 5);

        const first = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: [product.id] });
        expect(first.status).toBe(200);
        expect(first.body.allocated).toHaveLength(1);
        expect(first.body.remainingShortages).toHaveLength(1);

        const second = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: [product.id] });

        expect(second.status).toBe(200);
        expect(second.body.allocated).toEqual([]);
        expect(second.body.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: invoice.id,
                invoiceItemId: item.id,
                quantity: 2,
                reservedQty: 3,
            }),
        ]);

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct.reserved).toBe(3);
        const storedItem = await prisma.invoiceItem.findUniqueOrThrow({
            where: { id: item.id },
        });
        expect(storedItem.reservedQty).toBe(3);
        expect(
            await prisma.inventoryMovement.count({ where: { type: "RESERVE" } }),
        ).toBe(1);
    });

    it("restricts allocation to the requested products", async () => {
        const selected = await createProduct({
            name: "Selected",
            sku: "ALLOC-SELECTED",
            onHand: 2,
            lowStockThreshold: 0,
        });
        const other = await createProduct({
            name: "Other",
            sku: "ALLOC-OTHER",
            onHand: 2,
            lowStockThreshold: 0,
        });
        const selectedItem = await createInvoiceItem(
            await createApprovedInvoice(),
            selected,
            2,
        );
        const otherItem = await createInvoiceItem(
            await createApprovedInvoice(),
            other,
            2,
        );

        const response = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: String(selected.id) });

        expect(response.status).toBe(200);
        expect(response.body.allocated).toHaveLength(1);
        expect(response.body.allocated[0].productId).toBe(selected.id);
        expect(response.body.remainingShortages).toEqual([]);

        const items = await prisma.invoiceItem.findMany({
            where: { id: { in: [selectedItem.id, otherItem.id] } },
        });
        const byId = new Map(items.map((item) => [item.id, item]));
        expect(byId.get(selectedItem.id).reservedQty).toBe(2);
        expect(byId.get(otherItem.id).reservedQty).toBe(0);
    });

    it("treats an empty product filter as a no-op", async () => {
        const product = await createProduct({
            onHand: 2,
            lowStockThreshold: 0,
        });
        const invoice = await createApprovedInvoice();
        const item = await createInvoiceItem(invoice, product, 2);

        const response = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: [] });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            allocated: [],
            remainingShortages: [],
        });

        const storedItem = await prisma.invoiceItem.findUniqueOrThrow({
            where: { id: item.id },
        });
        expect(storedItem.reservedQty).toBe(0);
    });

    it.each([
        ["zero id", { productIds: 0 }],
        ["negative id", { productIds: -1 }],
        ["fractional id", { productIds: 1.5 }],
        ["non-numeric id", { productIds: "abc" }],
        ["invalid id in an array", { productIds: [1, 0] }],
    ])("rejects %s without reserving stock", async (_label, payload) => {
        const product = await createProduct({
            onHand: 2,
            lowStockThreshold: 0,
        });
        await createInvoiceItem(await createApprovedInvoice(), product, 2);

        const response = await agent
            .post("/api/inventory/reservations/allocate")
            .send(payload);

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field: "productIds" })],
        });

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct.reserved).toBe(0);
        expect(await prisma.inventoryMovement.count()).toBe(0);
    });

    it("rejects a non-object payload", async () => {
        const response = await agent
            .post("/api/inventory/reservations/allocate")
            .send([1]);

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("allocation triggered by stock changes", () => {
    it("reserves outstanding approved demand after a stock receipt", async () => {
        const product = await createProduct({
            onHand: 0,
            lowStockThreshold: 0,
        });
        const invoice = await createApprovedInvoice();
        const item = await createInvoiceItem(invoice, product, 5);

        const response = await agent
            .post("/api/inventory/stock-in")
            .send({ productId: product.id, quantity: 3 });

        expect(response.status).toBe(201);
        expect(response.body.product).toMatchObject({
            id: product.id,
            onHand: 3,
            reserved: 3,
            available: 0,
        });
        expect(response.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: invoice.id,
                invoiceItemId: item.id,
                quantity: 3,
                reservedQty: 3,
            }),
        ]);
        expect(response.body.allocation.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: invoice.id,
                invoiceItemId: item.id,
                quantity: 2,
            }),
        ]);

        const storedItem = await prisma.invoiceItem.findUniqueOrThrow({
            where: { id: item.id },
        });
        expect(storedItem.reservedQty).toBe(3);

        const movements = await prisma.inventoryMovement.findMany({
            orderBy: { id: "asc" },
        });
        expect(movements.map((movement) => movement.type)).toEqual([
            "STOCK_IN",
            "RESERVE",
        ]);
    });

    it("gives newly received stock to the oldest outstanding demand", async () => {
        const product = await createProduct({
            onHand: 0,
            lowStockThreshold: 0,
        });
        const oldestInvoice = await createApprovedInvoice({
            approvedAt: new Date("2026-12-01T08:00:00Z"),
        });
        const oldestItem = await createInvoiceItem(
            oldestInvoice,
            product,
            2,
        );
        const newerInvoice = await createApprovedInvoice({
            approvedAt: new Date("2026-12-02T08:00:00Z"),
        });
        const newerItem = await createInvoiceItem(newerInvoice, product, 2);

        const response = await agent
            .post("/api/inventory/stock-in")
            .send({ productId: product.id, quantity: 3 });

        expect(response.status).toBe(201);
        expect(response.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: oldestInvoice.id,
                quantity: 2,
            }),
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                quantity: 1,
            }),
        ]);
        expect(response.body.allocation.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                quantity: 1,
            }),
        ]);

        const items = await prisma.invoiceItem.findMany({
            where: { id: { in: [oldestItem.id, newerItem.id] } },
        });
        const byId = new Map(items.map((item) => [item.id, item]));
        expect(byId.get(oldestItem.id).reservedQty).toBe(2);
        expect(byId.get(newerItem.id).reservedQty).toBe(1);
    });

    it("allocates after a positive adjustment", async () => {
        const product = await createProduct({
            onHand: 1,
            lowStockThreshold: 0,
        });
        const invoice = await createApprovedInvoice();
        const item = await createInvoiceItem(invoice, product, 2);

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: 2,
                reason: "Recount correction",
            });

        expect(response.status).toBe(201);
        expect(response.body.product).toMatchObject({
            onHand: 3,
            reserved: 2,
            available: 1,
        });
        expect(response.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: invoice.id,
                invoiceItemId: item.id,
                quantity: 2,
            }),
        ]);

        const storedItem = await prisma.invoiceItem.findUniqueOrThrow({
            where: { id: item.id },
        });
        expect(storedItem.reservedQty).toBe(2);
    });

    it("does not allocate after a negative adjustment", async () => {
        const product = await createProduct({
            onHand: 5,
            lowStockThreshold: 0,
        });
        const invoice = await createApprovedInvoice();
        const item = await createInvoiceItem(invoice, product, 2);

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -1,
                reason: "Damaged in storage",
            });

        expect(response.status).toBe(201);
        expect(response.body.product).toMatchObject({
            onHand: 4,
            reserved: 0,
            available: 4,
        });
        expect(response.body.allocation).toEqual({
            allocated: [],
            remainingShortages: [],
        });

        const storedItem = await prisma.invoiceItem.findUniqueOrThrow({
            where: { id: item.id },
        });
        expect(storedItem.reservedQty).toBe(0);
        expect(
            await prisma.inventoryMovement.count({ where: { type: "RESERVE" } }),
        ).toBe(0);
    });
});
