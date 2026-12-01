import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so allocator tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_allocator_test_${process.pid}_${Date.now()}`;

let admin;
let prisma;
let allocateReservations;
let stockIn;
let skuCounter = 0;
let invoiceCounter = 0;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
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

    skuCounter = 0;
    invoiceCounter = 0;
}

async function createCustomer(overrides = {}) {
    return prisma.customer.create({
        data: {
            name: "Test Customer",
            address: "1 Main Street",
            ...overrides,
        },
    });
}

async function createProduct(overrides = {}) {
    skuCounter += 1;

    return prisma.product.create({
        data: {
            name: "Solar Panel",
            sku: `SKU-${skuCounter}`,
            onHand: 0,
            reserved: 0,
            lowStockThreshold: 0,
            unitCost: "100.00",
            unitPrice: "150.00",
            defaultWarrantyMonths: 12,
            ...overrides,
        },
    });
}

async function createInvoice({
    customerId,
    status = "APPROVED",
    approvedAt = new Date("2026-12-01T08:00:00Z"),
    number,
} = {}) {
    invoiceCounter += 1;

    return prisma.invoice.create({
        data: {
            number:
                number ??
                `INV-2026-${String(invoiceCounter).padStart(4, "0")}`,
            customerId,
            status,
            approvedAt: status === "APPROVED" ? approvedAt : null,
        },
    });
}

async function createItem({
    invoiceId,
    productId,
    quantity,
    reservedQty = 0,
    consumedQty = 0,
    nameSnapshot = "Solar Panel",
}) {
    return prisma.invoiceItem.create({
        data: {
            invoiceId,
            productId,
            nameSnapshot,
            quantity,
            unitPrice: "150.00",
            reservedQty,
            consumedQty,
        },
    });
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
    ({ allocateReservations } = await import(
        "../src/modules/inventory/reservationAllocator.js"
    ));
    ({ stockIn } = await import(
        "../src/modules/inventory/inventory.service.js"
    ));
}, 60000);

beforeEach(async () => {
    await clearBusinessData();
});

afterAll(async () => {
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

describe("allocateReservations", () => {
    it("reserves older approved invoices first and reports a partial shortage", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const firstInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt: new Date("2026-12-01T08:00:00Z"),
        });
        const secondInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt: new Date("2026-12-01T09:00:00Z"),
        });
        const firstItem = await createItem({
            invoiceId: firstInvoice.id,
            productId: product.id,
            quantity: 4,
        });
        const secondItem = await createItem({
            invoiceId: secondInvoice.id,
            productId: product.id,
            quantity: 4,
        });

        const result = await prisma.$transaction((tx) =>
            allocateReservations(tx),
        );

        expect(
            result.allocated.map((entry) => ({
                invoiceId: entry.invoiceId,
                quantity: entry.quantity,
            })),
        ).toEqual([
            { invoiceId: firstInvoice.id, quantity: 4 },
            { invoiceId: secondInvoice.id, quantity: 1 },
        ]);

        expect(result.remainingShortages).toHaveLength(1);
        expect(result.remainingShortages[0]).toMatchObject({
            invoiceId: secondInvoice.id,
            invoiceItemId: secondItem.id,
            quantity: 3,
            reservedQty: 1,
        });

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 5, reserved: 5 });

        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: firstItem.id },
                })
            ).reservedQty,
        ).toBe(4);
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: secondItem.id },
                })
            ).reservedQty,
        ).toBe(1);

        const movements = await prisma.inventoryMovement.findMany({
            orderBy: { id: "asc" },
        });
        expect(movements).toHaveLength(2);
        expect(movements[0]).toMatchObject({
            productId: product.id,
            type: "RESERVE",
            quantity: 4,
            referenceType: "INVOICE",
            referenceId: firstInvoice.id,
        });
        expect(movements[1]).toMatchObject({
            productId: product.id,
            type: "RESERVE",
            quantity: 1,
            referenceType: "INVOICE",
            referenceId: secondInvoice.id,
        });

        const activities = await prisma.activity.findMany({
            where: { type: "INVENTORY_RESERVATION" },
            orderBy: { id: "asc" },
        });
        expect(activities).toHaveLength(2);
        expect(activities[0]).toMatchObject({
            entityType: "Invoice",
            entityId: firstInvoice.id,
        });
        expect(activities[1]).toMatchObject({
            entityType: "Invoice",
            entityId: secondInvoice.id,
        });
    });

    it("does not double-reserve when allocation runs again", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const firstInvoice = await createInvoice({ customerId: customer.id });
        const secondInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt: new Date("2026-12-01T09:00:00Z"),
        });
        await createItem({
            invoiceId: firstInvoice.id,
            productId: product.id,
            quantity: 4,
        });
        await createItem({
            invoiceId: secondInvoice.id,
            productId: product.id,
            quantity: 4,
        });

        await prisma.$transaction((tx) => allocateReservations(tx));

        const movementCount = await prisma.inventoryMovement.count();
        const activityCount = await prisma.activity.count({
            where: { type: "INVENTORY_RESERVATION" },
        });

        const secondRun = await prisma.$transaction((tx) =>
            allocateReservations(tx),
        );

        expect(secondRun.allocated).toEqual([]);
        expect(secondRun.remainingShortages).toHaveLength(1);
        expect(secondRun.remainingShortages[0]).toMatchObject({
            invoiceId: secondInvoice.id,
            quantity: 3,
        });

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 5, reserved: 5 });
        expect(await prisma.inventoryMovement.count()).toBe(movementCount);
        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RESERVATION" },
            }),
        ).toBe(activityCount);
    });

    it("allocates new stock to the oldest outstanding demand", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const firstInvoice = await createInvoice({ customerId: customer.id });
        const secondInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt: new Date("2026-12-01T09:00:00Z"),
        });
        await createItem({
            invoiceId: firstInvoice.id,
            productId: product.id,
            quantity: 4,
        });
        await createItem({
            invoiceId: secondInvoice.id,
            productId: product.id,
            quantity: 4,
        });

        await prisma.$transaction((tx) => allocateReservations(tx));

        // Receiving stock now runs the allocator automatically, so the oldest
        // outstanding demand is served in the same transaction as the receipt.
        const receipt = await stockIn({ productId: product.id, quantity: 3 });

        expect(receipt.allocation.allocated).toEqual([
            expect.objectContaining({
                invoiceId: secondInvoice.id,
                quantity: 3,
            }),
        ]);
        expect(receipt.allocation.remainingShortages).toEqual([]);

        const result = await prisma.$transaction((tx) =>
            allocateReservations(tx),
        );

        expect(result.allocated).toHaveLength(0);
        expect(result.remainingShortages).toEqual([]);

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 8, reserved: 8 });
        expect(
            (
                await prisma.invoiceItem.findFirstOrThrow({
                    where: { invoiceId: secondInvoice.id },
                })
            ).reservedQty,
        ).toBe(4);
    });

    it("leaves no partial writes when the caller transaction fails", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 10 });
        const invoice = await createInvoice({ customerId: customer.id });
        const item = await createItem({
            invoiceId: invoice.id,
            productId: product.id,
            quantity: 5,
        });

        await expect(
            prisma.$transaction(async (tx) => {
                await allocateReservations(tx);
                throw new Error("rollback allocation");
            }),
        ).rejects.toThrow("rollback allocation");

        expect(
            await prisma.product.findUniqueOrThrow({
                where: { id: product.id },
            }),
        ).toMatchObject({ onHand: 10, reserved: 0 });
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: item.id },
                })
            ).reservedQty,
        ).toBe(0);
        expect(await prisma.inventoryMovement.count()).toBe(0);
        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RESERVATION" },
            }),
        ).toBe(0);
    });

    it("ignores pending and void invoices", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 10 });
        const pendingInvoice = await createInvoice({
            customerId: customer.id,
            status: "PENDING",
        });
        const voidInvoice = await createInvoice({
            customerId: customer.id,
            status: "VOID",
        });
        const approvedInvoice = await createInvoice({
            customerId: customer.id,
            status: "APPROVED",
        });

        const pendingItem = await createItem({
            invoiceId: pendingInvoice.id,
            productId: product.id,
            quantity: 3,
        });
        const voidItem = await createItem({
            invoiceId: voidInvoice.id,
            productId: product.id,
            quantity: 3,
        });
        const approvedItem = await createItem({
            invoiceId: approvedInvoice.id,
            productId: product.id,
            quantity: 2,
        });

        const result = await prisma.$transaction((tx) =>
            allocateReservations(tx),
        );

        expect(result.allocated).toHaveLength(1);
        expect(result.allocated[0]).toMatchObject({
            invoiceId: approvedInvoice.id,
            quantity: 2,
        });
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: pendingItem.id },
                })
            ).reservedQty,
        ).toBe(0);
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: voidItem.id },
                })
            ).reservedQty,
        ).toBe(0);
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: approvedItem.id },
                })
            ).reservedQty,
        ).toBe(2);
        expect(
            await prisma.product.findUniqueOrThrow({
                where: { id: product.id },
            }),
        ).toMatchObject({ reserved: 2 });
    });

    it("restricts allocation to the requested products", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            name: "Solar Panel",
            onHand: 10,
        });
        const inverter = await createProduct({
            name: "Inverter",
            onHand: 10,
        });
        const invoice = await createInvoice({ customerId: customer.id });
        const panelItem = await createItem({
            invoiceId: invoice.id,
            productId: panel.id,
            quantity: 3,
            nameSnapshot: "Solar Panel",
        });
        const inverterItem = await createItem({
            invoiceId: invoice.id,
            productId: inverter.id,
            quantity: 3,
            nameSnapshot: "Inverter",
        });

        const result = await prisma.$transaction((tx) =>
            allocateReservations(tx, [panel.id]),
        );

        expect(result.allocated).toHaveLength(1);
        expect(result.allocated[0].productId).toBe(panel.id);
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: panelItem.id },
                })
            ).reservedQty,
        ).toBe(3);
        expect(
            (
                await prisma.invoiceItem.findUniqueOrThrow({
                    where: { id: inverterItem.id },
                })
            ).reservedQty,
        ).toBe(0);
        expect(
            await prisma.product.findUniqueOrThrow({
                where: { id: panel.id },
            }),
        ).toMatchObject({ reserved: 3 });
        expect(
            await prisma.product.findUniqueOrThrow({
                where: { id: inverter.id },
            }),
        ).toMatchObject({ reserved: 0 });

        const movements = await prisma.inventoryMovement.findMany();
        expect(movements).toHaveLength(1);
        expect(movements[0].productId).toBe(panel.id);
    });

    it("breaks approval ties by invoice id and then item id", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const approvedAt = new Date("2026-12-01T08:00:00Z");
        const firstInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt,
        });
        const secondInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt,
        });
        await createItem({
            invoiceId: firstInvoice.id,
            productId: product.id,
            quantity: 4,
        });
        await createItem({
            invoiceId: secondInvoice.id,
            productId: product.id,
            quantity: 4,
        });

        const result = await prisma.$transaction((tx) =>
            allocateReservations(tx),
        );

        expect(result.allocated).toHaveLength(2);
        expect(result.allocated[0]).toMatchObject({
            invoiceId: firstInvoice.id,
            quantity: 4,
        });
        expect(result.allocated[1]).toMatchObject({
            invoiceId: secondInvoice.id,
            quantity: 1,
        });
    });

    it("does not double-reserve under concurrent allocations", async () => {
        const customer = await createCustomer();
        const product = await createProduct({ onHand: 5 });
        const firstInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt: new Date("2026-12-01T08:00:00Z"),
        });
        const secondInvoice = await createInvoice({
            customerId: customer.id,
            approvedAt: new Date("2026-12-01T09:00:00Z"),
        });
        await createItem({
            invoiceId: firstInvoice.id,
            productId: product.id,
            quantity: 4,
        });
        await createItem({
            invoiceId: secondInvoice.id,
            productId: product.id,
            quantity: 4,
        });

        const results = await Promise.allSettled([
            prisma.$transaction((tx) => allocateReservations(tx)),
            prisma.$transaction((tx) => allocateReservations(tx)),
        ]);

        for (const result of results) {
            if (result.status === "rejected") {
                expect(result.reason).toMatchObject({
                    status: 409,
                    code: "CONFLICT",
                });
            }
        }

        expect(
            results.some((result) => result.status === "fulfilled"),
        ).toBe(true);

        const storedProduct = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
        expect(storedProduct).toMatchObject({ onHand: 5, reserved: 5 });

        const items = await prisma.invoiceItem.findMany({
            orderBy: { id: "asc" },
        });
        expect(items[0].reservedQty).toBe(4);
        expect(items[1].reservedQty).toBe(1);

        const movements = await prisma.inventoryMovement.findMany();
        expect(
            movements.reduce((total, movement) => total + movement.quantity, 0),
        ).toBe(5);
        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RESERVATION" },
            }),
        ).toBe(2);
    });
});
