import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so product tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_products_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "products-user",
    password: "products-password",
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
        onHand: 10,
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

describe("product route authentication", () => {
    it("requires a session for every product endpoint", async () => {
        const responses = await Promise.all([
            request(app).get("/api/products"),
            request(app).post("/api/products").send(productPayload()),
            request(app).get("/api/products/1"),
            request(app).patch("/api/products/1").send({ name: "Updated" }),
            request(app).delete("/api/products/1"),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});

describe("POST /api/products", () => {
    it("creates a product and returns computed availability", async () => {
        const response = await agent.post("/api/products").send(
            productPayload({
                name: "  Solar Panel  ",
                sku: "  PANEL-001  ",
            }),
        );

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            id: expect.any(Number),
            name: "Solar Panel",
            sku: "PANEL-001",
            onHand: 10,
            reserved: 0,
            available: 10,
            lowStockThreshold: 5,
            isLowStock: false,
            unitCost: "120.50",
            unitPrice: "180.00",
            defaultWarrantyMonths: 12,
        });

        const stored = await prisma.product.findUniqueOrThrow({
            where: { sku: "PANEL-001" },
        });

        expect(stored.onHand).toBe(10);
        expect(stored.reserved).toBe(0);
        expect(stored.unitCost.toString()).toBe("120.5");
    });

    it("applies documented defaults", async () => {
        const response = await agent.post("/api/products").send({
            name: "Cable",
            sku: "CBL-001",
            unitCost: "1.5",
            unitPrice: "2",
        });

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            onHand: 0,
            reserved: 0,
            available: 0,
            lowStockThreshold: 0,
            isLowStock: false,
            unitCost: "1.50",
            unitPrice: "2.00",
            defaultWarrantyMonths: 12,
        });
    });

    it.each([
        ["missing name", { ...productPayload(), name: undefined }, "name"],
        ["blank name", { ...productPayload(), name: "   " }, "name"],
        ["missing sku", { ...productPayload(), sku: undefined }, "sku"],
        ["negative onHand", { ...productPayload(), onHand: -1 }, "onHand"],
        ["fractional onHand", { ...productPayload(), onHand: 1.5 }, "onHand"],
        [
            "negative lowStockThreshold",
            { ...productPayload(), lowStockThreshold: -1 },
            "lowStockThreshold",
        ],
        [
            "missing unitCost",
            { ...productPayload(), unitCost: undefined },
            "unitCost",
        ],
        ["negative unitCost", { ...productPayload(), unitCost: "-1" }, "unitCost"],
        [
            "too many unitCost decimals",
            { ...productPayload(), unitCost: "10.123" },
            "unitCost",
        ],
        [
            "non-numeric unitPrice",
            { ...productPayload(), unitPrice: "abc" },
            "unitPrice",
        ],
        [
            "negative warranty months",
            { ...productPayload(), defaultWarrantyMonths: -1 },
            "defaultWarrantyMonths",
        ],
        ["direct reserved", { ...productPayload(), reserved: 5 }, "reserved"],
    ])("rejects %s with a standard validation error", async (_label, payload, field) => {
        const response = await agent.post("/api/products").send(payload);

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field })],
        });
        expect(await prisma.product.count()).toBe(0);
    });

    it("returns 409 for a duplicate SKU", async () => {
        await createProduct();

        const response = await agent
            .post("/api/products")
            .send(productPayload({ name: "Another Panel" }));

        expect(response.status).toBe(409);
        expect(response.body.error).toMatchObject({
            code: "CONFLICT",
            message: "A product with this SKU already exists",
        });
    });
});

describe("GET /api/products", () => {
    it("lists products with availability, search, and the low-stock filter", async () => {
        const panel = await createProduct({
            name: "Alpha Panel",
            sku: "PANEL-001",
            onHand: 10,
            lowStockThreshold: 5,
        });
        const inverter = await createProduct({
            name: "Beta Inverter",
            sku: "INV-001",
            onHand: 3,
            lowStockThreshold: 1,
        });
        await createProduct({
            name: "Gamma Cable",
            sku: "CBL-001",
            onHand: 0,
            lowStockThreshold: 0,
        });

        // Simulate a reserved quantity created by the invoice allocator.
        await prisma.product.update({
            where: { id: inverter.id },
            data: { reserved: 2 },
        });

        const all = await agent.get("/api/products");

        expect(all.status).toBe(200);
        expect(all.body.total).toBe(3);
        expect(all.body.items).toHaveLength(3);

        const listedInverter = all.body.items.find(
            (item) => item.sku === "INV-001",
        );
        expect(listedInverter).toMatchObject({
            onHand: 3,
            reserved: 2,
            available: 1,
            isLowStock: true,
        });

        const listedCable = all.body.items.find(
            (item) => item.sku === "CBL-001",
        );
        expect(listedCable).toMatchObject({
            available: 0,
            lowStockThreshold: 0,
            isLowStock: false,
        });

        const lowStock = await agent.get("/api/products?lowStock=true");

        expect(lowStock.status).toBe(200);
        expect(lowStock.body.total).toBe(1);
        expect(lowStock.body.items).toEqual([
            expect.objectContaining({ id: inverter.id, sku: "INV-001" }),
        ]);

        const searched = await agent.get("/api/products?search=panel");

        expect(searched.status).toBe(200);
        expect(searched.body.total).toBe(1);
        expect(searched.body.items[0]).toMatchObject({
            id: panel.id,
            name: "Alpha Panel",
        });

        const searchedBySku = await agent.get("/api/products?search=inv-");

        expect(searchedBySku.body.total).toBe(1);
        expect(searchedBySku.body.items[0].sku).toBe("INV-001");
    });

    it("paginates with a default of 20 and a maximum of 100", async () => {
        await prisma.product.createMany({
            data: Array.from({ length: 25 }, (_value, index) => ({
                name: `Product ${String(index + 1).padStart(2, "0")}`,
                sku: `SKU-${String(index + 1).padStart(3, "0")}`,
                unitCost: "10.00",
                unitPrice: "15.00",
            })),
        });

        const firstPage = await agent.get("/api/products");

        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(25);
        expect(firstPage.body.items).toHaveLength(20);

        const secondPage = await agent.get("/api/products?page=2&limit=10");

        expect(secondPage.status).toBe(200);
        expect(secondPage.body.total).toBe(25);
        expect(secondPage.body.items).toHaveLength(10);

        const tooLarge = await agent.get("/api/products?limit=101");

        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "limit must not exceed 100",
        });
    });
});

describe("GET /api/products/:id", () => {
    it("returns availability and recent movements", async () => {
        const product = await createProduct();

        await prisma.inventoryMovement.createMany({
            data: [
                {
                    productId: product.id,
                    type: "STOCK_IN",
                    quantity: 5,
                    referenceType: "MANUAL",
                },
                {
                    productId: product.id,
                    type: "ADJUSTMENT",
                    quantity: -1,
                    reason: "Damaged in storage",
                    referenceType: "MANUAL",
                },
            ],
        });

        const response = await agent.get(`/api/products/${product.id}`);

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: product.id,
            onHand: 10,
            reserved: 0,
            available: 10,
        });
        expect(response.body.movements).toHaveLength(2);
        expect(response.body.movements[0]).toMatchObject({
            type: "ADJUSTMENT",
            quantity: -1,
            reason: "Damaged in storage",
        });
        expect(response.body.movements[1]).toMatchObject({
            type: "STOCK_IN",
            quantity: 5,
        });
    });

    it("returns 404 for an unknown product and 400 for an invalid id", async () => {
        const missing = await agent.get("/api/products/999999");
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const invalid = await agent.get("/api/products/not-a-number");
        expect(invalid.status).toBe(400);
        expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("PATCH /api/products/:id", () => {
    it("updates editable fields without changing stock counters", async () => {
        const product = await createProduct();

        const response = await agent
            .patch(`/api/products/${product.id}`)
            .send({
                name: "Updated Panel",
                sku: "PANEL-002",
                lowStockThreshold: 2,
                unitCost: "90.5",
                unitPrice: 140,
                defaultWarrantyMonths: 24,
            });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: product.id,
            name: "Updated Panel",
            sku: "PANEL-002",
            onHand: 10,
            reserved: 0,
            available: 10,
            lowStockThreshold: 2,
            unitCost: "90.50",
            unitPrice: "140.00",
            defaultWarrantyMonths: 24,
        });

        const stored = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(stored.onHand).toBe(10);
        expect(stored.reserved).toBe(0);
    });

    it("rejects direct edits to onHand and reserved", async () => {
        const product = await createProduct();

        for (const field of ["onHand", "reserved"]) {
            const response = await agent
                .patch(`/api/products/${product.id}`)
                .send({ [field]: 99 });

            expect(response.status).toBe(400);
            expect(response.body.error).toMatchObject({
                code: "VALIDATION_ERROR",
                details: [expect.objectContaining({ field })],
            });
        }

        const stored = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(stored.onHand).toBe(10);
        expect(stored.reserved).toBe(0);
    });

    it("returns 409 when the new SKU is already in use", async () => {
        const first = await createProduct();
        const second = await createProduct({
            name: "Second Panel",
            sku: "PANEL-002",
        });

        const response = await agent
            .patch(`/api/products/${second.id}`)
            .send({ sku: first.sku });

        expect(response.status).toBe(409);
        expect(response.body.error.code).toBe("CONFLICT");
    });

    it("rejects empty updates and unknown products", async () => {
        const product = await createProduct();

        const empty = await agent
            .patch(`/api/products/${product.id}`)
            .send({});
        expect(empty.status).toBe(400);
        expect(empty.body.error.code).toBe("VALIDATION_ERROR");

        const missing = await agent
            .patch("/api/products/999999")
            .send({ name: "Missing" });
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");
    });
});

describe("DELETE /api/products/:id", () => {
    it("deletes an unreferenced product", async () => {
        const product = await createProduct();

        const response = await agent.delete(`/api/products/${product.id}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ message: "Product deleted" });
        expect(
            await prisma.product.findUnique({ where: { id: product.id } }),
        ).toBeNull();
    });

    it("returns 409 when the product is referenced", async () => {
        const product = await createProduct();

        await prisma.inventoryMovement.create({
            data: {
                productId: product.id,
                type: "STOCK_IN",
                quantity: 5,
                referenceType: "MANUAL",
            },
        });

        const response = await agent.delete(`/api/products/${product.id}`);

        expect(response.status).toBe(409);
        expect(response.body.error).toMatchObject({
            code: "CONFLICT",
            message:
                "Product is referenced by existing records and cannot be deleted",
        });
        expect(
            await prisma.product.findUnique({ where: { id: product.id } }),
        ).not.toBeNull();
    });

    it("returns 404 for an unknown product", async () => {
        const response = await agent.delete("/api/products/999999");

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
    });
});
