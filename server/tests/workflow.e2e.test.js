import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T39 verifies the complete MVP workflow across every business module through
// the real Express app and PostgreSQL: product creation and stock receipt,
// customer creation, quotation approval/conversion, invoice approval and FIFO
// reservation, installation release/partial consume/return/damage/completion,
// warranty generation and owner overrides, low-stock and warranty alerts, and
// the dashboard activity feed. Only the admin fixture is created directly
// through Prisma; every business mutation goes through the public API, so the
// workflow proves the MVP is usable without manual database edits.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_workflow_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "workflow-e2e-user",
    password: "workflow-e2e-password",
};

const DAY_MS = 24 * 60 * 60 * 1000;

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

async function createCustomer(overrides = {}) {
    const response = await agent.post("/api/customers").send({
        name: "T39 Workflow Customer",
        email: "workflow@example.com",
        phone: "+63 917 555 0199",
        address: "99 Cross Module Avenue, Manila",
        ...overrides,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function createProduct(overrides = {}) {
    const response = await agent.post("/api/products").send({
        name: "T39 Product",
        sku: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        onHand: 0,
        lowStockThreshold: 0,
        unitCost: "100.00",
        unitPrice: "200.00",
        defaultWarrantyMonths: 12,
        ...overrides,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function productState(productId) {
    const response = await agent.get(`/api/products/${productId}`).expect(200);

    expect(response.body.available).toBe(
        response.body.onHand - response.body.reserved,
    );

    return response.body;
}

async function expectProduct(productId, expected) {
    const product = await productState(productId);

    expect(product).toMatchObject(expected);
    expect(product.available).toBe(product.onHand - product.reserved);

    return product;
}

async function receiveStock(productId, quantity, reference) {
    const response = await agent.post("/api/inventory/stock-in").send({
        productId,
        quantity,
        reference,
        notes: "T39 cross-module workflow receipt",
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function createQuotation(customerId, items) {
    const response = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
        notes: "T39 cross-module workflow",
        items,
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

    return response.body;
}

async function createInstallation(payload) {
    const response = await agent.post("/api/installations").send(payload);

    expect(response.status).toBe(201);

    return response.body;
}

async function moveToInProgress(id) {
    expect(
        (
            await agent.patch(`/api/installations/${id}`).send({
                status: "SCHEDULED",
            })
        ).status,
    ).toBe(200);

    expect(
        (
            await agent.patch(`/api/installations/${id}`).send({
                status: "IN_PROGRESS",
            })
        ).status,
    ).toBe(200);
}

function postAction(id, action, payload) {
    return agent.post(`/api/installations/${id}/${action}`).send(payload);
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

describe("T39 cross-module business workflow end-to-end acceptance", () => {
    it("runs the full MVP workflow with consistent stock, invoices, warranties, and alerts", async () => {
        // --- Products and customer ---------------------------------------

        const panel = await createProduct({
            name: "T39 Panel",
            sku: "PANEL-T39",
            onHand: 2,
            lowStockThreshold: 3,
            unitCost: "100.00",
            unitPrice: "250.00",
            defaultWarrantyMonths: 12,
        });
        const inverter = await createProduct({
            name: "T39 Inverter",
            sku: "INVERTER-T39",
            onHand: 2,
            lowStockThreshold: 0,
            unitCost: "50.00",
            unitPrice: "120.00",
            defaultWarrantyMonths: 24,
        });

        const customer = await createCustomer();

        // The panel starts at/below its threshold, so it is already an alert;
        // the inverter disables alerts with a zero threshold.
        await expectProduct(panel.id, {
            onHand: 2,
            reserved: 0,
            available: 2,
            isLowStock: true,
        });

        const initialAlerts = await agent
            .get("/api/inventory/alerts")
            .expect(200);
        expect(initialAlerts.body.total).toBe(1);
        expect(initialAlerts.body.items.map((item) => item.id)).toEqual([
            panel.id,
        ]);

        // --- Receive stock ------------------------------------------------

        const receipt = await receiveStock(panel.id, 6, "PO-T39-0001");

        expect(receipt.movement).toMatchObject({
            type: "STOCK_IN",
            quantity: 6,
            productId: panel.id,
        });
        expect(receipt.allocation.allocated).toEqual([]);
        await expectProduct(panel.id, {
            onHand: 8,
            reserved: 0,
            available: 8,
            isLowStock: false,
        });

        const afterReceiptAlerts = await agent
            .get("/api/inventory/alerts")
            .expect(200);
        expect(afterReceiptAlerts.body.total).toBe(0);

        // --- Quotation -> invoice ----------------------------------------

        const quotation = await createQuotation(customer.id, [
            { productId: panel.id, quantity: 6 },
            { productId: inverter.id, quantity: 2 },
        ]);

        expect(quotation.number).toMatch(/^QT-\d{4}-\d{4}$/);
        expect(quotation.status).toBe("DRAFT");
        expect(quotation.items).toHaveLength(2);
        expect(quotation.total).toBe("1740.00"); // 6×250 + 2×120

        const approvedQuotation = await approveQuotation(quotation.id);

        expect(approvedQuotation).toMatchObject({
            status: "APPROVED",
            customerApprovedAt: "2026-12-01T09:30:00.000Z",
            approvedAt: expect.any(String),
        });

        const invoice = await convertQuotation(quotation.id);

        expect(invoice.number).toMatch(/^INV-\d{4}-\d{4}$/);
        expect(invoice).toMatchObject({
            status: "PENDING",
            customerId: customer.id,
            quotationId: quotation.id,
            total: "1740.00",
        });
        expect(invoice.items).toHaveLength(2);

        const approvedInvoice = await approveInvoice(invoice.id);
        const approvedInvoiceBody = approvedInvoice.invoice;

        expect(approvedInvoiceBody).toMatchObject({
            status: "APPROVED",
            approvedAt: expect.any(String),
            hasShortage: false,
        });
        expect(approvedInvoice.allocation.allocated).toHaveLength(2);
        expect(approvedInvoice.allocation.remainingShortages).toEqual([]);

        // Approval reserved both invoice lines FIFO by product.
        await expectProduct(panel.id, {
            onHand: 8,
            reserved: 6,
            available: 2,
            isLowStock: true,
        });
        await expectProduct(inverter.id, {
            onHand: 2,
            reserved: 2,
            available: 0,
            isLowStock: false,
        });

        // --- Installation workflow ---------------------------------------

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            scheduledFor: "2026-12-12T08:00:00.000Z",
            notes: "T39 cross-module installation",
            items: [
                {
                    invoiceItemId: invoice.items.find(
                        (item) => item.productId === panel.id,
                    ).id,
                    quantity: 6,
                },
                {
                    invoiceItemId: invoice.items.find(
                        (item) => item.productId === inverter.id,
                    ).id,
                    quantity: 2,
                },
            ],
        });

        expect(installation).toMatchObject({
            number: "INS-0001",
            status: "PENDING",
            invoiceId: invoice.id,
        });
        expect(installation.items).toHaveLength(2);

        const panelItem = installation.items.find(
            (item) => item.productId === panel.id,
        );
        const inverterItem = installation.items.find(
            (item) => item.productId === inverter.id,
        );

        await moveToInProgress(installation.id);

        // Release is audit-only for invoice-backed lines.
        const released = await postAction(installation.id, "release", {
            items: [
                { itemId: panelItem.id, quantity: 6 },
                { itemId: inverterItem.id, quantity: 2 },
            ],
        });

        expect(released.status).toBe(200);
        expect(released.body.items).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: panelItem.id,
                    releasedQty: 6,
                    outstandingReleased: 6,
                }),
                expect.objectContaining({
                    id: inverterItem.id,
                    releasedQty: 2,
                    outstandingReleased: 2,
                }),
            ]),
        );

        await expectProduct(panel.id, { onHand: 8, reserved: 6, available: 2 });
        await expectProduct(inverter.id, { onHand: 2, reserved: 2, available: 0 });

        // Completion is blocked while released stock is unresolved.
        const blockedCompletion = await postAction(
            installation.id,
            "complete",
            {},
        );
        expect(blockedCompletion.status).toBe(409);
        expect(blockedCompletion.body.error.code).toBe("INVALID_STATE");
        expect(await prisma.warranty.count()).toBe(0);

        // Consume records actual installed quantities only: four panels and
        // both inverters, leaving two panel units outstanding.
        const consumed = await postAction(installation.id, "consume", {
            items: [
                { itemId: panelItem.id, quantity: 4 },
                { itemId: inverterItem.id, quantity: 2 },
            ],
        });

        expect(consumed.status).toBe(200);
        expect(
            consumed.body.items.find((item) => item.id === panelItem.id),
        ).toMatchObject({
            releasedQty: 6,
            consumedQty: 4,
            returnedQty: 0,
            damagedQty: 0,
            outstandingReleased: 2,
        });
        await expectProduct(panel.id, { onHand: 8, reserved: 6, available: 2 });

        // Return one undamaged panel. The invoice demand formula immediately
        // re-reserves the freed unit for the same still-approved invoice.
        const returned = await postAction(installation.id, "return", {
            items: [{ itemId: panelItem.id, quantity: 1 }],
        });

        expect(returned.status).toBe(200);
        expect(
            returned.body.items.find((item) => item.id === panelItem.id),
        ).toMatchObject({
            releasedQty: 6,
            consumedQty: 4,
            returnedQty: 1,
            outstandingReleased: 1,
        });
        await expectProduct(panel.id, { onHand: 8, reserved: 6, available: 2 });

        // Damage the last outstanding panel unit with a required reason.
        const damaged = await postAction(installation.id, "damage", {
            items: [
                {
                    itemId: panelItem.id,
                    quantity: 1,
                    reason: "  T39 transit crack  ",
                },
            ],
        });

        expect(damaged.status).toBe(200);
        expect(
            damaged.body.items.find((item) => item.id === panelItem.id),
        ).toMatchObject({
            releasedQty: 6,
            consumedQty: 4,
            returnedQty: 1,
            damagedQty: 1,
            outstandingReleased: 0,
        });
        await expectProduct(panel.id, { onHand: 7, reserved: 6, available: 1 });

        // Completion deducts only the actual installed quantities, sets
        // completedAt, and creates one warranty per consumed line.
        const completed = await postAction(installation.id, "complete", {});

        expect(completed.status).toBe(200);
        expect(completed.body).toMatchObject({
            status: "COMPLETED",
            completedAt: expect.any(String),
        });
        expect(completed.body.items).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: panelItem.id,
                    releasedQty: 6,
                    consumedQty: 4,
                    returnedQty: 1,
                    damagedQty: 1,
                    outstandingReleased: 0,
                }),
                expect.objectContaining({
                    id: inverterItem.id,
                    releasedQty: 2,
                    consumedQty: 2,
                    outstandingReleased: 0,
                }),
            ]),
        );

        await expectProduct(panel.id, {
            onHand: 3,
            reserved: 2,
            available: 1,
            isLowStock: true,
        });
        await expectProduct(inverter.id, {
            onHand: 0,
            reserved: 0,
            available: 0,
            isLowStock: false,
        });

        expect(completed.body.warranties).toHaveLength(2);

        const panelWarranty = completed.body.warranties.find(
            (warranty) => warranty.productId === panel.id,
        );
        const inverterWarranty = completed.body.warranties.find(
            (warranty) => warranty.productId === inverter.id,
        );

        expect(panelWarranty).toMatchObject({
            installationId: installation.id,
            installationItemId: panelItem.id,
            quantity: 4,
            durationMonths: 12,
            startDate: completed.body.completedAt,
            status: "ACTIVE",
        });
        expect(inverterWarranty).toMatchObject({
            installationId: installation.id,
            installationItemId: inverterItem.id,
            quantity: 2,
            durationMonths: 24,
            startDate: completed.body.completedAt,
            status: "ACTIVE",
        });

        // --- Invoice history is preserved ---------------------------------

        const invoiceAfter = await agent.get(`/api/invoices/${invoice.id}`);

        expect(invoiceAfter.status).toBe(200);
        expect(invoiceAfter.body).toMatchObject({
            id: invoice.id,
            number: invoice.number,
            status: "APPROVED",
            hasShortage: false,
            canVoid: true,
            voidBlockers: [],
        });

        const panelInvoiceItem = invoiceAfter.body.items.find(
            (item) => item.productId === panel.id,
        );
        const inverterInvoiceItem = invoiceAfter.body.items.find(
            (item) => item.productId === inverter.id,
        );

        expect(panelInvoiceItem).toMatchObject({
            quantity: 6,
            reservedQty: 2,
            consumedQty: 4,
            returnedQty: 1,
            damagedQty: 1,
            remainingDemand: 0,
        });
        expect(inverterInvoiceItem).toMatchObject({
            quantity: 2,
            reservedQty: 0,
            consumedQty: 2,
            remainingDemand: 0,
        });

        // Invoices remain immutable and downloadable after the workflow.
        expect(
            (await agent.patch(`/api/invoices/${invoice.id}`).send({})).status,
        ).toBe(404);
        expect((await agent.delete(`/api/invoices/${invoice.id}`)).status).toBe(
            404,
        );

        const invoicePdf = await agent.get(`/api/invoices/${invoice.id}/pdf`);

        expect(invoicePdf.status).toBe(200);
        expect(invoicePdf.headers["content-type"]).toContain("application/pdf");

        // --- Movement ledger ---------------------------------------------

        const panelState = await productState(panel.id);
        const panelMovements = await agent
            .get("/api/inventory/movements")
            .query({ productId: panel.id, limit: 100 })
            .expect(200);

        expect(
            panelMovements.body.items.map((movement) => ({
                type: movement.type,
                quantity: movement.quantity,
            })),
        ).toEqual([
            { type: "CONSUME", quantity: 4 },
            { type: "RESERVE", quantity: 1 },
            { type: "DAMAGE", quantity: 1 },
            { type: "RESERVE", quantity: 1 },
            { type: "RETURN", quantity: 1 },
            { type: "RELEASE", quantity: 6 },
            { type: "RESERVE", quantity: 6 },
            { type: "STOCK_IN", quantity: 6 },
        ]);

        // Replaying the invoice-backed ledger must reproduce both physical
        // counters. RELEASE is audit-only and RETURN only releases reserved
        // stock, so neither changes on-hand for an invoice-backed line.
        const ledgerOnHand = panelMovements.body.items.reduce(
            (total, movement) => {
                if (movement.type === "STOCK_IN" || movement.type === "ADJUSTMENT") {
                    return total + movement.quantity;
                }
                if (movement.type === "CONSUME" || movement.type === "DAMAGE") {
                    return total - movement.quantity;
                }
                return total;
            },
            2, // product created with two units on hand
        );
        const ledgerReserved = panelMovements.body.items.reduce(
            (total, movement) => {
                if (movement.type === "RESERVE") return total + movement.quantity;
                if (
                    movement.type === "RETURN" ||
                    movement.type === "DAMAGE" ||
                    movement.type === "CONSUME"
                ) {
                    return total - movement.quantity;
                }
                return total;
            },
            0,
        );

        expect(ledgerOnHand).toBe(panelState.onHand);
        expect(ledgerReserved).toBe(panelState.reserved);

        const inverterMovements = await agent
            .get("/api/inventory/movements")
            .query({ productId: inverter.id, limit: 100 })
            .expect(200);

        expect(
            inverterMovements.body.items.map((movement) => ({
                type: movement.type,
                quantity: movement.quantity,
            })),
        ).toEqual([
            { type: "CONSUME", quantity: 2 },
            { type: "RELEASE", quantity: 2 },
            { type: "RESERVE", quantity: 2 },
        ]);

        // --- Low-stock alerts --------------------------------------------

        const lowStockAlerts = await agent
            .get("/api/inventory/alerts")
            .expect(200);

        expect(lowStockAlerts.body.total).toBe(1);
        expect(lowStockAlerts.body.items.map((item) => item.id)).toEqual([
            panel.id,
        ]);
        expect(lowStockAlerts.body.items[0]).toMatchObject({
            onHand: 3,
            reserved: 2,
            available: 1,
            lowStockThreshold: 3,
            isLowStock: true,
        });

        // --- Warranty overrides and alerts --------------------------------

        const noAlertsYet = await agent.get("/api/alerts/warranties").expect(200);

        expect(noAlertsYet.body.total).toBe(0);

        const expiringOverride = await agent
            .patch(`/api/warranties/${panelWarranty.id}`)
            .send({
                startDate: daysFromNow(-15).toISOString(),
                durationMonths: 1,
            });

        expect(expiringOverride.status).toBe(200);
        expect(expiringOverride.body.status).toBe("EXPIRING_SOON");

        const expiredOverride = await agent
            .patch(`/api/warranties/${inverterWarranty.id}`)
            .send({
                startDate: daysFromNow(-60).toISOString(),
                durationMonths: 1,
            });

        expect(expiredOverride.status).toBe(200);
        expect(expiredOverride.body.status).toBe("EXPIRED");

        const warrantyAlerts = await agent
            .get("/api/alerts/warranties")
            .expect(200);

        expect(warrantyAlerts.body.total).toBe(2);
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

        expect(expiringFilter.body.total).toBe(1);
        expect(expiredFilter.body.total).toBe(1);

        // --- Dashboard summary and activity feed -------------------------

        const summary = await agent
            .get("/api/dashboard/summary")
            .query({ limit: 100 })
            .expect(200);

        // Panel: 3 on hand × 100.00; inverter: 0 on hand × 50.00.
        expect(summary.body.inventoryValue).toBe("300.00");
        expect(summary.body.lowStockCount).toBe(1);
        expect(summary.body.activeInstallations).toBe(0);
        expect(summary.body.pendingQuotations).toBe(0);
        expect(summary.body.invoiceShortages).toBe(0);
        expect(summary.body.expiringWarranties).toBe(2);

        const activityTypes = new Set(
            summary.body.recentActivity.map((row) => row.type),
        );

        for (const type of [
            "QUOTATION_CREATED",
            "QUOTATION_APPROVED",
            "INVOICE_ISSUED",
            "INSTALLATION_CREATED",
            "INSTALLATION_STATUS_CHANGED",
            "INSTALLATION_COMPLETED",
            "INVENTORY_RECEIPT",
            "INVENTORY_RESERVATION",
            "INVENTORY_RELEASE",
            "INVENTORY_RETURN",
            "INVENTORY_DAMAGE",
            "INVENTORY_DEDUCTION",
        ]) {
            expect(activityTypes.has(type)).toBe(true);
        }

        expect(activityTypes.has("PAYMENT_RECORDED")).toBe(false);

        // The work generated more than one page of activity; the full feed is
        // newest-first and deterministic.
        for (let index = 1; index < summary.body.recentActivity.length; index += 1) {
            const previous = summary.body.recentActivity[index - 1];
            const current = summary.body.recentActivity[index];

            expect(new Date(previous.createdAt).getTime()).toBeGreaterThanOrEqual(
                new Date(current.createdAt).getTime(),
            );

            if (previous.createdAt === current.createdAt) {
                expect(previous.id).toBeGreaterThan(current.id);
            }
        }

        // Every business row was produced through the API; this is a final
        // integrity snapshot rather than a setup shortcut.
        expect(await prisma.product.count()).toBe(2);
        expect(await prisma.customer.count()).toBe(1);
        expect(await prisma.quotation.count()).toBe(1);
        expect(await prisma.invoice.count()).toBe(1);
        expect(await prisma.installation.count()).toBe(1);
        expect(await prisma.warranty.count()).toBe(2);
        expect(await prisma.inventoryMovement.count()).toBe(11);
    });

    it("requires a session for every workflow module", async () => {
        const anonymous = request(app);

        for (const path of [
            "/api/products",
            "/api/customers",
            "/api/quotations",
            "/api/invoices",
            "/api/installations",
            "/api/warranties",
            "/api/alerts/warranties",
            "/api/dashboard/summary",
        ]) {
            const response = await anonymous.get(path).expect(401);

            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});
