import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";

// Provision a throwaway PostgreSQL database so dashboard tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_dashboard_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "dashboard-user",
    password: "dashboard-password",
};

const DAY_MS = 24 * 60 * 60 * 1000;

const NON_PAYMENT_ACTIVITY_TYPES = [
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
    "INVENTORY_ADJUSTMENT",
    "INVENTORY_DAMAGE",
];

let admin;
let app;
let prisma;
let agent;
let sequence = 0;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function daysFromNow(days) {
    return new Date(Date.now() + days * DAY_MS);
}

function nextNumber(prefix, pad = 4) {
    sequence += 1;
    return `${prefix}-${String(sequence).padStart(pad, "0")}`;
}

async function clearBusinessData() {
    await prisma.activity.deleteMany();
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

async function createCustomer() {
    sequence += 1;
    return prisma.customer.create({
        data: {
            name: `Dashboard Customer ${sequence}`,
            address: "1 Summary Street",
        },
    });
}

async function createProduct(overrides = {}) {
    sequence += 1;
    return prisma.product.create({
        data: {
            name: `Dashboard Product ${sequence}`,
            sku: `DASH-${sequence}`,
            unitCost: "10.00",
            unitPrice: "20.00",
            ...overrides,
        },
    });
}

async function createInstallation(customer, status, extra = {}) {
    return prisma.installation.create({
        data: {
            number: nextNumber("INS"),
            customerId: customer.id,
            status,
            ...extra,
        },
    });
}

async function createQuotation(customer, status) {
    return prisma.quotation.create({
        data: {
            number: nextNumber("QT"),
            customerId: customer.id,
            status,
        },
    });
}

async function createInvoice(customer, product, status, counts = {}) {
    return prisma.invoice.create({
        data: {
            number: nextNumber("INV"),
            customerId: customer.id,
            status,
            items: {
                create: {
                    productId: product.id,
                    nameSnapshot: product.name,
                    quantity: counts.quantity ?? 1,
                    unitPrice: "20.00",
                    reservedQty: counts.reservedQty ?? 0,
                    consumedQty: counts.consumedQty ?? 0,
                },
            },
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
    sequence = 0;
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

describe("dashboard route authentication", () => {
    it("requires a session", async () => {
        const response = await request(app)
            .get("/api/dashboard/summary")
            .expect(401);

        expect(response.body.error.code).toBe("UNAUTHORIZED");
    });
});

describe("dashboard summary counts", () => {
    it("returns live inventory, workflow, shortage, and warranty counts", async () => {
        const customer = await createCustomer();

        const first = await createProduct({
            unitCost: "100.00",
            onHand: 10,
            reserved: 2,
            lowStockThreshold: 5,
        });
        const second = await createProduct({
            unitCost: "50.50",
            onHand: 3,
            reserved: 1,
            lowStockThreshold: 5,
        });
        const third = await createProduct({
            unitCost: "25.25",
            onHand: 4,
            reserved: 0,
            lowStockThreshold: 0,
        });
        const fourth = await createProduct({
            unitCost: "10.00",
            onHand: 1,
            reserved: 0,
            lowStockThreshold: 1,
        });

        for (const status of [
            "PENDING",
            "SCHEDULED",
            "IN_PROGRESS",
            "COMPLETED",
            "CANCELLED",
        ]) {
            await createInstallation(customer, status);
        }

        for (const status of [
            "DRAFT",
            "APPROVED",
            "REJECTED",
            "CONVERTED",
        ]) {
            await createQuotation(customer, status);
        }

        await createInvoice(customer, first, "APPROVED", {
            quantity: 5,
            reservedQty: 2,
        });
        await createInvoice(customer, second, "APPROVED", {
            quantity: 2,
            reservedQty: 2,
        });
        await createInvoice(customer, third, "PENDING", {
            quantity: 4,
            reservedQty: 0,
        });
        await createInvoice(customer, fourth, "VOID", {
            quantity: 3,
            reservedQty: 1,
        });

        const completed = await createInstallation(customer, "COMPLETED", {
            completedAt: new Date(),
        });
        const item = await prisma.installationItem.create({
            data: {
                installationId: completed.id,
                productId: first.id,
                quantity: 1,
                releasedQty: 1,
                consumedQty: 1,
            },
        });

        for (const expiresAt of [
            daysFromNow(-1),
            daysFromNow(10),
            daysFromNow(200),
        ]) {
            await prisma.warranty.create({
                data: {
                    installationId: completed.id,
                    installationItemId: item.id,
                    productId: first.id,
                    quantity: 1,
                    startDate: new Date(),
                    durationMonths: 12,
                    expiresAt,
                },
            });
        }

        const response = await agent.get("/api/dashboard/summary").expect(200);

        expect(response.body).toMatchObject({
            inventoryValue: "1262.50",
            lowStockCount: 2,
            activeInstallations: 3,
            pendingQuotations: 2,
            invoiceShortages: 1,
            expiringWarranties: 2,
        });
        expect(response.body.recentActivity).toEqual([]);
    });
});

describe("dashboard recent activity", () => {
    it("returns every non-payment type newest-first and excludes payments", async () => {
        const base = new Date("2026-01-01T00:00:00.000Z").getTime();

        for (const [index, type] of NON_PAYMENT_ACTIVITY_TYPES.entries()) {
            await prisma.activity.create({
                data: {
                    type,
                    summary: `${type} event`,
                    createdAt: new Date(base + index * 60_000),
                },
            });
        }

        // A reserved payment event must never reach the dashboard feed, even if
        // a row somehow exists.
        await prisma.activity.create({
            data: {
                type: "PAYMENT_RECORDED",
                summary: "Payment recorded",
                createdAt: new Date(base + 60 * 60_000),
            },
        });

        const response = await agent
            .get("/api/dashboard/summary")
            .query({ limit: 100 })
            .expect(200);

        const activity = response.body.recentActivity;

        expect(activity).toHaveLength(NON_PAYMENT_ACTIVITY_TYPES.length);
        expect(activity.map((row) => row.type)).toEqual(
            [...NON_PAYMENT_ACTIVITY_TYPES].reverse(),
        );
        expect(
            activity.some((row) => row.type === "PAYMENT_RECORDED"),
        ).toBe(false);
    });

    it("defaults to ten recent events", async () => {
        const base = new Date("2026-02-01T00:00:00.000Z").getTime();

        for (let index = 0; index < 12; index += 1) {
            await prisma.activity.create({
                data: {
                    type: "INVENTORY_RECEIPT",
                    summary: `Receipt ${index}`,
                    createdAt: new Date(base + index * 60_000),
                },
            });
        }

        const response = await agent.get("/api/dashboard/summary").expect(200);

        expect(response.body.recentActivity).toHaveLength(10);
        expect(response.body.recentActivity[0].summary).toBe("Receipt 11");
        expect(response.body.recentActivity[9].summary).toBe("Receipt 2");
    });

    it("rejects an out-of-range or malformed limit", async () => {
        for (const limit of ["0", "101", "abc", "1.5"]) {
            const response = await agent
                .get("/api/dashboard/summary")
                .query({ limit })
                .expect(400);

            expect(response.body.error.code).toBe("VALIDATION_ERROR");
        }
    });
});
