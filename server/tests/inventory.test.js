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
