import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// T17 exercises the customer slice as a workflow: create, search, edit, view,
// and reference-safe deletion. It uses a throwaway PostgreSQL database so the
// development database is never touched.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_customers_e2e_${process.pid}_${Date.now()}`;

const credentials = {
    username: "customers-e2e-user",
    password: "customers-e2e-password",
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

function customerPayload(overrides = {}) {
    return {
        name: "Ada Solar",
        email: "ada@example.com",
        phone: "+63 917 555 0100",
        address: "12 Sunrise Road, Manila",
        ...overrides,
    };
}

async function createCustomer(overrides = {}) {
    const response = await agent
        .post("/api/customers")
        .send(customerPayload(overrides));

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

describe("customer end-to-end workflow", () => {
    it("creates, searches, edits, and views a customer through the API", async () => {
        const created = await createCustomer({
            name: "  Ada Solar  ",
            email: "  ada@example.com  ",
            phone: "  +63 917 555 0100  ",
            address: "  12 Sunrise Road, Manila  ",
        });

        expect(created).toMatchObject({
            id: expect.any(Number),
            name: "Ada Solar",
            email: "ada@example.com",
            phone: "+63 917 555 0100",
            address: "12 Sunrise Road, Manila",
            quotationCount: 0,
            invoiceCount: 0,
            installationCount: 0,
        });

        const list = await agent.get("/api/customers");

        expect(list.status).toBe(200);
        expect(list.body.total).toBe(1);
        expect(list.body.items).toEqual([
            expect.objectContaining({
                id: created.id,
                name: "Ada Solar",
                quotationCount: 0,
                invoiceCount: 0,
                installationCount: 0,
            }),
        ]);

        for (const term of ["ada", "ADA@EXAMPLE", "555 0100"]) {
            const search = await agent
                .get("/api/customers")
                .query({ search: term });

            expect(search.status).toBe(200);
            expect(search.body.total).toBe(1);
            expect(search.body.items[0].id).toBe(created.id);
        }

        const noMatch = await agent
            .get("/api/customers")
            .query({ search: "nobody" });

        expect(noMatch.status).toBe(200);
        expect(noMatch.body).toEqual({ items: [], total: 0 });

        const updated = await agent
            .patch(`/api/customers/${created.id}`)
            .send({
                name: "Ada Renewable",
                email: "ada.renewable@example.com",
                phone: null,
                address: "99 Sunrise Avenue, Manila",
            });

        expect(updated.status).toBe(200);
        expect(updated.body).toMatchObject({
            id: created.id,
            name: "Ada Renewable",
            email: "ada.renewable@example.com",
            phone: null,
            address: "99 Sunrise Avenue, Manila",
        });

        const detail = await agent.get(`/api/customers/${created.id}`);

        expect(detail.status).toBe(200);
        expect(detail.body).toMatchObject({
            id: created.id,
            name: "Ada Renewable",
            email: "ada.renewable@example.com",
            phone: null,
            address: "99 Sunrise Avenue, Manila",
            quotationCount: 0,
            invoiceCount: 0,
            installationCount: 0,
            quotations: [],
            invoices: [],
            installations: [],
        });

        const refresh = await agent
            .get("/api/customers")
            .query({ search: "Renewable" });

        expect(refresh.status).toBe(200);
        expect(refresh.body.total).toBe(1);
        expect(refresh.body.items[0]).toMatchObject({
            id: created.id,
            name: "Ada Renewable",
            email: "ada.renewable@example.com",
            phone: null,
        });

        const stored = await prisma.customer.findUniqueOrThrow({
            where: { id: created.id },
        });

        expect(stored).toMatchObject({
            name: "Ada Renewable",
            email: "ada.renewable@example.com",
            phone: null,
            address: "99 Sunrise Avenue, Manila",
        });
    }, 30000);

    it("reports related documents and protects referenced customers from deletion", async () => {
        const referenced = await createCustomer();
        const unreferenced = await createCustomer({
            name: "Walk-in Customer",
            email: null,
            phone: null,
            address: "Counter sale",
        });

        const olderQuotation = await prisma.quotation.create({
            data: {
                number: "QT-2026-0001",
                customerId: referenced.id,
                status: "DRAFT",
                createdAt: new Date("2026-01-01T08:00:00Z"),
            },
        });
        const newerQuotation = await prisma.quotation.create({
            data: {
                number: "QT-2026-0002",
                customerId: referenced.id,
                status: "APPROVED",
                createdAt: new Date("2026-02-01T08:00:00Z"),
            },
        });
        const invoice = await prisma.invoice.create({
            data: {
                number: "INV-2026-0001",
                customerId: referenced.id,
                status: "APPROVED",
                approvedAt: new Date("2026-02-02T08:00:00Z"),
            },
        });
        const installation = await prisma.installation.create({
            data: {
                number: "INS-0001",
                customerId: referenced.id,
                status: "SCHEDULED",
                scheduledFor: new Date("2026-02-10T08:00:00Z"),
            },
        });

        const list = await agent.get("/api/customers");

        expect(list.status).toBe(200);
        expect(list.body.total).toBe(2);

        const listedReferenced = list.body.items.find(
            (item) => item.id === referenced.id,
        );

        expect(listedReferenced).toMatchObject({
            name: "Ada Solar",
            quotationCount: 2,
            invoiceCount: 1,
            installationCount: 1,
        });

        const listedUnreferenced = list.body.items.find(
            (item) => item.id === unreferenced.id,
        );

        expect(listedUnreferenced).toMatchObject({
            name: "Walk-in Customer",
            email: null,
            phone: null,
            quotationCount: 0,
            invoiceCount: 0,
            installationCount: 0,
        });

        const detail = await agent.get(`/api/customers/${referenced.id}`);

        expect(detail.status).toBe(200);
        expect(detail.body).toMatchObject({
            quotationCount: 2,
            invoiceCount: 1,
            installationCount: 1,
        });
        expect(detail.body.quotations).toEqual([
            expect.objectContaining({
                id: newerQuotation.id,
                number: "QT-2026-0002",
                status: "APPROVED",
            }),
            expect.objectContaining({
                id: olderQuotation.id,
                number: "QT-2026-0001",
                status: "DRAFT",
            }),
        ]);
        expect(detail.body.invoices).toEqual([
            expect.objectContaining({
                id: invoice.id,
                number: "INV-2026-0001",
                status: "APPROVED",
                approvedAt: invoice.approvedAt.toISOString(),
            }),
        ]);
        expect(detail.body.installations).toEqual([
            expect.objectContaining({
                id: installation.id,
                number: "INS-0001",
                status: "SCHEDULED",
                scheduledFor: installation.scheduledFor.toISOString(),
            }),
        ]);

        const blockedDelete = await agent.delete(
            `/api/customers/${referenced.id}`,
        );

        expect(blockedDelete.status).toBe(409);
        expect(blockedDelete.body.error).toMatchObject({
            code: "CONFLICT",
            message:
                "Customer is referenced by existing records and cannot be deleted",
        });
        expect(
            await prisma.customer.findUnique({
                where: { id: referenced.id },
            }),
        ).not.toBeNull();

        const allowedDelete = await agent.delete(
            `/api/customers/${unreferenced.id}`,
        );

        expect(allowedDelete.status).toBe(200);
        expect(allowedDelete.body).toEqual({ message: "Customer deleted" });
        expect(
            await prisma.customer.findUnique({
                where: { id: unreferenced.id },
            }),
        ).toBeNull();

        const remaining = await agent.get("/api/customers");

        expect(remaining.status).toBe(200);
        expect(remaining.body.total).toBe(1);
        expect(remaining.body.items[0].id).toBe(referenced.id);

        const missingDelete = await agent.delete("/api/customers/999999");

        expect(missingDelete.status).toBe(404);
        expect(missingDelete.body.error.code).toBe("NOT_FOUND");
    }, 30000);

    it("paginates the customer list with the documented default and cap", async () => {
        for (let index = 0; index < 25; index += 1) {
            await prisma.customer.create({
                data: {
                    name: `Customer ${String(index + 1).padStart(2, "0")}`,
                    address: "1 Main Street",
                },
            });
        }

        const firstPage = await agent.get("/api/customers");

        expect(firstPage.status).toBe(200);
        expect(firstPage.body.total).toBe(25);
        expect(firstPage.body.items).toHaveLength(20);

        const secondPage = await agent.get("/api/customers").query({
            page: 2,
            limit: 10,
        });

        expect(secondPage.status).toBe(200);
        expect(secondPage.body.total).toBe(25);
        expect(secondPage.body.items).toHaveLength(10);

        const tooLarge = await agent.get("/api/customers").query({
            limit: 101,
        });

        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "limit must not exceed 100",
        });
    }, 30000);
});
