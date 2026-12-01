import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T14 exercises the inventory slice as a workflow: product creation, stock
// receipt, adjustments, low-stock alerts, FIFO allocation, idempotency, and
// the movement history. It uses a throwaway PostgreSQL database so the
// development database is never touched.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_inventory_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "inventory-e2e-user",
    password: "inventory-e2e-password",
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
        name: "E2E Solar Panel",
        sku: "E2E-PANEL-001",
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

async function createApprovedInvoice({
    number,
    approvedAt,
    product,
    quantity,
}) {
    const customer = await prisma.customer.create({
        data: {
            name: `Customer ${number}`,
            address: "1 Main Street",
        },
    });

    const invoice = await prisma.invoice.create({
        data: {
            number,
            customerId: customer.id,
            status: "APPROVED",
            approvedAt,
        },
    });

    const item = await prisma.invoiceItem.create({
        data: {
            invoiceId: invoice.id,
            productId: product.id,
            nameSnapshot: product.name,
            quantity,
            unitPrice: "180.00",
        },
    });

    return { invoice, item };
}

function expectAvailability(product) {
    expect(product.available).toBe(product.onHand - product.reserved);
}

async function getAlerts() {
    const response = await agent.get("/api/inventory/alerts");

    expect(response.status).toBe(200);

    return response.body;
}

async function getMovementHistory(productId, query = {}) {
    const response = await agent
        .get("/api/inventory/movements")
        .query({ productId, limit: 100, ...query });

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

describe("inventory end-to-end workflow", () => {
    it("keeps availability, alerts, allocation, and history consistent from receipt to allocation", async () => {
        const product = await createProduct();
        const zeroThresholdProduct = await createProduct({
            name: "E2E Cable",
            sku: "E2E-CABLE-001",
            lowStockThreshold: 0,
        });

        expectAvailability(product);
        expect(product).toMatchObject({
            onHand: 0,
            reserved: 0,
            available: 0,
            isLowStock: true,
        });
        expect(zeroThresholdProduct.isLowStock).toBe(false);

        const initialAlerts = await getAlerts();
        expect(initialAlerts.total).toBe(1);
        expect(initialAlerts.items.map((item) => item.id)).toEqual([
            product.id,
        ]);

        const lowStockList = await agent
            .get("/api/products")
            .query({ lowStock: true });

        expect(lowStockList.status).toBe(200);
        expect(lowStockList.body.total).toBe(1);
        expect(lowStockList.body.items[0].id).toBe(product.id);

        const receipt = await agent
            .post("/api/inventory/stock-in")
            .send({
                productId: product.id,
                quantity: 10,
                reference: "PO-100",
                notes: "Delivered to warehouse",
            });

        expect(receipt.status).toBe(201);
        expectAvailability(receipt.body.product);
        expect(receipt.body.product).toMatchObject({
            onHand: 10,
            reserved: 0,
            available: 10,
        });
        expect(receipt.body.allocation).toEqual({
            allocated: [],
            remainingShortages: [],
        });
        expect((await getAlerts()).total).toBe(0);

        const positiveAdjustment = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: 2,
                reason: "Recount correction",
            });

        expect(positiveAdjustment.status).toBe(201);
        expectAvailability(positiveAdjustment.body.product);
        expect(positiveAdjustment.body.product).toMatchObject({
            onHand: 12,
            reserved: 0,
            available: 12,
        });

        const negativeAdjustment = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -1,
                reason: "Damaged during handling",
            });

        expect(negativeAdjustment.status).toBe(201);
        expectAvailability(negativeAdjustment.body.product);
        expect(negativeAdjustment.body.product).toMatchObject({
            onHand: 11,
            reserved: 0,
            available: 11,
        });

        const rejectedAdjustment = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -20,
                reason: "Invalid stock count",
            });

        expect(rejectedAdjustment.status).toBe(409);
        expect(rejectedAdjustment.body.error.code).toBe("INVALID_STATE");
        expect((await getMovementHistory(product.id)).total).toBe(3);

        const { invoice: olderInvoice, item: olderItem } =
            await createApprovedInvoice({
                number: "INV-2026-0001",
                approvedAt: new Date("2026-01-01T08:00:00Z"),
                product,
                quantity: 8,
            });
        const { invoice: newerInvoice, item: newerItem } =
            await createApprovedInvoice({
                number: "INV-2026-0002",
                approvedAt: new Date("2026-02-01T08:00:00Z"),
                product,
                quantity: 8,
            });

        const allocation = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: product.id });

        expect(allocation.status).toBe(200);
        expect(allocation.body.allocated).toEqual([
            expect.objectContaining({
                invoiceId: olderInvoice.id,
                invoiceNumber: "INV-2026-0001",
                invoiceItemId: olderItem.id,
                productId: product.id,
                quantity: 8,
                reservedQty: 8,
            }),
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                invoiceNumber: "INV-2026-0002",
                invoiceItemId: newerItem.id,
                productId: product.id,
                quantity: 3,
                reservedQty: 3,
            }),
        ]);
        expect(allocation.body.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                invoiceItemId: newerItem.id,
                quantity: 5,
                reservedQty: 3,
                orderedQuantity: 8,
            }),
        ]);

        const reservedProduct = await agent.get(`/api/products/${product.id}`);
        expect(reservedProduct.status).toBe(200);
        expectAvailability(reservedProduct.body);
        expect(reservedProduct.body).toMatchObject({
            onHand: 11,
            reserved: 11,
            available: 0,
            isLowStock: true,
        });

        const alertsAfterAllocation = await getAlerts();
        expect(alertsAfterAllocation.total).toBe(1);
        expect(alertsAfterAllocation.items[0].id).toBe(product.id);

        const idempotentAllocation = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: product.id });

        expect(idempotentAllocation.status).toBe(200);
        expect(idempotentAllocation.body.allocated).toEqual([]);
        expect(idempotentAllocation.body.remainingShortages).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                quantity: 5,
            }),
        ]);
        expect((await getMovementHistory(product.id)).total).toBe(5);

        const adjustmentBelowReserved = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: -1,
                reason: "Recount while fully reserved",
            });

        expect(adjustmentBelowReserved.status).toBe(409);
        expect(adjustmentBelowReserved.body.error.code).toBe("INVALID_STATE");
        expect((await getMovementHistory(product.id)).total).toBe(5);

        const restock = await agent
            .post("/api/inventory/stock-in")
            .send({
                productId: product.id,
                quantity: 5,
                reference: "PO-101",
            });

        expect(restock.status).toBe(201);
        expectAvailability(restock.body.product);
        expect(restock.body.product).toMatchObject({
            onHand: 16,
            reserved: 16,
            available: 0,
        });
        expect(restock.body.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: newerInvoice.id,
                invoiceItemId: newerItem.id,
                quantity: 5,
                reservedQty: 8,
            }),
        ]);
        expect(restock.body.allocation.remainingShortages).toEqual([]);

        const allocationAfterRestock = await agent
            .post("/api/inventory/reservations/allocate")
            .send({ productIds: product.id });

        expect(allocationAfterRestock.status).toBe(200);
        expect(allocationAfterRestock.body).toEqual({
            allocated: [],
            remainingShortages: [],
        });

        const finalAdjustment = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: product.id,
                delta: 10,
                reason: "Found extra stock during audit",
            });

        expect(finalAdjustment.status).toBe(201);
        expectAvailability(finalAdjustment.body.product);
        expect(finalAdjustment.body.product).toMatchObject({
            onHand: 26,
            reserved: 16,
            available: 10,
        });
        expect(finalAdjustment.body.allocation).toEqual({
            allocated: [],
            remainingShortages: [],
        });
        expect((await getAlerts()).total).toBe(0);

        const history = await getMovementHistory(product.id);

        expect(history.total).toBe(8);
        expect(
            history.items.map((movement) => ({
                type: movement.type,
                quantity: movement.quantity,
            })),
        ).toEqual([
            { type: "ADJUSTMENT", quantity: 10 },
            { type: "RESERVE", quantity: 5 },
            { type: "STOCK_IN", quantity: 5 },
            { type: "RESERVE", quantity: 3 },
            { type: "RESERVE", quantity: 8 },
            { type: "ADJUSTMENT", quantity: -1 },
            { type: "ADJUSTMENT", quantity: 2 },
            { type: "STOCK_IN", quantity: 10 },
        ]);
        expect(history.items[0].reason).toBe(
            "Found extra stock during audit",
        );
        expect(history.items[1]).toMatchObject({
            referenceType: "INVOICE",
            referenceId: newerInvoice.id,
            reason: "Reserved for invoice INV-2026-0002",
        });
        expect(history.items[2].reason).toBe("PO-101");
        expect(history.items[7]).toMatchObject({
            referenceType: "MANUAL",
            referenceId: null,
            reason: "PO-100 — Delivered to warehouse",
        });
        expect(history.items[0].product).toMatchObject({
            id: product.id,
            name: "E2E Solar Panel",
            sku: "E2E-PANEL-001",
        });

        const reserveHistory = await getMovementHistory(product.id, {
            type: "RESERVE",
        });

        expect(reserveHistory.total).toBe(3);
        expect(
            reserveHistory.items.map((movement) => movement.quantity),
        ).toEqual([5, 3, 8]);

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({
            onHand: 26,
            reserved: 16,
        });

        const storedItems = await prisma.invoiceItem.findMany({
            where: {
                id: { in: [olderItem.id, newerItem.id] },
            },
            orderBy: { id: "asc" },
        });
        expect(storedItems.map((item) => item.reservedQty)).toEqual([8, 8]);
    }, 60000);

    it("uses the documented low-stock boundary and disables alerts at threshold zero", async () => {
        const boundaryProduct = await createProduct({
            name: "E2E Inverter",
            sku: "E2E-INVERTER-001",
            onHand: 5,
            lowStockThreshold: 5,
        });
        const zeroThresholdProduct = await createProduct({
            name: "E2E Mounting Rail",
            sku: "E2E-RAIL-001",
            onHand: 0,
            lowStockThreshold: 0,
        });

        expect(boundaryProduct.isLowStock).toBe(true);
        expect(zeroThresholdProduct.isLowStock).toBe(false);

        const atThreshold = await getAlerts();
        expect(atThreshold.total).toBe(1);
        expect(atThreshold.items.map((item) => item.id)).toEqual([
            boundaryProduct.id,
        ]);

        const aboveThreshold = await agent
            .post("/api/inventory/adjustments")
            .send({
                productId: boundaryProduct.id,
                delta: 1,
                reason: "Recount above threshold",
            });

        expect(aboveThreshold.status).toBe(201);
        expectAvailability(aboveThreshold.body.product);
        expect(aboveThreshold.body.product).toMatchObject({
            onHand: 6,
            reserved: 0,
            available: 6,
        });

        const updatedBoundary = await agent.get(
            `/api/products/${boundaryProduct.id}`,
        );

        expect(updatedBoundary.status).toBe(200);
        expect(updatedBoundary.body).toMatchObject({
            onHand: 6,
            reserved: 0,
            available: 6,
            isLowStock: false,
        });
        expect((await getAlerts()).total).toBe(0);

        const lowStockList = await agent
            .get("/api/products")
            .query({ lowStock: true });

        expect(lowStockList.status).toBe(200);
        expect(lowStockList.body.total).toBe(0);
    }, 30000);
});
