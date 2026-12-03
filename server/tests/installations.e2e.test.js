import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T28–T32 exercise the installation slice end to end: creation, status
// workflow, invoice-backed and standalone stock actions, completion with
// warranty generation, and cancellation. A throwaway PostgreSQL database keeps
// the development database untouched.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_installations_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "installations-e2e-user",
    password: "installations-e2e-password",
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

function futureDate(days = 365) {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function productPayload(overrides = {}) {
    return {
        name: "Solar Panel",
        sku: `PANEL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        onHand: 5,
        lowStockThreshold: 1,
        unitCost: "120.50",
        unitPrice: "180.00",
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

async function createApprovedInvoice(customerId, items) {
    const quotation = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
        notes: "Supply and install",
        items,
    });

    expect(quotation.status).toBe(201);

    const approvedQuotation = await agent
        .post(`/api/quotations/${quotation.body.id}/approve`)
        .send({ customerApprovedAt: "2026-12-01T09:30:00.000Z" });

    expect(approvedQuotation.status).toBe(200);

    const converted = await agent.post(
        `/api/quotations/${quotation.body.id}/convert`,
    );

    expect(converted.status).toBe(201);

    const approvedInvoice = await agent.post(
        `/api/invoices/${converted.body.id}/approve`,
    );

    expect(approvedInvoice.status).toBe(200);

    return approvedInvoice.body.invoice;
}

async function createInstallation(payload) {
    const response = await agent.post("/api/installations").send(payload);

    expect(response.status).toBe(201);

    return response.body;
}

function patchInstallation(id, payload) {
    return agent.patch(`/api/installations/${id}`).send(payload);
}

function postAction(id, action, payload) {
    return agent.post(`/api/installations/${id}/${action}`).send(payload);
}

async function getInstallation(id) {
    const response = await agent.get(`/api/installations/${id}`);

    expect(response.status).toBe(200);

    return response.body;
}

async function moveToInProgress(id) {
    expect((await patchInstallation(id, { status: "SCHEDULED" })).status).toBe(
        200,
    );
    expect(
        (await patchInstallation(id, { status: "IN_PROGRESS" })).status,
    ).toBe(200);
}

async function storedProduct(id) {
    return prisma.product.findUnique({ where: { id } });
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

describe("installation creation and status workflow", () => {
    it("creates invoice-backed and standalone installations with INS numbering", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 5 });
        const inverter = await createProduct({
            name: "Inverter",
            sku: "INV-E2E-1",
            onHand: 3,
        });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 2 },
        ]);

        const invoiceInstallation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            scheduledFor: "2026-12-10T09:00:00.000Z",
            notes: "  Roof access via rear  ",
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 2 },
            ],
        });

        expect(invoiceInstallation).toMatchObject({
            number: "INS-0001",
            status: "PENDING",
            customerId: customer.id,
            invoiceId: invoice.id,
            notes: "Roof access via rear",
            scheduledFor: "2026-12-10T09:00:00.000Z",
            quantity: 2,
            releasedQty: 0,
            outstandingReleased: 0,
        });
        expect(invoiceInstallation.items[0]).toMatchObject({
            productId: panel.id,
            invoiceItemId: invoice.items[0].id,
            isStandalone: false,
            quantity: 2,
            releasable: 2,
        });

        const standalone = await createInstallation({
            customerId: customer.id,
            items: [{ productId: inverter.id, quantity: 2 }],
        });

        expect(standalone).toMatchObject({
            number: "INS-0002",
            status: "PENDING",
            invoiceId: null,
            quantity: 2,
        });
        expect(standalone.items[0]).toMatchObject({
            productId: inverter.id,
            invoiceItemId: null,
            isStandalone: true,
            releasable: 2,
            product: { available: 3 },
        });

        const list = await agent.get("/api/installations");
        expect(list.status).toBe(200);
        expect(list.body.total).toBe(2);
        expect(list.body.items.map((item) => item.number)).toEqual(
            expect.arrayContaining(["INS-0001", "INS-0002"]),
        );

        const pending = await agent
            .get("/api/installations")
            .query({ status: "PENDING" });
        expect(pending.body.total).toBe(2);

        const forCustomer = await agent
            .get("/api/installations")
            .query({ customerId: customer.id });
        expect(forCustomer.body.total).toBe(2);

        const firstPage = await agent
            .get("/api/installations")
            .query({ page: 1, limit: 1 });
        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(2);
        expect(firstPage.body.items).toHaveLength(1);

        const detail = await getInstallation(standalone.id);
        expect(detail.items).toHaveLength(1);
        expect(detail.warranties).toEqual([]);

        // Creation activity is recorded once per installation.
        expect(
            await prisma.activity.count({
                where: { type: "INSTALLATION_CREATED" },
            }),
        ).toBe(2);

        // PATCH only owns the forward transitions. Terminal states must use the
        // dedicated endpoints so inventory cannot be bypassed.
        expect(
            (await patchInstallation(standalone.id, { status: "IN_PROGRESS" }))
                .status,
        ).toBe(409);
        expect(
            (await patchInstallation(standalone.id, { status: "COMPLETED" }))
                .status,
        ).toBe(409);
        expect(
            (await patchInstallation(standalone.id, { status: "CANCELLED" }))
                .status,
        ).toBe(409);

        const scheduled = await patchInstallation(standalone.id, {
            status: "SCHEDULED",
            notes: "  Call ahead  ",
        });
        expect(scheduled.status).toBe(200);
        expect(scheduled.body).toMatchObject({
            status: "SCHEDULED",
            notes: "Call ahead",
        });

        const inProgress = await patchInstallation(standalone.id, {
            status: "IN_PROGRESS",
        });
        expect(inProgress.status).toBe(200);
        expect(inProgress.body.status).toBe("IN_PROGRESS");

        expect(
            await prisma.activity.count({
                where: { type: "INSTALLATION_STATUS_CHANGED" },
            }),
        ).toBe(2);
    });

    it("validates invoices, line quantities, and duplicate invoice items", async () => {
        const customer = await createCustomer();
        const otherCustomer = await createCustomer({
            name: "Grace Solar",
            email: "grace@example.com",
        });
        const panel = await createProduct({ onHand: 10 });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 3 },
        ]);

        const mixed = await agent.post("/api/installations").send({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 1 },
                { productId: panel.id, quantity: 1 },
            ],
        });
        expect(mixed.status).toBe(400);

        const wrongCustomer = await agent.post("/api/installations").send({
            customerId: otherCustomer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 1 },
            ],
        });
        expect(wrongCustomer.status).toBe(409);

        const overQuantity = await agent.post("/api/installations").send({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 4 },
            ],
        });
        expect(overQuantity.status).toBe(409);

        const created = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 2 },
            ],
        });

        const reused = await agent.post("/api/installations").send({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 1 },
            ],
        });
        expect(reused.status).toBe(409);

        // Cancelling the first installation frees the invoice item for reuse.
        await postAction(created.id, "cancel", {
            reason: "Rescheduled",
        }).expect(200);

        const reusedAfterCancel = await agent.post("/api/installations").send({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 1 },
            ],
        });
        expect(reusedAfterCancel.status).toBe(201);
    });

    it("requires authentication for every installation route", async () => {
        await request(app).get("/api/installations").expect(401);
        await request(app).post("/api/installations").send({}).expect(401);
        await request(app).get("/api/installations/1").expect(401);
        await request(app)
            .patch("/api/installations/1")
            .send({ status: "SCHEDULED" })
            .expect(401);
        await request(app)
            .post("/api/installations/1/release")
            .send({ items: [{ itemId: 1, quantity: 1 }] })
            .expect(401);
        await request(app)
            .post("/api/installations/1/consume")
            .send({ items: [{ itemId: 1, quantity: 1 }] })
            .expect(401);
        await request(app)
            .post("/api/installations/1/return")
            .send({ items: [{ itemId: 1, quantity: 1 }] })
            .expect(401);
        await request(app)
            .post("/api/installations/1/damage")
            .send({ items: [{ itemId: 1, quantity: 1, reason: "Broken" }] })
            .expect(401);
        await request(app)
            .post("/api/installations/1/complete")
            .send({})
            .expect(401);
        await request(app)
            .post("/api/installations/1/cancel")
            .send({ reason: "Unauthorized" })
            .expect(401);
    });
});

describe("invoice-backed installation stock lifecycle", () => {
    it("releases, consumes, damages, and completes with stock deduction and warranties", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 2 });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 2 },
        ]);

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 2,
        });

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 2 },
            ],
        });

        await moveToInProgress(installation.id);

        const released = await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 2 }],
        });
        expect(released.status).toBe(200);
        expect(released.body.items[0]).toMatchObject({
            releasedQty: 2,
            outstandingReleased: 2,
            releasable: 0,
        });

        // Invoice-backed release is audit-only.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 2,
        });

        const overRelease = await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        });
        expect(overRelease.status).toBe(409);

        const consumed = await postAction(installation.id, "consume", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        });
        expect(consumed.status).toBe(200);
        expect(consumed.body.items[0]).toMatchObject({
            releasedQty: 2,
            consumedQty: 1,
            outstandingReleased: 1,
        });

        // Consume records actuals only; no physical deduction yet.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 2,
        });

        expect(
            (await postAction(installation.id, "complete", {})).status,
        ).toBe(409);

        const damaged = await postAction(installation.id, "damage", {
            items: [
                {
                    itemId: installation.items[0].id,
                    quantity: 1,
                    reason: "  Cracked during mounting  ",
                },
            ],
        });
        expect(damaged.status).toBe(200);
        expect(damaged.body.items[0]).toMatchObject({
            damagedQty: 1,
            outstandingReleased: 0,
        });

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 1,
            reserved: 1,
        });

        const invoiceAfterDamage = await agent.get(`/api/invoices/${invoice.id}`);
        expect(invoiceAfterDamage.body.items[0]).toMatchObject({
            reservedQty: 1,
            consumedQty: 0,
            damagedQty: 1,
        });

        const completed = await postAction(installation.id, "complete", {});
        expect(completed.status).toBe(200);
        expect(completed.body).toMatchObject({
            status: "COMPLETED",
            completedAt: expect.any(String),
        });
        expect(completed.body.items[0]).toMatchObject({
            releasedQty: 2,
            consumedQty: 1,
            damagedQty: 1,
            outstandingReleased: 0,
        });

        // Completion applies the deduction for the consumed unit only.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 0,
            reserved: 0,
        });

        expect(completed.body.warranties).toHaveLength(1);
        expect(completed.body.warranties[0]).toMatchObject({
            installationId: installation.id,
            installationItemId: installation.items[0].id,
            productId: panel.id,
            quantity: 1,
            durationMonths: 12,
        });
        expect(
            new Date(completed.body.warranties[0].expiresAt).getTime(),
        ).toBeGreaterThan(
            new Date(completed.body.warranties[0].startDate).getTime(),
        );

        const invoiceAfterCompletion = await agent.get(
            `/api/invoices/${invoice.id}`,
        );
        expect(invoiceAfterCompletion.body.items[0]).toMatchObject({
            reservedQty: 0,
            consumedQty: 1,
            damagedQty: 1,
        });

        // Terminal installations reject further inventory actions and cannot
        // be completed twice or re-completed into duplicate warranties.
        expect(
            (
                await postAction(installation.id, "release", {
                    items: [{ itemId: installation.items[0].id, quantity: 1 }],
                })
            ).status,
        ).toBe(409);
        expect(
            (await postAction(installation.id, "complete", {})).status,
        ).toBe(409);
        expect(await prisma.warranty.count()).toBe(1);

        const consumeMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "CONSUME",
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
        });
        expect(consumeMovement).toMatchObject({
            productId: panel.id,
            quantity: 1,
        });

        const damageMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "DAMAGE",
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
        });
        expect(damageMovement).toMatchObject({
            productId: panel.id,
            quantity: 1,
            reason: "Cracked during mounting",
        });

        expect(
            await prisma.activity.count({
                where: { type: "INSTALLATION_COMPLETED" },
            }),
        ).toBe(1);
        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_DAMAGE" },
            }),
        ).toBe(1);
    });

    it("returns invoice-backed reservations and deducts consumption on cancellation", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 3 });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 2 },
        ]);

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 2 },
            ],
        });

        await moveToInProgress(installation.id);
        await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 2 }],
        }).expect(200);
        await postAction(installation.id, "consume", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        }).expect(200);

        const cancelled = await postAction(installation.id, "cancel", {
            reason: "  Customer postponed  ",
        });
        expect(cancelled.status).toBe(200);
        expect(cancelled.body.status).toBe("CANCELLED");
        expect(cancelled.body.items[0]).toMatchObject({
            releasedQty: 2,
            consumedQty: 1,
            returnedQty: 1,
            outstandingReleased: 0,
        });

        // The consumed unit is deducted, the outstanding unit is returned to
        // the reservation pool, and the installation is terminal.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 1,
        });

        const invoiceAfterCancel = await agent.get(`/api/invoices/${invoice.id}`);
        expect(invoiceAfterCancel.body.items[0]).toMatchObject({
            reservedQty: 1,
            consumedQty: 1,
            returnedQty: 1,
        });

        expect(
            (await postAction(installation.id, "cancel", {})).status,
        ).toBe(409);
        expect(
            (await postAction(installation.id, "complete", {})).status,
        ).toBe(409);
        expect(
            (await patchInstallation(installation.id, { notes: "late" }))
                .status,
        ).toBe(409);

        const returnMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "RETURN",
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
        });
        expect(returnMovement).toMatchObject({ quantity: 1 });

        const cancelActivity = await prisma.activity.findFirst({
            where: {
                type: "INSTALLATION_CANCELLED",
                entityId: installation.id,
            },
        });
        expect(cancelActivity?.metadata).toMatchObject({
            reason: "Customer postponed",
        });
    });
});

describe("standalone installation stock lifecycle", () => {
    it("deducts at release, restores on return, and never double-deducts on completion", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            onHand: 10,
            defaultWarrantyMonths: 24,
        });

        const installation = await createInstallation({
            customerId: customer.id,
            items: [{ productId: panel.id, quantity: 4 }],
        });

        await moveToInProgress(installation.id);

        const released = await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 4 }],
        });
        expect(released.status).toBe(200);

        // Standalone release physically removes stock and never reserves it.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 6,
            reserved: 0,
        });

        expect(
            (
                await postAction(installation.id, "release", {
                    items: [{ itemId: installation.items[0].id, quantity: 1 }],
                })
            ).status,
        ).toBe(409);

        const consumed = await postAction(installation.id, "consume", {
            items: [{ itemId: installation.items[0].id, quantity: 3 }],
        });
        expect(consumed.status).toBe(200);
        expect(consumed.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 3,
            outstandingReleased: 1,
        });
        expect(await storedProduct(panel.id)).toMatchObject({ onHand: 6 });

        const damaged = await postAction(installation.id, "damage", {
            items: [
                {
                    itemId: installation.items[0].id,
                    quantity: 1,
                    reason: "Broken in transit",
                },
            ],
        });
        expect(damaged.status).toBe(200);
        expect(damaged.body.items[0]).toMatchObject({
            damagedQty: 1,
            outstandingReleased: 0,
        });

        // The released unit already left on-hand stock; damage must not
        // deduct it a second time.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 6,
            reserved: 0,
        });

        const completed = await postAction(installation.id, "complete", {});
        expect(completed.status).toBe(200);
        expect(completed.body.status).toBe("COMPLETED");

        // Completion finalizes the consumed quantity without another
        // deduction because release already removed it.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 6,
            reserved: 0,
        });

        expect(completed.body.warranties).toHaveLength(1);
        expect(completed.body.warranties[0]).toMatchObject({
            productId: panel.id,
            quantity: 3,
            durationMonths: 24,
        });

        const releaseMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "RELEASE",
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
        });
        expect(releaseMovement).toMatchObject({
            productId: panel.id,
            quantity: 4,
        });

        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "CONSUME",
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                },
            }),
        ).toBe(0);
    });

    it("returns unreconciled standalone units on cancellation", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 10 });

        const installation = await createInstallation({
            customerId: customer.id,
            items: [{ productId: panel.id, quantity: 5 }],
        });

        await moveToInProgress(installation.id);
        await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 5 }],
        }).expect(200);
        expect(await storedProduct(panel.id)).toMatchObject({ onHand: 5 });

        await postAction(installation.id, "consume", {
            items: [{ itemId: installation.items[0].id, quantity: 2 }],
        }).expect(200);

        const cancelled = await postAction(installation.id, "cancel", {
            reason: "Weather delay",
        });
        expect(cancelled.status).toBe(200);
        expect(cancelled.body.status).toBe("CANCELLED");
        expect(cancelled.body.items[0]).toMatchObject({
            releasedQty: 5,
            consumedQty: 2,
            returnedQty: 3,
            outstandingReleased: 0,
        });

        // Consumed units stay installed; the three unreconciled units return
        // to on-hand stock.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 8,
            reserved: 0,
        });

        const returnMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "RETURN",
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
        });
        expect(returnMovement).toMatchObject({
            productId: panel.id,
            quantity: 3,
        });

        expect(await prisma.warranty.count()).toBe(0);
    });
});

// T29: release, consume, return, and damage. These cases focus on the
// acceptance criteria that are not already exercised by the lifecycle tests
// above: the return endpoint for both line types, re-running allocation,
// over-quantity rejection with transaction rollback, and damage validation.
describe("installation stock action guards and ledger evidence", () => {
    it("returns invoice-backed units, releases the reservation, and re-runs allocation", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 3 });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 3 },
        ]);

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 3 },
            ],
        });

        await moveToInProgress(installation.id);

        await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 3 }],
        }).expect(200);

        await postAction(installation.id, "consume", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        }).expect(200);

        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RELEASE", entityId: installation.id },
            }),
        ).toBe(1);
        expect(
            await prisma.activity.count({
                where: {
                    type: "INVENTORY_DEDUCTION",
                    entityId: installation.id,
                },
            }),
        ).toBe(1);

        const reservesBefore = await prisma.inventoryMovement.count({
            where: {
                type: "RESERVE",
                referenceType: "INVOICE",
                referenceId: invoice.id,
            },
        });

        const returned = await postAction(installation.id, "return", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        });

        expect(returned.status).toBe(200);
        expect(returned.body.items[0]).toMatchObject({
            releasedQty: 3,
            consumedQty: 1,
            returnedQty: 1,
            outstandingReleased: 1,
        });

        // The returned unit is released from the reservation and then the
        // allocator immediately reserves it again for the still-approved
        // invoice, so the physical and reserved counters stay committed.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 3,
            reserved: 3,
        });

        const invoiceAfterReturn = await agent.get(
            `/api/invoices/${invoice.id}`,
        );
        expect(invoiceAfterReturn.body.items[0]).toMatchObject({
            reservedQty: 3,
            consumedQty: 0,
            returnedQty: 1,
            remainingDemand: 0,
        });

        const returnMovement = await prisma.inventoryMovement.findFirst({
            where: {
                type: "RETURN",
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
        });
        expect(returnMovement).toMatchObject({
            productId: panel.id,
            quantity: 1,
        });
        expect(returnMovement.reason).toContain("Returned undamaged");

        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "RESERVE",
                    referenceType: "INVOICE",
                    referenceId: invoice.id,
                },
            }),
        ).toBe(reservesBefore + 1);

        expect(
            await prisma.activity.count({
                where: { type: "INVENTORY_RETURN", entityId: installation.id },
            }),
        ).toBe(1);
    });

    it("restores standalone on-hand stock on return and reallocates it", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 5 });

        const installation = await createInstallation({
            customerId: customer.id,
            items: [{ productId: panel.id, quantity: 3 }],
        });

        await moveToInProgress(installation.id);

        await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 3 }],
        }).expect(200);

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 0,
        });

        // Approved demand appears while only two units are available, so the
        // invoice is partially reserved before the return.
        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 3 },
        ]);

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 2,
        });

        const reservesBefore = await prisma.inventoryMovement.count({
            where: {
                type: "RESERVE",
                referenceType: "INVOICE",
                referenceId: invoice.id,
            },
        });

        const returned = await postAction(installation.id, "return", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        });

        expect(returned.status).toBe(200);
        expect(returned.body.items[0]).toMatchObject({
            releasedQty: 3,
            consumedQty: 0,
            returnedQty: 1,
            outstandingReleased: 2,
        });

        // Standalone return restores on-hand stock and the allocator assigns the
        // restored unit to the outstanding invoice demand.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 3,
            reserved: 3,
        });

        const invoiceAfterReturn = await agent.get(
            `/api/invoices/${invoice.id}`,
        );
        expect(invoiceAfterReturn.body.items[0]).toMatchObject({
            reservedQty: 3,
            consumedQty: 0,
            returnedQty: 0,
            remainingDemand: 0,
        });

        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "RESERVE",
                    referenceType: "INVOICE",
                    referenceId: invoice.id,
                },
            }),
        ).toBe(reservesBefore + 1);

        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "RETURN",
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                },
            }),
        ).toBe(1);
    });

    it("rejects over-quantity actions and rolls back a partial batch", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            name: "Panel",
            sku: "PANEL-GUARD",
            onHand: 5,
        });
        const inverter = await createProduct({
            name: "Inverter",
            sku: "INVERTER-GUARD",
            onHand: 5,
        });

        const installation = await createInstallation({
            customerId: customer.id,
            items: [
                { productId: panel.id, quantity: 2 },
                { productId: inverter.id, quantity: 2 },
            ],
        });

        await moveToInProgress(installation.id);

        await postAction(installation.id, "release", {
            items: [
                { itemId: installation.items[0].id, quantity: 2 },
                { itemId: installation.items[1].id, quantity: 2 },
            ],
        }).expect(200);

        const [panelItem, inverterItem] = installation.items;
        const movementsBefore = await prisma.inventoryMovement.count();

        // The first line is valid, the second exceeds the outstanding released
        // quantity. The whole batch must roll back.
        const overReturn = await postAction(installation.id, "return", {
            items: [
                { itemId: panelItem.id, quantity: 1 },
                { itemId: inverterItem.id, quantity: 3 },
            ],
        });
        expect(overReturn.status).toBe(409);
        expect(overReturn.body.error.code).toBe("INVALID_STATE");

        expect(await prisma.inventoryMovement.count()).toBe(movementsBefore);
        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "RETURN",
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                },
            }),
        ).toBe(0);

        const afterRollback = await getInstallation(installation.id);
        expect(afterRollback.items[0]).toMatchObject({
            releasedQty: 2,
            returnedQty: 0,
        });
        expect(afterRollback.items[1]).toMatchObject({
            releasedQty: 2,
            returnedQty: 0,
        });
        expect(await storedProduct(panel.id)).toMatchObject({ onHand: 3 });
        expect(await storedProduct(inverter.id)).toMatchObject({ onHand: 3 });

        expect(
            (
                await postAction(installation.id, "damage", {
                    items: [
                        {
                            itemId: panelItem.id,
                            quantity: 3,
                            reason: "Too many",
                        },
                    ],
                })
            ).status,
        ).toBe(409);

        expect(
            (
                await postAction(installation.id, "consume", {
                    items: [{ itemId: panelItem.id, quantity: 3 }],
                })
            ).status,
        ).toBe(409);

        const missingReason = await postAction(installation.id, "damage", {
            items: [{ itemId: panelItem.id, quantity: 1 }],
        });
        expect(missingReason.status).toBe(400);
        expect(missingReason.body.error.code).toBe("VALIDATION_ERROR");

        // Rejected actions leave the ledger and counters untouched.
        expect(await prisma.inventoryMovement.count()).toBe(movementsBefore);
        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "DAMAGE",
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                },
            }),
        ).toBe(0);
        expect(await storedProduct(panel.id)).toMatchObject({ onHand: 3 });
    });
});

// T32: the installation acceptance workflow in one pass. An invoice-backed
// installation is released, partially consumed, partially returned, partially
// damaged, and completed. The test proves that consume records actuals without
// touching stock, completion applies the physical deduction, and warranties
// match the installed quantities. A second case covers cancellation
// reconciliation end to end.
describe("T32 installation end-to-end acceptance workflow", () => {
    it("releases, partially consumes, returns, damages, and completes with warranties", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            name: "T32 Panel",
            sku: "PANEL-T32-COMPLETE",
            onHand: 5,
            defaultWarrantyMonths: 12,
        });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 4 },
        ]);

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 5,
            reserved: 4,
        });

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            scheduledFor: "2026-12-12T08:00:00.000Z",
            notes: "T32 acceptance workflow",
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 4 },
            ],
        });
        const itemId = installation.items[0].id;

        await moveToInProgress(installation.id);

        // Release is audit-only for invoice-backed lines.
        const released = await postAction(installation.id, "release", {
            items: [{ itemId, quantity: 4 }],
        });
        expect(released.status).toBe(200);
        expect(released.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
            outstandingReleased: 4,
            releasable: 0,
        });
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 5,
            reserved: 4,
        });

        // Completion is blocked while released stock is unresolved.
        const blocked = await postAction(installation.id, "complete", {});
        expect(blocked.status).toBe(409);
        expect(blocked.body.error.code).toBe("INVALID_STATE");
        expect(await prisma.warranty.count()).toBe(0);

        // Consume records two actual installed units without deducting stock.
        const consumed = await postAction(installation.id, "consume", {
            items: [{ itemId, quantity: 2 }],
        });
        expect(consumed.status).toBe(200);
        expect(consumed.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 2,
            outstandingReleased: 2,
        });
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 5,
            reserved: 4,
        });

        // Return one undamaged unit. The invoice demand formula re-reserves the
        // freed unit for the same still-approved invoice.
        const returned = await postAction(installation.id, "return", {
            items: [{ itemId, quantity: 1 }],
        });
        expect(returned.status).toBe(200);
        expect(returned.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 2,
            returnedQty: 1,
            outstandingReleased: 1,
        });
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 5,
            reserved: 4,
        });

        // Damage the last outstanding unit. Invoice-backed damage deducts both
        // on-hand and reserved stock and records the reason.
        const damaged = await postAction(installation.id, "damage", {
            items: [
                {
                    itemId,
                    quantity: 1,
                    reason: "  T32 cracked panel  ",
                },
            ],
        });
        expect(damaged.status).toBe(200);
        expect(damaged.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 2,
            returnedQty: 1,
            damagedQty: 1,
            outstandingReleased: 0,
        });
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 4,
            reserved: 4,
        });

        // Completion deducts only the two units actually installed.
        const completed = await postAction(installation.id, "complete", {});
        expect(completed.status).toBe(200);
        expect(completed.body).toMatchObject({
            status: "COMPLETED",
            completedAt: expect.any(String),
        });
        expect(completed.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 2,
            returnedQty: 1,
            damagedQty: 1,
            outstandingReleased: 0,
        });
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 2,
        });

        expect(completed.body.warranties).toHaveLength(1);
        expect(completed.body.warranties[0]).toMatchObject({
            installationId: installation.id,
            installationItemId: itemId,
            productId: panel.id,
            quantity: 2,
            durationMonths: 12,
        });
        expect(completed.body.warranties[0].startDate).toBe(
            completed.body.completedAt,
        );

        // The invoice retains the history and has no remaining demand.
        const invoiceAfter = await agent.get(`/api/invoices/${invoice.id}`);
        expect(invoiceAfter.body.items[0]).toMatchObject({
            reservedQty: 2,
            consumedQty: 2,
            returnedQty: 1,
            damagedQty: 1,
            remainingDemand: 0,
            hasShortage: false,
        });

        // Ledger evidence: one RELEASE, one RETURN, one DAMAGE, and the
        // completion CONSUME. The consume action alone writes no movement.
        const movements = await prisma.inventoryMovement.findMany({
            where: {
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
            orderBy: { id: "asc" },
        });
        expect(
            movements.map((movement) => ({
                type: movement.type,
                quantity: movement.quantity,
                reason: movement.reason,
            })),
        ).toEqual([
            { type: "RELEASE", quantity: 4, reason: expect.any(String) },
            {
                type: "RETURN",
                quantity: 1,
                reason: "Returned undamaged stock from installation INS-0001",
            },
            {
                type: "DAMAGE",
                quantity: 1,
                reason: "T32 cracked panel",
            },
            {
                type: "CONSUME",
                quantity: 2,
                reason: "Consumed on completion of installation INS-0001",
            },
        ]);

        // Activity evidence: stock actions, the recorded consume, completion,
        // and the generated warranty count.
        const activityByType = await prisma.activity.groupBy({
            by: ["type"],
            where: { entityType: "Installation", entityId: installation.id },
            _count: { _all: true },
        });
        const activityCounts = Object.fromEntries(
            activityByType.map((row) => [row.type, row._count._all]),
        );
        expect(activityCounts).toMatchObject({
            INSTALLATION_CREATED: 1,
            INSTALLATION_STATUS_CHANGED: 2,
            INVENTORY_RELEASE: 1,
            INVENTORY_RETURN: 1,
            INVENTORY_DAMAGE: 1,
            INVENTORY_DEDUCTION: 2,
            INSTALLATION_COMPLETED: 1,
        });

        const completedActivity = await prisma.activity.findFirst({
            where: {
                type: "INSTALLATION_COMPLETED",
                entityId: installation.id,
            },
        });
        expect(completedActivity?.metadata).toMatchObject({
            warrantyCount: 1,
            deductedQuantity: 2,
        });

        // Repeating terminal actions cannot duplicate warranties or movements.
        expect(
            (await postAction(installation.id, "complete", {})).status,
        ).toBe(409);
        expect(
            (await postAction(installation.id, "cancel", {})).status,
        ).toBe(409);
        expect(await prisma.warranty.count()).toBe(1);
    });

    it("cancels an in-progress installation, deducting consumption and returning usable units", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            name: "T32 Cancel Panel",
            sku: "PANEL-T32-CANCEL",
            onHand: 5,
            defaultWarrantyMonths: 12,
        });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 4 },
        ]);

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 4 },
            ],
        });
        const itemId = installation.items[0].id;

        await moveToInProgress(installation.id);
        await postAction(installation.id, "release", {
            items: [{ itemId, quantity: 4 }],
        }).expect(200);
        await postAction(installation.id, "consume", {
            items: [{ itemId, quantity: 2 }],
        }).expect(200);

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 5,
            reserved: 4,
        });

        const cancelled = await postAction(installation.id, "cancel", {
            reason: "  T32 customer postponed  ",
        });
        expect(cancelled.status).toBe(200);
        expect(cancelled.body.status).toBe("CANCELLED");
        expect(cancelled.body.items[0]).toMatchObject({
            releasedQty: 4,
            consumedQty: 2,
            returnedQty: 2,
            damagedQty: 0,
            outstandingReleased: 0,
        });

        // Two consumed units stay installed and are deducted; two usable units
        // are returned to availability and then re-reserved for the invoice.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 3,
            reserved: 2,
        });

        const invoiceAfter = await agent.get(`/api/invoices/${invoice.id}`);
        expect(invoiceAfter.body.items[0]).toMatchObject({
            reservedQty: 2,
            consumedQty: 2,
            returnedQty: 2,
            damagedQty: 0,
            remainingDemand: 0,
        });

        const movements = await prisma.inventoryMovement.findMany({
            where: {
                referenceType: "INSTALLATION",
                referenceId: installation.id,
            },
            orderBy: { id: "asc" },
        });
        expect(
            movements.map((movement) => ({
                type: movement.type,
                quantity: movement.quantity,
            })),
        ).toEqual([
            { type: "RELEASE", quantity: 4 },
            { type: "CONSUME", quantity: 2 },
            { type: "RETURN", quantity: 2 },
        ]);

        const cancelActivity = await prisma.activity.findFirst({
            where: {
                type: "INSTALLATION_CANCELLED",
                entityId: installation.id,
            },
        });
        expect(cancelActivity?.metadata).toMatchObject({
            reason: "T32 customer postponed",
            deducted: [{ itemId, productId: panel.id, quantity: 2 }],
            returned: [
                {
                    itemId,
                    productId: panel.id,
                    quantity: 2,
                    standalone: false,
                },
            ],
        });
        expect(await prisma.warranty.count()).toBe(0);

        // Cancellation is terminal and cannot be repeated or completed.
        expect(
            (await postAction(installation.id, "cancel", {})).status,
        ).toBe(409);
        expect(
            (await postAction(installation.id, "complete", {})).status,
        ).toBe(409);
    });
});

// T30: completion applies physical deductions for invoice-backed consumption,
// creates one warranty per consumed line, and enforces the completion guards.
// Cancellation reconciliation is covered by the lifecycle cases above.
describe("installation completion and warranty creation", () => {
    it("creates one warranty per consumed line with matching quantities", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({
            name: "Panel",
            sku: "PANEL-T30",
            onHand: 4,
            defaultWarrantyMonths: 12,
        });
        const inverter = await createProduct({
            name: "Inverter",
            sku: "INVERTER-T30",
            onHand: 3,
            defaultWarrantyMonths: 24,
        });

        const invoice = await createApprovedInvoice(customer.id, [
            { productId: panel.id, quantity: 2 },
            { productId: inverter.id, quantity: 1 },
        ]);

        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 4,
            reserved: 2,
        });
        expect(await storedProduct(inverter.id)).toMatchObject({
            onHand: 3,
            reserved: 1,
        });

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: invoice.items[0].id, quantity: 2 },
                { invoiceItemId: invoice.items[1].id, quantity: 1 },
            ],
        });

        await moveToInProgress(installation.id);

        const actionItems = installation.items.map((item) => ({
            itemId: item.id,
            quantity: item.quantity,
        }));

        await postAction(installation.id, "release", {
            items: actionItems,
        }).expect(200);
        await postAction(installation.id, "consume", {
            items: actionItems,
        }).expect(200);

        const completed = await postAction(installation.id, "complete", {});
        expect(completed.status).toBe(200);
        expect(completed.body.status).toBe("COMPLETED");

        // Only the consumed quantities are deducted, once per invoice-backed
        // line.
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 2,
            reserved: 0,
        });
        expect(await storedProduct(inverter.id)).toMatchObject({
            onHand: 2,
            reserved: 0,
        });

        expect(completed.body.warranties).toHaveLength(2);

        const warrantyByProduct = new Map(
            completed.body.warranties.map((warranty) => [
                warranty.productId,
                warranty,
            ]),
        );

        expect(warrantyByProduct.get(panel.id)).toMatchObject({
            quantity: 2,
            durationMonths: 12,
        });
        expect(warrantyByProduct.get(inverter.id)).toMatchObject({
            quantity: 1,
            durationMonths: 24,
        });

        for (const warranty of completed.body.warranties) {
            expect(warranty.startDate).toBe(completed.body.completedAt);
            expect(new Date(warranty.expiresAt).getTime()).toBeGreaterThan(
                new Date(warranty.startDate).getTime(),
            );
        }

        const invoiceAfter = await agent.get(`/api/invoices/${invoice.id}`);
        expect(invoiceAfter.body.items).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    productId: panel.id,
                    reservedQty: 0,
                    consumedQty: 2,
                }),
                expect.objectContaining({
                    productId: inverter.id,
                    reservedQty: 0,
                    consumedQty: 1,
                }),
            ]),
        );

        expect(
            await prisma.inventoryMovement.count({
                where: {
                    type: "CONSUME",
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                },
            }),
        ).toBe(2);
        expect(
            await prisma.activity.count({
                where: {
                    type: "INSTALLATION_COMPLETED",
                    entityId: installation.id,
                },
            }),
        ).toBe(1);
    });

    it("blocks completion outside in-progress status or with outstanding released stock", async () => {
        const customer = await createCustomer();
        const panel = await createProduct({ onHand: 2 });

        const installation = await createInstallation({
            customerId: customer.id,
            items: [{ productId: panel.id, quantity: 1 }],
        });

        const pending = await postAction(installation.id, "complete", {});
        expect(pending.status).toBe(409);
        expect(pending.body.error.code).toBe("INVALID_STATE");
        expect(await prisma.warranty.count()).toBe(0);

        await patchInstallation(installation.id, {
            status: "SCHEDULED",
        }).expect(200);
        expect(
            (await postAction(installation.id, "complete", {})).status,
        ).toBe(409);

        await patchInstallation(installation.id, {
            status: "IN_PROGRESS",
        }).expect(200);

        await postAction(installation.id, "release", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        }).expect(200);

        const outstanding = await postAction(installation.id, "complete", {});
        expect(outstanding.status).toBe(409);
        expect(outstanding.body.error.code).toBe("INVALID_STATE");
        expect(await prisma.warranty.count()).toBe(0);
        expect(await storedProduct(panel.id)).toMatchObject({
            onHand: 1,
            reserved: 0,
        });

        await postAction(installation.id, "consume", {
            items: [{ itemId: installation.items[0].id, quantity: 1 }],
        }).expect(200);

        const completed = await postAction(installation.id, "complete", {});
        expect(completed.status).toBe(200);
        expect(completed.body.status).toBe("COMPLETED");
        expect(completed.body.warranties).toHaveLength(1);
    });
});
