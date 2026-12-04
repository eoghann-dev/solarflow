import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T41 verifies the data-integrity and performance guarantees that are hard to
// see from behaviour alone:
// - list, dashboard, and PDF read paths issue a constant number of SQL queries
//   (no N+1) regardless of how many rows/items exist;
// - the migration ships indexes for every documented list filter and ordering;
// - stock, invoice-line, and installation counters stay within their documented
//   invariants after a real mixed workflow (reserve, release, consume, return,
//   damage, complete), and the append-only ledger replays the final counters.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_integrity_perf_${process.pid}_${Date.now()}`;

const credentials = {
    username: "integrity-perf-user",
    password: "integrity-perf-password",
};

const DAY_MS = 24 * 60 * 60 * 1000;

const EXPECTED_INDEXES = [
    "Installation_customerId_createdAt_idx",
    "Installation_invoiceId_idx",
    "Installation_status_createdAt_idx",
    "Installation_createdAt_idx",
    "InstallationItem_productId_idx",
    "InventoryMovement_type_createdAt_idx",
    "InventoryMovement_createdAt_idx",
    "Invoice_customerId_createdAt_idx",
    "Invoice_quotationId_idx",
    "Invoice_status_createdAt_idx",
    "Invoice_createdAt_idx",
    "InvoiceItem_productId_idx",
    "Product_name_idx",
    "Product_lowStockThreshold_name_idx",
    "Quotation_customerId_createdAt_idx",
    "Quotation_status_createdAt_idx",
    "Quotation_createdAt_idx",
    "QuotationItem_productId_idx",
    "Warranty_installationId_idx",
    "Warranty_installationItemId_idx",
    "Warranty_productId_expiresAt_idx",
];

let admin;
let app;
let prisma;
let agent;
let queryCount = 0;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function futureDate(days = 365) {
    return new Date(Date.now() + days * DAY_MS).toISOString();
}

async function measureQueries(run) {
    const start = queryCount;
    await run();
    return queryCount - start;
}

async function createCustomer(overrides = {}) {
    const response = await agent.post("/api/customers").send({
        name: "T41 Integrity Customer",
        email: "integrity@example.com",
        phone: "+63 917 555 0141",
        address: "41 Invariant Street, Manila",
        ...overrides,
    });

    expect(response.status).toBe(201);

    return response.body;
}

async function createProduct(overrides = {}) {
    const response = await agent.post("/api/products").send({
        name: "T41 Product",
        sku: `T41-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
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

async function receiveStock(productId, quantity) {
    const response = await agent.post("/api/inventory/stock-in").send({
        productId,
        quantity,
        reference: "T41 integrity receipt",
    });

    expect(response.status).toBe(201);
}

async function createQuotation(customerId, items) {
    const response = await agent.post("/api/quotations").send({
        customerId,
        validUntil: futureDate(),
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
}

async function convertQuotation(quotationId) {
    const response = await agent.post(`/api/quotations/${quotationId}/convert`);

    expect(response.status).toBe(201);

    return response.body;
}

async function approveInvoice(invoiceId) {
    const response = await agent.post(`/api/invoices/${invoiceId}/approve`);

    expect(response.status).toBe(200);
}

async function createInstallation(payload) {
    const response = await agent.post("/api/installations").send(payload);

    expect(response.status).toBe(201);

    return response.body;
}

async function moveToInProgress(id) {
    await agent
        .patch(`/api/installations/${id}`)
        .send({ status: "SCHEDULED" })
        .expect(200);
    await agent
        .patch(`/api/installations/${id}`)
        .send({ status: "IN_PROGRESS" })
        .expect(200);
}

function postAction(id, action, payload) {
    return agent.post(`/api/installations/${id}/${action}`).send(payload);
}

async function seedInvoice(customerId, productId, index) {
    return prisma.invoice.create({
        data: {
            number: `INV-SEED-${index}`,
            customerId,
            status: "APPROVED",
            items: {
                create: {
                    productId,
                    nameSnapshot: "T41 seed item",
                    quantity: 1,
                    unitPrice: "10.00",
                },
            },
        },
    });
}

async function seedInstallation(customerId, productId, index) {
    return prisma.installation.create({
        data: {
            number: `INS-SEED-${index}`,
            customerId,
            status: "PENDING",
            items: {
                create: {
                    productId,
                    quantity: 1,
                },
            },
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

    prisma.$on("query", () => {
        queryCount += 1;
    });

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

describe("T41 data integrity and performance guarantees", () => {
    it("ships indexes for every documented list filter and ordering", async () => {
        const rows = await prisma.$queryRaw`
            SELECT indexname
            FROM pg_indexes
            WHERE schemaname = 'public'
        `;
        const names = new Set(rows.map((row) => row.indexname));

        for (const index of EXPECTED_INDEXES) {
            expect(names.has(index), `missing index ${index}`).toBe(true);
        }
    });

    it("keeps dashboard, list, and PDF query counts constant as data grows", async () => {
        const customer = await prisma.customer.create({
            data: {
                name: "T41 Scale Customer",
                address: "41 Scale Street",
            },
        });
        const product = await prisma.product.create({
            data: {
                name: "T41 Scale Product",
                sku: "T41-SCALE-0",
                unitCost: "10.00",
                unitPrice: "20.00",
            },
        });

        await seedInvoice(customer.id, product.id, 0);
        await seedInstallation(customer.id, product.id, 0);

        const baseline = {
            dashboard: await measureQueries(() =>
                agent.get("/api/dashboard/summary").expect(200),
            ),
            products: await measureQueries(() =>
                agent.get("/api/products?limit=100").expect(200),
            ),
            invoices: await measureQueries(() =>
                agent.get("/api/invoices?limit=100").expect(200),
            ),
            installations: await measureQueries(() =>
                agent.get("/api/installations?limit=100").expect(200),
            ),
            pdf: await measureQueries(async () => {
                const invoice = await prisma.invoice.findFirstOrThrow();
                await agent.get(`/api/invoices/${invoice.id}/pdf`).expect(200);
            }),
        };

        // Add enough rows that an N+1 query would grow the count linearly.
        const extraProducts = Array.from({ length: 30 }, (_, index) => ({
            name: `T41 Scale Product ${index + 1}`,
            sku: `T41-SCALE-${index + 1}`,
            unitCost: "10.00",
            unitPrice: "20.00",
        }));

        await prisma.product.createMany({ data: extraProducts });

        for (let index = 1; index <= 30; index += 1) {
            await seedInvoice(customer.id, product.id, index);
            await seedInstallation(customer.id, product.id, index);
        }

        // A single invoice with 30 lines catches per-item N+1 queries that
        // adding many one-line invoices would not expose.
        const wideProducts = await prisma.product.findMany({
            where: { sku: { startsWith: "T41-SCALE-" } },
            orderBy: { id: "asc" },
            take: 30,
        });

        await prisma.invoice.create({
            data: {
                number: "INV-WIDE-1",
                customerId: customer.id,
                status: "APPROVED",
                items: {
                    create: wideProducts.map((entry) => ({
                        productId: entry.id,
                        nameSnapshot: entry.name,
                        quantity: 1,
                        unitPrice: "10.00",
                    })),
                },
            },
        });

        const grown = {
            dashboard: await measureQueries(() =>
                agent.get("/api/dashboard/summary").expect(200),
            ),
            products: await measureQueries(() =>
                agent.get("/api/products?limit=100").expect(200),
            ),
            invoices: await measureQueries(() =>
                agent.get("/api/invoices?limit=100").expect(200),
            ),
            installations: await measureQueries(() =>
                agent.get("/api/installations?limit=100").expect(200),
            ),
            pdf: await measureQueries(async () => {
                const invoice = await prisma.invoice.findFirstOrThrow({
                    where: { number: "INV-WIDE-1" },
                });
                await agent.get(`/api/invoices/${invoice.id}/pdf`).expect(200);
            }),
        };

        expect(grown).toEqual(baseline);
        // A fixed, small number of round trips per path; the exact value is
        // Prisma-version dependent but must never scale with row count.
        for (const count of Object.values(baseline)) {
            expect(count).toBeGreaterThan(0);
            expect(count).toBeLessThanOrEqual(12);
        }
    });

    it("keeps stock, invoice, and installation counters within invariants after a mixed workflow", async () => {
        const panel = await createProduct({
            name: "T41 Panel",
            sku: "T41-PANEL",
            unitCost: "100.00",
            unitPrice: "250.00",
        });
        const inverter = await createProduct({
            name: "T41 Inverter",
            sku: "T41-INVERTER",
            unitCost: "50.00",
            unitPrice: "120.00",
        });
        const customer = await createCustomer();

        await receiveStock(panel.id, 10);
        await receiveStock(inverter.id, 10);

        const quotation = await createQuotation(customer.id, [
            { productId: panel.id, quantity: 4 },
            { productId: inverter.id, quantity: 3 },
        ]);
        await approveQuotation(quotation.id);
        const invoice = await convertQuotation(quotation.id);
        await approveInvoice(invoice.id);

        const invoiceDetail = await agent
            .get(`/api/invoices/${invoice.id}`)
            .expect(200);
        const panelInvoiceItem = invoiceDetail.body.items.find(
            (item) => item.productId === panel.id,
        );
        const inverterInvoiceItem = invoiceDetail.body.items.find(
            (item) => item.productId === inverter.id,
        );

        const installation = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice.id,
            items: [
                { invoiceItemId: panelInvoiceItem.id, quantity: 4 },
                { invoiceItemId: inverterInvoiceItem.id, quantity: 3 },
            ],
        });

        const panelItem = installation.items.find(
            (item) => item.productId === panel.id,
        );
        const inverterItem = installation.items.find(
            (item) => item.productId === inverter.id,
        );

        await moveToInProgress(installation.id);

        await postAction(installation.id, "release", {
            items: [
                { itemId: panelItem.id, quantity: 3 },
                { itemId: inverterItem.id, quantity: 2 },
            ],
        }).expect(200);

        await postAction(installation.id, "consume", {
            items: [
                { itemId: panelItem.id, quantity: 2 },
                { itemId: inverterItem.id, quantity: 1 },
            ],
        }).expect(200);

        await postAction(installation.id, "return", {
            items: [{ itemId: panelItem.id, quantity: 1 }],
        }).expect(200);

        await postAction(installation.id, "damage", {
            items: [
                {
                    itemId: inverterItem.id,
                    quantity: 1,
                    reason: "T41 invariant damage",
                },
            ],
        }).expect(200);

        await postAction(installation.id, "complete", {}).expect(200);

        const products = await prisma.product.findMany();
        const invoiceItems = await prisma.invoiceItem.findMany();
        const installationItems = await prisma.installationItem.findMany();

        for (const product of products) {
            expect(product.onHand).toBeGreaterThanOrEqual(0);
            expect(product.reserved).toBeGreaterThanOrEqual(0);
            expect(product.onHand).toBeGreaterThanOrEqual(product.reserved);
        }

        for (const item of invoiceItems) {
            expect(item.quantity).toBeGreaterThan(0);
            expect(item.reservedQty).toBeGreaterThanOrEqual(0);
            expect(item.consumedQty).toBeGreaterThanOrEqual(0);
            expect(item.returnedQty).toBeGreaterThanOrEqual(0);
            expect(item.damagedQty).toBeGreaterThanOrEqual(0);
            // Reserved plus finalized consumption can never exceed demand.
            expect(item.reservedQty + item.consumedQty).toBeLessThanOrEqual(
                item.quantity,
            );
        }

        for (const item of installationItems) {
            const reconciled =
                item.consumedQty + item.returnedQty + item.damagedQty;

            expect(item.quantity).toBeGreaterThan(0);
            expect(item.releasedQty).toBeGreaterThanOrEqual(0);
            expect(item.releasedQty).toBeLessThanOrEqual(item.quantity);
            // Released stock is either still outstanding or reconciled once.
            expect(item.releasedQty).toBeGreaterThanOrEqual(reconciled);
            expect(reconciled).toBeLessThanOrEqual(item.quantity);
        }

        // Replay the append-only ledger for this invoice-backed workflow:
        // RELEASE is audit-only, while CONSUME and invoice-backed DAMAGE reduce
        // both on-hand and reserved; RETURN releases reserved stock.
        const grouped = await prisma.inventoryMovement.groupBy({
            by: ["productId", "type"],
            _sum: { quantity: true },
        });
        const totals = new Map();

        for (const row of grouped) {
            const key = `${row.productId}:${row.type}`;
            totals.set(key, Number(row._sum.quantity ?? 0));
        }

        for (const product of products) {
            const total = (type) => totals.get(`${product.id}:${type}`) ?? 0;
            const expectedOnHand =
                total("STOCK_IN") +
                total("ADJUSTMENT") -
                total("CONSUME") -
                total("DAMAGE");
            const expectedReserved =
                total("RESERVE") -
                total("CONSUME") -
                total("RETURN") -
                total("DAMAGE");

            expect(product.onHand).toBe(expectedOnHand);
            expect(product.reserved).toBe(expectedReserved);
        }

        // The completed installation must have no unreconciled released stock.
        for (const item of installationItems) {
            expect(
                item.releasedQty -
                    item.consumedQty -
                    item.returnedQty -
                    item.damagedQty,
            ).toBe(0);
        }
    });
});
