import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Provision a throwaway database so the demo seed is exercised against real
// PostgreSQL without touching the development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_seed_demo_test_${process.pid}_${Date.now()}`;

const EXISTING_USERNAME = "demo-seed-existing-user";
const EXISTING_PASSWORD_HASH = "existing-password-hash";
const EXISTING_PRODUCT_SKU = "REAL-EXISTING-001";
const EXISTING_CUSTOMER_NAME = "Existing Real Customer";

let admin;
let prisma;
let seedDemo;
let DEMO_MARKER;
let computeWarrantyExpiry;
let computeWarrantyStatus;
let getWarrantyAlertDays;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

async function snapshot() {
    return {
        customers: await prisma.customer.count(),
        products: await prisma.product.count(),
        quotations: await prisma.quotation.count(),
        invoices: await prisma.invoice.count(),
        installations: await prisma.installation.count(),
        warranties: await prisma.warranty.count(),
        movements: await prisma.inventoryMovement.count(),
        activities: await prisma.activity.count(),
        users: await prisma.user.count(),
    };
}

async function demoProduct(sku) {
    return prisma.product.findUniqueOrThrow({ where: { sku } });
}

async function approvedReservedByProduct() {
    const items = await prisma.invoiceItem.findMany({
        where: { invoice: { is: { status: "APPROVED" } } },
        select: { productId: true, reservedQty: true },
    });
    const totals = new Map();

    for (const item of items) {
        totals.set(
            item.productId,
            (totals.get(item.productId) ?? 0) + item.reservedQty,
        );
    }

    return totals;
}

async function demoQuotation(token) {
    return prisma.quotation.findFirstOrThrow({
        where: { notes: { contains: token } },
    });
}

async function demoInvoice(token) {
    const quotation = await demoQuotation(token);

    return prisma.invoice.findFirstOrThrow({
        where: { quotationId: quotation.id },
        include: { items: { orderBy: { id: "asc" } } },
    });
}

async function demoInstallation(token) {
    return prisma.installation.findFirstOrThrow({
        where: { notes: { contains: token } },
        include: {
            items: { include: { warranties: true } },
            warranties: true,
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
    process.env.SEED_DEMO = "1";
    process.env.NODE_ENV = "test";

    ({ prisma } = await import("../lib/prisma.js"));
    ({ seedDemo, DEMO_MARKER } = await import("../scripts/seed-demo.js"));
    ({
        computeWarrantyExpiry,
        computeWarrantyStatus,
        getWarrantyAlertDays,
    } = await import("../src/modules/warranties/warranties.service.js"));

    // Pre-existing rows prove the seed does not delete data or touch users.
    await prisma.user.create({
        data: {
            username: EXISTING_USERNAME,
            passwordHash: EXISTING_PASSWORD_HASH,
        },
    });
    await prisma.product.create({
        data: {
            name: "Existing Real Panel",
            sku: EXISTING_PRODUCT_SKU,
            onHand: 7,
            reserved: 0,
            lowStockThreshold: 0,
            unitCost: "1.00",
            unitPrice: "2.00",
            defaultWarrantyMonths: 12,
        },
    });
    await prisma.customer.create({
        data: {
            name: EXISTING_CUSTOMER_NAME,
            email: "real.customer@example.com",
            address: "1 Real Street",
        },
    });
}, 60000);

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

describe("demo seed", () => {
    it("refuses to run without explicit opt-in and leaves data untouched", async () => {
        const before = await snapshot();

        await expect(
            seedDemo({
                env: { ...process.env, SEED_DEMO: "" },
                log: () => {},
            }),
        ).rejects.toThrow("SEED_DEMO=1");

        expect(await snapshot()).toEqual(before);
    });

    it("seeds consistent relationships and is idempotent on rerun", async () => {
        const env = {
            ...process.env,
            SEED_DEMO: "1",
            NODE_ENV: "test",
        };

        const first = await seedDemo({ env, log: () => {} });
        const afterFirst = await snapshot();

        expect(first.customersCreated).toBeGreaterThan(0);
        expect(first.productsCreated).toBeGreaterThan(0);
        expect(first.quotationsCreated).toBeGreaterThan(0);
        expect(first.invoicesCreated).toBeGreaterThan(0);
        expect(first.installationsCreated).toBeGreaterThan(0);

        // Existing rows and users are untouched.
        const existingUser = await prisma.user.findUniqueOrThrow({
            where: { username: EXISTING_USERNAME },
        });
        expect(existingUser.passwordHash).toBe(EXISTING_PASSWORD_HASH);

        const existingProduct = await prisma.product.findUniqueOrThrow({
            where: { sku: EXISTING_PRODUCT_SKU },
        });
        expect(existingProduct.onHand).toBe(7);

        expect(
            await prisma.customer.findFirst({
                where: { name: EXISTING_CUSTOMER_NAME },
            }),
        ).not.toBeNull();

        // Products, stock buckets, and approved invoice reservations agree.
        const products = await prisma.product.findMany({
            where: { sku: { startsWith: "DEMO-" } },
            orderBy: { sku: "asc" },
        });
        const reservedTotals = await approvedReservedByProduct();

        expect(products).toHaveLength(7);

        for (const product of products) {
            expect(product.onHand).toBeGreaterThanOrEqual(0);
            expect(product.reserved).toBeGreaterThanOrEqual(0);
            expect(product.onHand).toBeGreaterThanOrEqual(product.reserved);
            expect(product.reserved).toBe(
                reservedTotals.get(product.id) ?? 0,
            );
        }

        const panel = await demoProduct("DEMO-PANEL-450");
        const inverter5k = await demoProduct("DEMO-INVERTER-5K");
        const inverter3k = await demoProduct("DEMO-INVERTER-3K");
        const battery = await demoProduct("DEMO-BATTERY-10KWH");
        const meter = await demoProduct("DEMO-METER-BIDIR");
        const rail = await demoProduct("DEMO-MOUNT-RAIL");
        const cable = await demoProduct("DEMO-CABLE-6MM");

        expect(panel).toMatchObject({ onHand: 49, reserved: 16 });
        expect(inverter5k).toMatchObject({ onHand: 9, reserved: 1 });
        expect(inverter3k).toMatchObject({ onHand: 3, reserved: 2 });
        expect(battery).toMatchObject({ onHand: 5, reserved: 1 });
        expect(meter).toMatchObject({ onHand: 9, reserved: 2 });
        expect(rail).toMatchObject({ onHand: 30, reserved: 0 });
        expect(cable).toMatchObject({ onHand: 20, reserved: 0 });

        // The completed scenario exercised partial consume, return, and damage.
        const reyesInvoice = await demoInvoice(
            "demo:v1:quotation:reyes",
        );

        expect(reyesInvoice.status).toBe("APPROVED");

        const reyesPanelItem = reyesInvoice.items.find(
            (item) => item.productId === panel.id,
        );
        const reyesInverterItem = reyesInvoice.items.find(
            (item) => item.productId === inverter5k.id,
        );

        expect(reyesPanelItem).toMatchObject({
            quantity: 8,
            reservedQty: 2,
            consumedQty: 6,
            returnedQty: 1,
            damagedQty: 1,
        });
        expect(reyesInverterItem).toMatchObject({
            quantity: 1,
            reservedQty: 0,
            consumedQty: 1,
            returnedQty: 0,
            damagedQty: 0,
        });

        for (const item of reyesInvoice.items) {
            expect(item.reservedQty).toBeGreaterThanOrEqual(0);
            expect(item.consumedQty).toBeGreaterThanOrEqual(0);
            expect(item.returnedQty).toBeGreaterThanOrEqual(0);
            expect(item.damagedQty).toBeGreaterThanOrEqual(0);
            expect(item.reservedQty + item.consumedQty).toBeLessThanOrEqual(
                item.quantity,
            );
        }

        // Installation counters reconcile to their released quantities.
        const reyesInstallation = await demoInstallation(
            "demo:v1:installation:reyes",
        );
        const northwindInstallation = await demoInstallation(
            "demo:v1:installation:northwind",
        );
        const harborInstallation = await demoInstallation(
            "demo:v1:installation:harbor",
        );
        const villanuevaInstallation = await demoInstallation(
            "demo:v1:installation:villanueva",
        );
        const mercadoInstallation = await demoInstallation(
            "demo:v1:installation:mercado",
        );
        const delacruzInstallation = await demoInstallation(
            "demo:v1:installation:delacruz",
        );

        expect(reyesInstallation.status).toBe("COMPLETED");
        expect(northwindInstallation.status).toBe("SCHEDULED");
        expect(harborInstallation.status).toBe("PENDING");
        expect(villanuevaInstallation.status).toBe("COMPLETED");
        expect(villanuevaInstallation.invoiceId).toBeNull();
        expect(mercadoInstallation.status).toBe("IN_PROGRESS");
        expect(delacruzInstallation.status).toBe("CANCELLED");

        for (const installation of [
            reyesInstallation,
            villanuevaInstallation,
        ]) {
            expect(installation.completedAt).not.toBeNull();

            for (const item of installation.items) {
                expect(item.releasedQty).toBe(
                    item.consumedQty + item.returnedQty + item.damagedQty,
                );
            }
        }

        for (const item of delacruzInstallation.items) {
            expect(item.releasedQty).toBe(
                item.consumedQty + item.returnedQty + item.damagedQty,
            );
        }

        for (const item of mercadoInstallation.items) {
            expect(item.releasedQty).toBe(item.quantity);
            expect(item.consumedQty).toBe(0);
            expect(
                item.releasedQty -
                    item.consumedQty -
                    item.returnedQty -
                    item.damagedQty,
            ).toBeGreaterThan(0);
        }

        // Warranty links point at the consumed line and expiry is derived.
        const warranties = await prisma.warranty.findMany({
            include: { installationItem: true, installation: true },
        });

        expect(warranties).toHaveLength(6);

        for (const warranty of warranties) {
            expect(warranty.installationItem.installationId).toBe(
                warranty.installationId,
            );
            expect(warranty.installationItem.productId).toBe(
                warranty.productId,
            );
            expect(warranty.quantity).toBe(
                warranty.installationItem.consumedQty,
            );
            expect(warranty.expiresAt.getTime()).toBe(
                computeWarrantyExpiry(
                    warranty.startDate,
                    warranty.durationMonths,
                ).getTime(),
            );
        }

        const reyesWarranties = await prisma.warranty.findMany({
            where: { installationId: reyesInstallation.id },
        });
        const panelWarranty = reyesWarranties.find(
            (warranty) => warranty.productId === panel.id,
        );

        expect(panelWarranty).toBeDefined();
        expect(
            computeWarrantyStatus(panelWarranty.expiresAt, {
                alertDays: getWarrantyAlertDays(),
            }),
        ).toBe("EXPIRING_SOON");

        // Low stock is derived from availability, not a stale flag.
        const lowStock = products
            .filter(
                (product) =>
                    product.lowStockThreshold > 0 &&
                    product.onHand - product.reserved <=
                        product.lowStockThreshold,
            )
            .map((product) => product.sku)
            .sort();

        expect(lowStock).toEqual([
            "DEMO-BATTERY-10KWH",
            "DEMO-INVERTER-3K",
        ]);

        // All documented lifecycle statuses and activity types are represented.
        const quotationStatuses = new Set(
            (
                await prisma.quotation.findMany({
                    where: { notes: { contains: DEMO_MARKER } },
                    select: { status: true },
                })
            ).map((quotation) => quotation.status),
        );

        expect(quotationStatuses).toEqual(
            new Set(["DRAFT", "APPROVED", "REJECTED", "CONVERTED"]),
        );

        const invoiceStatuses = new Set(
            (
                await prisma.invoice.findMany({
                    where: {
                        quotation: {
                            is: { notes: { contains: DEMO_MARKER } },
                        },
                    },
                    select: { status: true },
                })
            ).map((invoice) => invoice.status),
        );

        expect(invoiceStatuses).toEqual(
            new Set(["PENDING", "APPROVED", "VOID"]),
        );

        const installationStatuses = new Set(
            (
                await prisma.installation.findMany({
                    where: { notes: { contains: DEMO_MARKER } },
                    select: { status: true },
                })
            ).map((installation) => installation.status),
        );

        expect(installationStatuses).toEqual(
            new Set([
                "PENDING",
                "SCHEDULED",
                "IN_PROGRESS",
                "COMPLETED",
                "CANCELLED",
            ]),
        );

        const activityTypes = new Set(
            (
                await prisma.activity.findMany({
                    select: { type: true },
                })
            ).map((activity) => activity.type),
        );

        for (const type of [
            "QUOTATION_CREATED",
            "QUOTATION_APPROVED",
            "INVOICE_ISSUED",
            "INVOICE_VOIDED",
            "INSTALLATION_CREATED",
            "INSTALLATION_STATUS_CHANGED",
            "INSTALLATION_COMPLETED",
            "INSTALLATION_CANCELLED",
            "INVENTORY_RECEIPT",
            "INVENTORY_RESERVATION",
            "INVENTORY_RELEASE",
            "INVENTORY_DEDUCTION",
            "INVENTORY_RETURN",
            "INVENTORY_DAMAGE",
        ]) {
            expect(activityTypes.has(type)).toBe(true);
        }

        expect(activityTypes.has("PAYMENT_RECORDED")).toBe(false);

        // Rerunning reuses every demo record and changes no counts.
        const second = await seedDemo({ env, log: () => {} });

        expect(await snapshot()).toEqual(afterFirst);
        expect(second.customersCreated).toBe(0);
        expect(second.productsCreated).toBe(0);
        expect(second.receiptsCreated).toBe(0);
        expect(second.quotationsCreated).toBe(0);
        expect(second.invoicesCreated).toBe(0);
        expect(second.installationsCreated).toBe(0);
        expect(second.completions).toBe(0);
        expect(second.cancellations).toBe(0);
    }, 120000);
});
