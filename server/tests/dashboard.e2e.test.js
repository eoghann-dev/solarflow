import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T38 verifies the dashboard and in-app alerts end to end. Unlike the T36
// summary suite, which seeds module rows directly, this workflow drives the
// real API: receive stock, convert and approve invoices, release/consume/
// complete installations, force warranty expiry through the warranty endpoint,
// and then prove the dashboard counts, valuation, alert feeds, and activity
// feed agree with the source modules. A throwaway PostgreSQL database keeps the
// development database untouched.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_dashboard_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "dashboard-e2e-user",
    password: "dashboard-e2e-password",
};

const DAY_MS = 24 * 60 * 60 * 1000;

const EXPECTED_ACTIVITY_TYPES = [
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

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function futureDate(days = 365) {
    return new Date(Date.now() + days * DAY_MS).toISOString();
}

function daysFromNow(days) {
    return new Date(Date.now() + days * DAY_MS);
}

function productPayload(overrides = {}) {
    return {
        name: "Solar Panel",
        sku: `PANEL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        onHand: 1,
        lowStockThreshold: 0,
        unitCost: "100.00",
        unitPrice: "200.00",
        defaultWarrantyMonths: 12,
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
    const response = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
        notes: "T38 dashboard workflow",
        items,
        ...overrides,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function approveQuotation(quotationId) {
    const response = await agent
        .post(`/api/quotations/${quotationId}/approve`)
        .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" });

    expect(response.status).toBe(200);

    return response.body;
}

async function convertQuotation(quotationId) {
    const response = await agent.post(`/api/quotations/${quotationId}/convert`);

    expect(response.status).toBe(201);

    return response.body;
}

async function approveInvoice(invoiceId) {
    const response = await agent.post(`/api/invoices/${invoiceId}/approve`);

    expect(response.status).toBe(200);

    return response.body.invoice;
}

async function createApprovedInvoice(customerId, items) {
    const quotation = await createQuotation(customerId, items);
    await approveQuotation(quotation.id);
    const invoice = await convertQuotation(quotation.id);

    return approveInvoice(invoice.id);
}

async function createInstallation(payload) {
    const response = await agent.post("/api/installations").send(payload);

    expect(response.status).toBe(201);

    return response.body;
}

async function moveToInProgress(id) {
    expect(
        (await agent.patch(`/api/installations/${id}`).send({
            status: "SCHEDULED",
        })).status,
    ).toBe(200);
    expect(
        (await agent.patch(`/api/installations/${id}`).send({
            status: "IN_PROGRESS",
        })).status,
    ).toBe(200);
}

function postAction(id, action, payload) {
    return agent.post(`/api/installations/${id}/${action}`).send(payload);
}

/**
 * Drive an invoice-backed installation from creation to completion so the
 * workflow generates its warranty and its inventory/activity events.
 */
async function completeInvoiceInstallation(customer, invoice, lines) {
    const installation = await createInstallation({
        customerId: customer.id,
        invoiceId: invoice.id,
        notes: "T38 dashboard workflow",
        items: lines.map((line) => ({
            invoiceItemId: invoice.items.find(
                (item) => item.productId === line.productId,
            ).id,
            quantity: line.quantity,
        })),
    });

    await moveToInProgress(installation.id);

    await postAction(installation.id, "release", {
        items: installation.items.map((item) => ({
            itemId: item.id,
            quantity: item.quantity,
        })),
    }).expect(200);

    await postAction(installation.id, "consume", {
        items: installation.items.map((item) => ({
            itemId: item.id,
            quantity: item.quantity,
        })),
    }).expect(200);

    const completed = await postAction(installation.id, "complete", {});

    expect(completed.status).toBe(200);

    return completed.body;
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

describe("T38 dashboard and alerts end-to-end acceptance workflow", () => {
    it("drives low stock and warranty alerts from real operations and agrees with every source module", async () => {
        const customer = await createCustomer();

        // Panel: reserved and then consumed below its threshold, so it becomes
        // a low-stock alert through the real invoice/installation workflow.
        const panel = await createProduct({
            name: "T38 Panel",
            sku: "PANEL-T38",
            onHand: 6,
            lowStockThreshold: 2,
            unitCost: "100.00",
            unitPrice: "250.00",
            defaultWarrantyMonths: 12,
        });

        // Inverter: stock also falls, but a zero threshold disables its alert.
        const inverter = await createProduct({
            name: "T38 Inverter",
            sku: "INVERTER-T38",
            onHand: 4,
            lowStockThreshold: 0,
            unitCost: "50.00",
            unitPrice: "100.00",
            defaultWarrantyMonths: 24,
        });

        // Battery: already out of stock and not yet on order, so an approved
        // invoice for it is a genuine shortage.
        const battery = await createProduct({
            name: "T38 Battery",
            sku: "BATTERY-T38",
            onHand: 0,
            lowStockThreshold: 1,
            unitCost: "75.00",
            unitPrice: "200.00",
            defaultWarrantyMonths: 12,
        });

        // 1) Complete an invoice-backed panel installation. Reserving four of
        // six units makes availability 2 (at the threshold), and completion
        // deducts the four installed units from on-hand.
        const panelInvoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 4 },
        ]);
        const panelInstallation = await completeInvoiceInstallation(
            customer,
            panelInvoice,
            [{ productId: panel.id, quantity: 4 }],
        );

        expect(panelInstallation).toMatchObject({
            status: "COMPLETED",
            invoiceId: panelInvoice.id,
        });
        expect(panelInstallation.warranties).toHaveLength(1);

        const panelWarranty = panelInstallation.warranties[0];

        // 2) Complete an invoice-backed inverter installation to generate a
        // second warranty.
        const inverterInvoice = await createApprovedInvoice(customer.id, [
            { productId: inverter.id, quantity: 2 },
        ]);
        const inverterInstallation = await completeInvoiceInstallation(
            customer,
            inverterInvoice,
            [{ productId: inverter.id, quantity: 2 }],
        );

        expect(inverterInstallation.warranties).toHaveLength(1);

        const inverterWarranty = inverterInstallation.warranties[0];

        // 3) Force one warranty into the alert window and another past expiry
        // through the real owner-override endpoint.
        const expiringStart = daysFromNow(-15);
        const expiring = await agent
            .patch(`/api/warranties/${panelWarranty.id}`)
            .send({
                startDate: expiringStart.toISOString(),
                durationMonths: 1,
            })
            .expect(200);

        expect(expiring.body.status).toBe("EXPIRING_SOON");

        const expiredStart = daysFromNow(-60);
        const expired = await agent
            .patch(`/api/warranties/${inverterWarranty.id}`)
            .send({
                startDate: expiredStart.toISOString(),
                durationMonths: 1,
            })
            .expect(200);

        expect(expired.body.status).toBe("EXPIRED");

        // 4) Approve an invoice the battery cannot fill so the dashboard has a
        // real shortage.
        const batteryInvoice = await createApprovedInvoice(customer.id, [
            { productId: battery.id, quantity: 3 },
        ]);

        expect(batteryInvoice.hasShortage).toBe(true);

        // 5) Leave one standalone installation pending so active installments
        // are non-zero, and keep one draft plus one approved quotation open.
        const pendingInstallation = await createInstallation({
            customerId: customer.id,
            notes: "T38 standalone pending",
            items: [{ productId: inverter.id, quantity: 1 }],
        });

        expect(pendingInstallation.status).toBe("PENDING");

        await createQuotation(customer.id, [
            { productId: panel.id, quantity: 1 },
        ]);

        const approvedQuotation = await createQuotation(customer.id, [
            { productId: inverter.id, quantity: 1 },
        ]);
        await approveQuotation(approvedQuotation.id);

        const summaryResponse = await agent
            .get("/api/dashboard/summary")
            .query({ limit: 100 })
            .expect(200);

        const summary = summaryResponse.body;

        // The three products' on-hand counters after the workflow are 2, 2, 0.
        const expectedInventoryValue = "300.00";

        expect(summary.inventoryValue).toBe(expectedInventoryValue);
        expect(summary.lowStockCount).toBe(2);
        expect(summary.activeInstallations).toBe(1);
        expect(summary.pendingQuotations).toBe(2);
        expect(summary.invoiceShortages).toBe(1);
        expect(summary.expiringWarranties).toBe(2);

        // --- Source-module agreement -------------------------------------

        // Inventory value independently recomputed from the product API.
        const products = await agent
            .get("/api/products")
            .query({ limit: 100 })
            .expect(200);

        const recomputedCents = products.body.items.reduce(
            (cents, product) =>
                cents + Math.round(Number(product.unitCost) * 100) * product.onHand,
            0,
        );

        expect((recomputedCents / 100).toFixed(2)).toBe(summary.inventoryValue);

        for (const product of products.body.items) {
            expect(product.available).toBe(product.onHand - product.reserved);
        }

        const lowStockAlerts = await agent
            .get("/api/inventory/alerts")
            .expect(200);

        expect(lowStockAlerts.body.total).toBe(summary.lowStockCount);
        expect(
            lowStockAlerts.body.items.map((product) => product.id).sort(),
        ).toEqual([panel.id, battery.id].sort());
        expect(
            lowStockAlerts.body.items.every((product) => product.isLowStock),
        ).toBe(true);
        expect(
            lowStockAlerts.body.items.some(
                (product) => product.id === inverter.id,
            ),
        ).toBe(false);

        const activeByStatus = await Promise.all(
            ["PENDING", "SCHEDULED", "IN_PROGRESS"].map(async (status) => {
                const response = await agent
                    .get("/api/installations")
                    .query({ status })
                    .expect(200);
                return response.body.total;
            }),
        );
        expect(
            activeByStatus.reduce((total, count) => total + count, 0),
        ).toBe(summary.activeInstallations);

        const openQuotations = await Promise.all(
            ["DRAFT", "APPROVED"].map(async (status) => {
                const response = await agent
                    .get("/api/quotations")
                    .query({ status })
                    .expect(200);
                return response.body.total;
            }),
        );
        expect(
            openQuotations.reduce((total, count) => total + count, 0),
        ).toBe(summary.pendingQuotations);

        const shortageInvoices = await agent
            .get("/api/invoices")
            .query({ status: "APPROVED", shortage: true })
            .expect(200);
        expect(shortageInvoices.body.total).toBe(summary.invoiceShortages);
        expect(shortageInvoices.body.items.map((invoice) => invoice.id)).toEqual([
            batteryInvoice.id,
        ]);

        const warrantyAlerts = await agent
            .get("/api/alerts/warranties")
            .expect(200);
        expect(warrantyAlerts.body.total).toBe(summary.expiringWarranties);
        expect(
            warrantyAlerts.body.items
                .map((warranty) => warranty.status)
                .sort(),
        ).toEqual(["EXPIRED", "EXPIRING_SOON"]);

        const expiringFilter = await agent
            .get("/api/warranties")
            .query({ status: "EXPIRING_SOON" })
            .expect(200);
        const expiredFilter = await agent
            .get("/api/warranties")
            .query({ status: "EXPIRED" })
            .expect(200);
        expect(expiringFilter.body.total + expiredFilter.body.total).toBe(
            summary.expiringWarranties,
        );

        // The topbar indicator requests a single alert row but reads the total.
        const indicator = await agent
            .get("/api/alerts/warranties")
            .query({ limit: 1 })
            .expect(200);
        expect(indicator.body.total).toBe(summary.expiringWarranties);
        expect(indicator.body.items).toHaveLength(1);

        // --- Recent activity feed ----------------------------------------

        const activity = summary.recentActivity;

        expect(activity.length).toBeGreaterThan(0);
        expect(activity.some((row) => row.type === "PAYMENT_RECORDED")).toBe(
            false,
        );

        for (let index = 1; index < activity.length; index += 1) {
            const previous = activity[index - 1];
            const current = activity[index];
            const previousTime = new Date(previous.createdAt).getTime();
            const currentTime = new Date(current.createdAt).getTime();

            expect(previousTime >= currentTime).toBe(true);

            if (previousTime === currentTime) {
                expect(previous.id).toBeGreaterThan(current.id);
            }
        }

        const activityTypes = new Set(activity.map((row) => row.type));

        for (const type of [
            "QUOTATION_CREATED",
            "QUOTATION_APPROVED",
            "INVOICE_ISSUED",
            "INSTALLATION_CREATED",
            "INSTALLATION_STATUS_CHANGED",
            "INSTALLATION_COMPLETED",
            "INVENTORY_RESERVATION",
            "INVENTORY_RELEASE",
            "INVENTORY_DEDUCTION",
        ]) {
            expect(activityTypes.has(type)).toBe(true);
        }

        // The dashboard feed uses the documented limit; the full activity feed
        // still contains only documented, non-payment types.
        const allActivity = await agent
            .get("/api/dashboard/summary")
            .query({ limit: 100 })
            .expect(200);
        expect(
            allActivity.body.recentActivity.every((row) =>
                EXPECTED_ACTIVITY_TYPES.includes(row.type),
            ),
        ).toBe(true);
    });

    it("requires a session for the dashboard summary", async () => {
        const response = await request(app)
            .get("/api/dashboard/summary")
            .expect(401);

        expect(response.body.error.code).toBe("UNAUTHORIZED");
    });
});
