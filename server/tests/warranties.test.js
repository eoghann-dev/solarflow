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

// Provision a throwaway PostgreSQL database so warranty tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_warranties_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "warranties-user",
    password: "warranties-password",
};

const DAY_MS = 24 * 60 * 60 * 1000;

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

function nextInstallationNumber() {
    sequence += 1;
    return `INS-${String(sequence).padStart(4, "0")}`;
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

async function createBase({
    name = "Ada Solar",
    sku = `WARRANTY-${(sequence += 1)}`,
} = {}) {
    const customer = await prisma.customer.create({
        data: {
            name,
            email: "ada@example.com",
            phone: "+63 917 555 0100",
            address: "12 Sunrise Road, Manila",
        },
    });

    const product = await prisma.product.create({
        data: {
            name: "Solar Panel",
            sku,
            unitCost: "120.50",
            unitPrice: "180.00",
            defaultWarrantyMonths: 12,
        },
    });

    const installation = await prisma.installation.create({
        data: {
            number: nextInstallationNumber(),
            customerId: customer.id,
            status: "COMPLETED",
            completedAt: new Date(),
        },
    });

    const item = await prisma.installationItem.create({
        data: {
            installationId: installation.id,
            productId: product.id,
            quantity: 2,
            releasedQty: 2,
            consumedQty: 2,
        },
    });

    return { customer, product, installation, item };
}

async function createWarranty(base, overrides = {}) {
    return prisma.warranty.create({
        data: {
            installationId: base.installation.id,
            installationItemId: base.item.id,
            productId: base.product.id,
            quantity: 2,
            startDate: new Date("2027-01-15T00:00:00.000Z"),
            durationMonths: 12,
            expiresAt: daysFromNow(200),
            ...overrides,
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

describe("warranty route authentication", () => {
    it("requires a session for every warranty endpoint", async () => {
        const responses = await Promise.all([
            request(app).get("/api/warranties"),
            request(app).get("/api/warranties/1"),
            request(app).patch("/api/warranties/1").send({ notes: "x" }),
            request(app).get("/api/alerts/warranties"),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});

describe("warranty list", () => {
    it("returns warranties with computed status and related context", async () => {
        const base = await createBase();
        const expired = await createWarranty(base, {
            expiresAt: daysFromNow(-10),
            serialNumber: "EXPIRED-1",
        });
        const expiring = await createWarranty(base, {
            expiresAt: daysFromNow(10),
            serialNumber: "EXPIRING-1",
        });
        const active = await createWarranty(base, {
            expiresAt: daysFromNow(200),
            serialNumber: "ACTIVE-1",
        });

        const response = await agent.get("/api/warranties").expect(200);

        expect(response.body.total).toBe(3);
        expect(response.body.items.map((item) => item.serialNumber)).toEqual([
            "EXPIRED-1",
            "EXPIRING-1",
            "ACTIVE-1",
        ]);
        expect(response.body.items.map((item) => item.status)).toEqual([
            "EXPIRED",
            "EXPIRING_SOON",
            "ACTIVE",
        ]);

        const expiredItem = response.body.items[0];
        expect(expiredItem.id).toBe(expired.id);
        expect(expiredItem.product).toEqual({
            id: base.product.id,
            name: base.product.name,
            sku: base.product.sku,
        });
        expect(expiredItem.customerId).toBe(base.customer.id);
        expect(expiredItem.installation).toMatchObject({
            id: base.installation.id,
            number: base.installation.number,
            status: "COMPLETED",
            customerId: base.customer.id,
            customer: {
                id: base.customer.id,
                name: base.customer.name,
                email: base.customer.email,
            },
        });
        expect(expiredItem.quantity).toBe(2);
        expect(expiredItem.durationMonths).toBe(12);
        expect(expiredItem.expiresAt).toBe(expired.expiresAt.toISOString());

        expect(response.body.items[1].id).toBe(expiring.id);
        expect(response.body.items[2].id).toBe(active.id);
    });

    it("filters by computed status", async () => {
        const base = await createBase();
        await createWarranty(base, {
            expiresAt: daysFromNow(-10),
            serialNumber: "EXPIRED",
        });
        await createWarranty(base, {
            expiresAt: daysFromNow(10),
            serialNumber: "EXPIRING",
        });
        await createWarranty(base, {
            expiresAt: daysFromNow(200),
            serialNumber: "ACTIVE",
        });

        for (const [status, serialNumber] of [
            ["EXPIRED", "EXPIRED"],
            ["expiring_soon", "EXPIRING"],
            ["Active", "ACTIVE"],
        ]) {
            const response = await agent
                .get("/api/warranties")
                .query({ status })
                .expect(200);

            expect(response.body.total).toBe(1);
            expect(response.body.items).toHaveLength(1);
            expect(response.body.items[0].serialNumber).toBe(serialNumber);
            expect(response.body.items[0].status).toBe(
                status.toUpperCase(),
            );
        }
    });

    it("rejects an invalid status filter", async () => {
        const response = await agent
            .get("/api/warranties")
            .query({ status: "PENDING" })
            .expect(400);

        expect(response.body.error.code).toBe("VALIDATION_ERROR");
        expect(response.body.error.details[0].field).toBe("status");
    });

    it("filters by product and customer", async () => {
        const alpha = await createBase({ name: "Alpha Customer", sku: "SKU-A" });
        const beta = await createBase({ name: "Beta Customer", sku: "SKU-B" });
        await createWarranty(alpha, { serialNumber: "ALPHA" });
        await createWarranty(beta, { serialNumber: "BETA" });

        const byProduct = await agent
            .get("/api/warranties")
            .query({ productId: alpha.product.id })
            .expect(200);

        expect(byProduct.body.total).toBe(1);
        expect(byProduct.body.items[0].serialNumber).toBe("ALPHA");

        const byCustomer = await agent
            .get("/api/warranties")
            .query({ customerId: beta.customer.id })
            .expect(200);

        expect(byCustomer.body.total).toBe(1);
        expect(byCustomer.body.items[0].serialNumber).toBe("BETA");
    });

    it("validates product and customer filters", async () => {
        const invalidProduct = await agent
            .get("/api/warranties")
            .query({ productId: "abc" })
            .expect(400);
        expect(invalidProduct.body.error.details[0].field).toBe("productId");

        const invalidCustomer = await agent
            .get("/api/warranties")
            .query({ customerId: 0 })
            .expect(400);
        expect(invalidCustomer.body.error.details[0].field).toBe(
            "customerId",
        );
    });

    it("paginates 20 records by default and caps the limit at 100", async () => {
        const base = await createBase();

        for (let index = 0; index < 25; index += 1) {
            await createWarranty(base, {
                serialNumber: `SERIAL-${String(index).padStart(2, "0")}`,
                expiresAt: daysFromNow(100 + index),
            });
        }

        const firstPage = await agent.get("/api/warranties").expect(200);
        expect(firstPage.body.total).toBe(25);
        expect(firstPage.body.items).toHaveLength(20);

        const secondPage = await agent
            .get("/api/warranties")
            .query({ page: 2 })
            .expect(200);
        expect(secondPage.body.total).toBe(25);
        expect(secondPage.body.items).toHaveLength(5);

        const tooLarge = await agent
            .get("/api/warranties")
            .query({ limit: 101 })
            .expect(400);
        expect(tooLarge.body.error.code).toBe("VALIDATION_ERROR");

        const maxLimit = await agent
            .get("/api/warranties")
            .query({ limit: 100 })
            .expect(200);
        expect(maxLimit.body.items).toHaveLength(25);
    });
});

describe("warranty detail", () => {
    it("returns installation and product information", async () => {
        const base = await createBase();
        const warranty = await createWarranty(base, {
            serialNumber: "SN-42",
            notes: "Covered by the standard term",
        });

        const response = await agent
            .get(`/api/warranties/${warranty.id}`)
            .expect(200);

        expect(response.body).toMatchObject({
            id: warranty.id,
            serialNumber: "SN-42",
            notes: "Covered by the standard term",
            status: "ACTIVE",
            product: {
                id: base.product.id,
                name: base.product.name,
                sku: base.product.sku,
            },
            installation: {
                id: base.installation.id,
                number: base.installation.number,
                customer: { id: base.customer.id, name: base.customer.name },
            },
        });
    });

    it("returns standard errors for missing and malformed ids", async () => {
        const missing = await agent
            .get("/api/warranties/999999")
            .expect(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const malformed = await agent
            .get("/api/warranties/not-a-number")
            .expect(400);
        expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("warranty updates", () => {
    it("recomputes expiry with month-end clamping when start and duration change", async () => {
        const base = await createBase();
        const warranty = await createWarranty(base, {
            startDate: new Date("2027-01-15T00:00:00.000Z"),
            durationMonths: 12,
            expiresAt: new Date("2028-01-15T00:00:00.000Z"),
        });

        const response = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({
                startDate: "2027-01-31T00:00:00.000Z",
                durationMonths: 1,
            })
            .expect(200);

        expect(response.body.startDate).toBe("2027-01-31T00:00:00.000Z");
        expect(response.body.durationMonths).toBe(1);
        expect(response.body.expiresAt).toBe("2027-02-28T00:00:00.000Z");

        const stored = await prisma.warranty.findUnique({
            where: { id: warranty.id },
        });
        expect(stored.expiresAt.toISOString()).toBe(
            "2027-02-28T00:00:00.000Z",
        );
    });

    it("recomputes expiry when only the duration changes", async () => {
        const base = await createBase();
        const warranty = await createWarranty(base, {
            startDate: new Date("2027-01-15T00:00:00.000Z"),
            durationMonths: 12,
            expiresAt: new Date("2028-01-15T00:00:00.000Z"),
        });

        const response = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({ durationMonths: 24 })
            .expect(200);

        expect(response.body.durationMonths).toBe(24);
        expect(response.body.startDate).toBe("2027-01-15T00:00:00.000Z");
        expect(response.body.expiresAt).toBe("2029-01-15T00:00:00.000Z");
    });

    it("recomputes expiry when only the start date changes", async () => {
        const base = await createBase();
        const warranty = await createWarranty(base, {
            startDate: new Date("2027-01-15T00:00:00.000Z"),
            durationMonths: 12,
            expiresAt: new Date("2028-01-15T00:00:00.000Z"),
        });

        const response = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({ startDate: "2027-03-31T00:00:00.000Z" })
            .expect(200);

        expect(response.body.startDate).toBe("2027-03-31T00:00:00.000Z");
        expect(response.body.expiresAt).toBe("2028-03-31T00:00:00.000Z");
    });

    it("preserves expiry when only metadata changes", async () => {
        const base = await createBase();
        const expiresAt = daysFromNow(120);
        const warranty = await createWarranty(base, { expiresAt });

        const response = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({
                serialNumber: "  SN-99  ",
                notes: "  Replaced under warranty  ",
            })
            .expect(200);

        expect(response.body.serialNumber).toBe("SN-99");
        expect(response.body.notes).toBe("Replaced under warranty");
        expect(response.body.expiresAt).toBe(expiresAt.toISOString());
    });

    it("allows clearing the optional fields without touching expiry", async () => {
        const base = await createBase();
        const expiresAt = daysFromNow(120);
        const warranty = await createWarranty(base, {
            expiresAt,
            serialNumber: "SN-1",
            notes: "note",
        });

        const response = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({ serialNumber: null, notes: "" })
            .expect(200);

        expect(response.body.serialNumber).toBeNull();
        expect(response.body.notes).toBeNull();
        expect(response.body.expiresAt).toBe(expiresAt.toISOString());
    });

    it("leaves other warranties untouched", async () => {
        const base = await createBase();
        const first = await createWarranty(base, {
            serialNumber: "FIRST",
            expiresAt: daysFromNow(100),
        });
        const second = await createWarranty(base, {
            serialNumber: "SECOND",
            expiresAt: daysFromNow(200),
        });

        await agent
            .patch(`/api/warranties/${first.id}`)
            .send({ serialNumber: "UPDATED" })
            .expect(200);

        const stored = await prisma.warranty.findUnique({
            where: { id: second.id },
        });
        expect(stored.serialNumber).toBe("SECOND");
        expect(stored.expiresAt.toISOString()).toBe(
            second.expiresAt.toISOString(),
        );
    });

    it("rejects empty, invalid, and over-length updates", async () => {
        const base = await createBase();
        const warranty = await createWarranty(base);

        const empty = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({})
            .expect(400);
        expect(empty.body.error.code).toBe("VALIDATION_ERROR");

        const invalidDate = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({ startDate: "not-a-date" })
            .expect(400);
        expect(invalidDate.body.error.details[0].field).toBe("startDate");

        for (const durationMonths of [-1, 1.5, "abc", 1_201]) {
            const response = await agent
                .patch(`/api/warranties/${warranty.id}`)
                .send({ durationMonths })
                .expect(400);
            expect(response.body.error.details[0].field).toBe(
                "durationMonths",
            );
        }

        const longSerial = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({ serialNumber: "x".repeat(201) })
            .expect(400);
        expect(longSerial.body.error.details[0].field).toBe("serialNumber");

        const longNotes = await agent
            .patch(`/api/warranties/${warranty.id}`)
            .send({ notes: "x".repeat(2_001) })
            .expect(400);
        expect(longNotes.body.error.details[0].field).toBe("notes");
    });

    it("returns standard errors for missing and malformed ids", async () => {
        const missing = await agent
            .patch("/api/warranties/999999")
            .send({ notes: "x" })
            .expect(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const malformed = await agent
            .patch("/api/warranties/not-a-number")
            .send({ notes: "x" })
            .expect(400);
        expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("warranty alerts", () => {
    it("lists only expiring and expired warranties, soonest first", async () => {
        const base = await createBase();
        await createWarranty(base, {
            expiresAt: daysFromNow(10),
            serialNumber: "EXPIRING",
        });
        await createWarranty(base, {
            expiresAt: daysFromNow(-20),
            serialNumber: "EXPIRED",
        });
        await createWarranty(base, {
            expiresAt: daysFromNow(200),
            serialNumber: "ACTIVE",
        });

        const response = await agent
            .get("/api/alerts/warranties")
            .expect(200);

        expect(response.body.total).toBe(2);
        expect(response.body.items.map((item) => item.serialNumber)).toEqual(
            ["EXPIRED", "EXPIRING"],
        );
        expect(response.body.items.map((item) => item.status)).toEqual([
            "EXPIRED",
            "EXPIRING_SOON",
        ]);
        expect(
            response.body.items.every((item) => item.status !== "ACTIVE"),
        ).toBe(true);
    });

    it("supports pagination and filters", async () => {
        const alpha = await createBase({ name: "Alpha", sku: "SKU-A" });
        const beta = await createBase({ name: "Beta", sku: "SKU-B" });
        await createWarranty(alpha, { expiresAt: daysFromNow(-5) });
        await createWarranty(alpha, { expiresAt: daysFromNow(5) });
        await createWarranty(beta, { expiresAt: daysFromNow(10) });
        await createWarranty(beta, { expiresAt: daysFromNow(400) });

        const firstPage = await agent
            .get("/api/alerts/warranties")
            .query({ limit: 1 })
            .expect(200);
        expect(firstPage.body.total).toBe(3);
        expect(firstPage.body.items).toHaveLength(1);

        const byProduct = await agent
            .get("/api/alerts/warranties")
            .query({ productId: alpha.product.id })
            .expect(200);
        expect(byProduct.body.total).toBe(2);

        const byCustomer = await agent
            .get("/api/alerts/warranties")
            .query({ customerId: beta.customer.id })
            .expect(200);
        expect(byCustomer.body.total).toBe(1);
    });

    it("returns an empty alert list when everything is active", async () => {
        const base = await createBase();
        await createWarranty(base, { expiresAt: daysFromNow(200) });

        const response = await agent
            .get("/api/alerts/warranties")
            .expect(200);

        expect(response.body).toEqual({ items: [], total: 0 });
    });
});
