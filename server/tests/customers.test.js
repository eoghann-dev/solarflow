import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so customer tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_customers_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "customers-user",
    password: "customers-password",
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

describe("customer route authentication", () => {
    it("requires a session for every customer endpoint", async () => {
        const responses = await Promise.all([
            request(app).get("/api/customers"),
            request(app).post("/api/customers").send(customerPayload()),
            request(app).get("/api/customers/1"),
            request(app).patch("/api/customers/1").send({ name: "Updated" }),
            request(app).delete("/api/customers/1"),
        ]);

        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.body.error.code).toBe("UNAUTHORIZED");
        }
    });
});

describe("POST /api/customers", () => {
    it("creates a customer and trims input", async () => {
        const response = await agent.post("/api/customers").send(
            customerPayload({
                name: "  Ada Solar  ",
                email: "  ada@example.com  ",
                phone: "  +63 917 555 0100  ",
                address: "  12 Sunrise Road, Manila  ",
            }),
        );

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            id: expect.any(Number),
            name: "Ada Solar",
            email: "ada@example.com",
            phone: "+63 917 555 0100",
            address: "12 Sunrise Road, Manila",
            quotationCount: 0,
            invoiceCount: 0,
            installationCount: 0,
        });

        const stored = await prisma.customer.findUniqueOrThrow({
            where: { id: response.body.id },
        });

        expect(stored).toMatchObject({
            name: "Ada Solar",
            email: "ada@example.com",
            phone: "+63 917 555 0100",
            address: "12 Sunrise Road, Manila",
        });
    });

    it("accepts a customer without optional contact details", async () => {
        const response = await agent.post("/api/customers").send({
            name: "Walk-in Customer",
            address: "Counter sale",
        });

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            email: null,
            phone: null,
        });
    });

    it.each([
        ["missing name", { ...customerPayload(), name: undefined }, "name"],
        ["blank name", { ...customerPayload(), name: "   " }, "name"],
        [
            "missing address",
            { ...customerPayload(), address: undefined },
            "address",
        ],
        ["blank address", { ...customerPayload(), address: "   " }, "address"],
        ["invalid email", { ...customerPayload(), email: "ada@" }, "email"],
        [
            "overlong phone",
            { ...customerPayload(), phone: "1".repeat(51) },
            "phone",
        ],
    ])(
        "rejects %s with a standard validation error",
        async (_label, payload, field) => {
            const response = await agent.post("/api/customers").send(payload);

            expect(response.status).toBe(400);
            expect(response.body.error).toMatchObject({
                code: "VALIDATION_ERROR",
                details: [expect.objectContaining({ field })],
            });
            expect(await prisma.customer.count()).toBe(0);
        },
    );
});

describe("GET /api/customers", () => {
    it("lists customers with quotation and installation counts", async () => {
        const ada = await createCustomer({ name: "Ada Solar" });
        const grace = await createCustomer({
            name: "Grace Power",
            email: "grace@example.com",
            phone: "+63 917 555 0199",
            address: "4 Wind Lane",
        });

        await prisma.quotation.create({
            data: { number: "QT-2026-0001", customerId: ada.id },
        });
        await prisma.quotation.create({
            data: { number: "QT-2026-0002", customerId: ada.id },
        });
        await prisma.installation.create({
            data: { number: "INS-0001", customerId: ada.id },
        });
        await prisma.invoice.create({
            data: { number: "INV-2026-0001", customerId: grace.id },
        });

        const response = await agent.get("/api/customers");

        expect(response.status).toBe(200);
        expect(response.body.total).toBe(2);

        const listedAda = response.body.items.find(
            (item) => item.id === ada.id,
        );
        expect(listedAda).toMatchObject({
            name: "Ada Solar",
            quotationCount: 2,
            invoiceCount: 0,
            installationCount: 1,
        });

        const listedGrace = response.body.items.find(
            (item) => item.id === grace.id,
        );
        expect(listedGrace).toMatchObject({
            name: "Grace Power",
            quotationCount: 0,
            invoiceCount: 1,
            installationCount: 0,
        });
    });

    it("searches by name, email, and phone", async () => {
        const ada = await createCustomer({ name: "Ada Solar" });
        await createCustomer({
            name: "Grace Power",
            email: "grace@example.com",
            phone: "+63 917 555 0199",
            address: "4 Wind Lane",
        });

        for (const term of ["ada", "ADA@EXAMPLE", "555 0100"]) {
            const response = await agent.get(
                `/api/customers?search=${encodeURIComponent(term)}`,
            );

            expect(response.status).toBe(200);
            expect(response.body.total).toBe(1);
            expect(response.body.items[0].id).toBe(ada.id);
        }

        const noMatch = await agent.get("/api/customers?search=nobody");
        expect(noMatch.status).toBe(200);
        expect(noMatch.body).toEqual({ items: [], total: 0 });
    });

    it("paginates with a default of 20 and a maximum of 100", async () => {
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

        const secondPage = await agent.get(
            "/api/customers?page=2&limit=10",
        );

        expect(secondPage.status).toBe(200);
        expect(secondPage.body.total).toBe(25);
        expect(secondPage.body.items).toHaveLength(10);

        const tooLarge = await agent.get("/api/customers?limit=101");

        expect(tooLarge.status).toBe(400);
        expect(tooLarge.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "limit must not exceed 100",
        });
    });
});

describe("GET /api/customers/:id", () => {
    it("returns related documents and counts", async () => {
        const customer = await createCustomer();

        const quotation = await prisma.quotation.create({
            data: { number: "QT-2026-0001", customerId: customer.id },
        });
        const invoice = await prisma.invoice.create({
            data: { number: "INV-2026-0001", customerId: customer.id },
        });
        await prisma.installation.create({
            data: { number: "INS-0001", customerId: customer.id },
        });

        const response = await agent.get(`/api/customers/${customer.id}`);

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: customer.id,
            name: "Ada Solar",
            quotationCount: 1,
            invoiceCount: 1,
            installationCount: 1,
        });
        expect(response.body.quotations).toEqual([
            expect.objectContaining({
                id: quotation.id,
                number: "QT-2026-0001",
                status: "DRAFT",
            }),
        ]);
        expect(response.body.invoices).toEqual([
            expect.objectContaining({
                id: invoice.id,
                number: "INV-2026-0001",
                status: "PENDING",
            }),
        ]);
        expect(response.body.installations).toEqual([
            expect.objectContaining({
                number: "INS-0001",
                status: "PENDING",
            }),
        ]);
    });

    it("returns 404 for an unknown customer and 400 for an invalid id", async () => {
        const missing = await agent.get("/api/customers/999999");
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");

        const invalid = await agent.get("/api/customers/not-a-number");
        expect(invalid.status).toBe(400);
        expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    });
});

describe("PATCH /api/customers/:id", () => {
    it("updates contact details and address", async () => {
        const customer = await createCustomer();

        const response = await agent
            .patch(`/api/customers/${customer.id}`)
            .send({
                name: "Ada Renewable",
                email: "ada.renewable@example.com",
                phone: null,
                address: "99 Sunrise Avenue, Manila",
            });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
            id: customer.id,
            name: "Ada Renewable",
            email: "ada.renewable@example.com",
            phone: null,
            address: "99 Sunrise Avenue, Manila",
        });

        const stored = await prisma.customer.findUniqueOrThrow({
            where: { id: customer.id },
        });
        expect(stored.name).toBe("Ada Renewable");
        expect(stored.phone).toBeNull();
    });

    it("rejects empty updates, invalid values, and unknown customers", async () => {
        const customer = await createCustomer();

        const empty = await agent
            .patch(`/api/customers/${customer.id}`)
            .send({});
        expect(empty.status).toBe(400);
        expect(empty.body.error.code).toBe("VALIDATION_ERROR");

        const invalid = await agent
            .patch(`/api/customers/${customer.id}`)
            .send({ email: "nope" });
        expect(invalid.status).toBe(400);
        expect(invalid.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field: "email" })],
        });

        const missing = await agent
            .patch("/api/customers/999999")
            .send({ name: "Missing" });
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe("NOT_FOUND");
    });
});

describe("DELETE /api/customers/:id", () => {
    it("deletes an unreferenced customer", async () => {
        const customer = await createCustomer();

        const response = await agent.delete(
            `/api/customers/${customer.id}`,
        );

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ message: "Customer deleted" });
        expect(
            await prisma.customer.findUnique({
                where: { id: customer.id },
            }),
        ).toBeNull();
    });

    it.each([
        [
            "quotation",
            (customerId) =>
                prisma.quotation.create({
                    data: { number: "QT-2026-0001", customerId },
                }),
        ],
        [
            "invoice",
            (customerId) =>
                prisma.invoice.create({
                    data: { number: "INV-2026-0001", customerId },
                }),
        ],
        [
            "installation",
            (customerId) =>
                prisma.installation.create({
                    data: { number: "INS-0001", customerId },
                }),
        ],
    ])(
        "returns 409 when the customer is referenced by a %s",
        async (_label, createReference) => {
            const customer = await createCustomer();
            await createReference(customer.id);

            const response = await agent.delete(
                `/api/customers/${customer.id}`,
            );

            expect(response.status).toBe(409);
            expect(response.body.error).toMatchObject({
                code: "CONFLICT",
                message:
                    "Customer is referenced by existing records and cannot be deleted",
            });
            expect(
                await prisma.customer.findUnique({
                    where: { id: customer.id },
                }),
            ).not.toBeNull();
        },
    );

    it("returns 404 for an unknown customer", async () => {
        const response = await agent.delete("/api/customers/999999");

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
    });
});
