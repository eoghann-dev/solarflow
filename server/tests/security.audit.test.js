import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import session from "express-session";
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

import { ERROR_CODES } from "../src/errors.js";

// Provision a throwaway PostgreSQL database so the security audit exercises the
// real app, session store, and authentication middleware.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_security_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "security-user",
    password: "security-password",
};

const SENSITIVE_KEYS = [
    "password",
    "passwordhash",
    "sessionsecret",
    "databaseurl",
    "secret",
    "stack",
];

let admin;
let app;
let createApp;
let prisma;
let agent;
let adminPasswordHash;
let disposableApps = [];

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function collectSensitiveKeys(value, found = []) {
    if (!value || typeof value !== "object") return found;

    if (Array.isArray(value)) {
        for (const entry of value) collectSensitiveKeys(entry, found);
        return found;
    }

    for (const [key, entry] of Object.entries(value)) {
        const normalizedKey = key.toLowerCase();

        if (SENSITIVE_KEYS.some((sensitive) => normalizedKey.includes(sensitive))) {
            found.push(key);
        }

        collectSensitiveKeys(entry, found);
    }

    return found;
}

function expectStandardError(response, status, code) {
    expect(response.status).toBe(status);
    expect(response.body.error).toBeDefined();
    expect(response.body.error.code).toBe(code);
    expect(ERROR_CODES).toContain(response.body.error.code);
    expect(typeof response.body.error.message).toBe("string");
    expect(Array.isArray(response.body.error.details)).toBe(true);
    expect(response.body.error).not.toHaveProperty("stack");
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

async function createProduct(overrides = {}) {
    const response = await agent.post("/api/products").send({
        name: "Audit Panel",
        sku: `AUDIT-${Date.now()}-${Math.random()}`,
        onHand: 2,
        lowStockThreshold: 1,
        unitCost: "100.00",
        unitPrice: "150.00",
        defaultWarrantyMonths: 12,
        ...overrides,
    });

    expect(response.status).toBe(201);
    return response.body;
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
    ({ app, createApp } = await import("../src/app.js"));

    adminPasswordHash = await bcrypt.hash(credentials.password, 10);

    await prisma.user.create({
        data: {
            username: credentials.username,
            passwordHash: adminPasswordHash,
        },
    });

    agent = request.agent(app);
    await agent.post("/api/auth/login").send(credentials).expect(200);
}, 60000);

beforeEach(async () => {
    await clearBusinessData();
});

afterAll(async () => {
    for (const disposableApp of disposableApps) {
        await disposableApp.locals.sessionStore?.close?.();
    }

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

const protectedRoutes = [
    ["post", "/api/auth/logout"],
    ["get", "/api/auth/me"],
    ["patch", "/api/auth/password", {}],
    ["get", "/api/products"],
    ["post", "/api/products", {}],
    ["get", "/api/products/1"],
    ["patch", "/api/products/1", {}],
    ["delete", "/api/products/1"],
    ["post", "/api/inventory/stock-in", {}],
    ["post", "/api/inventory/adjustments", {}],
    ["get", "/api/inventory/movements"],
    ["get", "/api/inventory/alerts"],
    ["post", "/api/inventory/reservations/allocate", {}],
    ["get", "/api/customers"],
    ["post", "/api/customers", {}],
    ["get", "/api/customers/1"],
    ["patch", "/api/customers/1", {}],
    ["delete", "/api/customers/1"],
    ["get", "/api/quotations"],
    ["post", "/api/quotations", {}],
    ["get", "/api/quotations/1"],
    ["get", "/api/quotations/1/pdf"],
    ["patch", "/api/quotations/1", {}],
    ["post", "/api/quotations/1/approve", {}],
    ["post", "/api/quotations/1/reject"],
    ["post", "/api/quotations/1/convert"],
    ["patch", "/api/quotations/1/validity", {}],
    ["get", "/api/invoices"],
    ["get", "/api/invoices/1"],
    ["get", "/api/invoices/1/pdf"],
    ["post", "/api/invoices/1/approve"],
    ["post", "/api/invoices/1/void", {}],
    ["get", "/api/installations"],
    ["post", "/api/installations", {}],
    ["get", "/api/installations/1"],
    ["patch", "/api/installations/1", {}],
    ["post", "/api/installations/1/release", {}],
    ["post", "/api/installations/1/consume", {}],
    ["post", "/api/installations/1/return", {}],
    ["post", "/api/installations/1/damage", {}],
    ["post", "/api/installations/1/complete"],
    ["post", "/api/installations/1/cancel", {}],
    ["get", "/api/warranties"],
    ["get", "/api/warranties/1"],
    ["patch", "/api/warranties/1", {}],
    ["get", "/api/alerts/warranties"],
    ["get", "/api/dashboard/summary"],
];

describe("route authentication audit", () => {
    it.each(protectedRoutes)(
        "requires a session for %s %s",
        async (method, path, body) => {
            const pendingRequest = request(app)[method](path);
            const response =
                body === undefined
                    ? await pendingRequest
                    : await pendingRequest.send(body);

            expectStandardError(response, 401, "UNAUTHORIZED");
        },
    );

    it("keeps only health and login public", async () => {
        const health = await request(app).get("/api/health");
        expect(health.status).toBe(200);
        expect(health.body).toEqual({ status: "ok" });

        const login = await request(app).post("/api/auth/login").send({
            username: credentials.username,
            password: "wrong-password",
        });
        expectStandardError(login, 401, "UNAUTHORIZED");

        const registration = await request(app)
            .post("/api/auth/register")
            .send({ username: "new-user", password: "new-password" });
        expectStandardError(registration, 404, "NOT_FOUND");

        const unknown = await request(app).get("/api/not-a-route");
        expectStandardError(unknown, 404, "NOT_FOUND");
    });
});

describe("sensitive data exposure audit", () => {
    it("never returns a password hash or configuration secret", async () => {
        const login = await request(app)
            .post("/api/auth/login")
            .send(credentials);
        expect(login.status).toBe(200);
        expect(collectSensitiveKeys(login.body)).toEqual([]);

        const me = await agent.get("/api/auth/me");
        expect(me.status).toBe(200);
        expect(collectSensitiveKeys(me.body)).toEqual([]);

        const body = JSON.stringify([login.body, me.body]);
        expect(body).not.toContain(adminPasswordHash);
        expect(body).not.toContain("passwordHash");

        if (process.env.SESSION_SECRET) {
            expect(body).not.toContain(process.env.SESSION_SECRET);
        }

        if (process.env.DATABASE_URL) {
            expect(body).not.toContain(process.env.DATABASE_URL);
        }
    });

    it("does not leak the hash on an incorrect current password", async () => {
        const response = await agent.patch("/api/auth/password").send({
            currentPassword: "definitely-wrong",
            newPassword: "another-password",
        });

        expectStandardError(response, 401, "UNAUTHORIZED");
        expect(JSON.stringify(response.body)).not.toContain(adminPasswordHash);
    });
});

describe("error contract audit", () => {
    it("returns the standard shape for malformed JSON", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .set("Content-Type", "application/json")
            .send('{"username":');

        expectStandardError(response, 400, "VALIDATION_ERROR");
        expect(response.body.error.message).toBe("Invalid JSON body");
    });

    it("returns the standard shape for an oversized body", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .send({
                username: credentials.username,
                password: "x".repeat(1024 * 1024 + 1024),
            });

        expectStandardError(response, 413, "VALIDATION_ERROR");
        expect(response.body.error.message).toBe("Request body is too large");
    });

    it("returns 400 for invalid identifiers", async () => {
        const routes = [
            ["get", "/api/products/not-an-id"],
            ["get", "/api/customers/0"],
            ["get", "/api/quotations/not-an-id"],
            ["get", "/api/invoices/0"],
            ["get", "/api/installations/not-an-id"],
            ["get", "/api/warranties/0"],
        ];

        for (const [method, path] of routes) {
            const response = await agent[method](path);
            expectStandardError(response, 400, "VALIDATION_ERROR");
        }
    });

    it("returns 404 for missing resources", async () => {
        const routes = [
            ["get", "/api/products/1"],
            ["get", "/api/customers/1"],
            ["get", "/api/quotations/1"],
            ["get", "/api/invoices/1"],
            ["get", "/api/installations/1"],
            ["get", "/api/warranties/1"],
        ];

        for (const [method, path] of routes) {
            const response = await agent[method](path);
            expectStandardError(response, 404, "NOT_FOUND");
        }
    });

    it("returns 409 CONFLICT for a referenced product", async () => {
        const product = await createProduct();

        await agent
            .post("/api/inventory/stock-in")
            .send({ productId: product.id, quantity: 1 })
            .expect(201);

        const response = await agent.delete(`/api/products/${product.id}`);
        expectStandardError(response, 409, "CONFLICT");
    });

    it("returns 409 INVALID_STATE for an impossible stock adjustment", async () => {
        const product = await createProduct({ onHand: 1 });

        const response = await agent
            .post("/api/inventory/adjustments")
            .send({ productId: product.id, delta: -2, reason: "Audit" });

        expectStandardError(response, 409, "INVALID_STATE");
    });
});

describe("server-side validation audit", () => {
    const invalidRequests = [
        ["post", "/api/auth/login", {}],
        ["patch", "/api/auth/password", {}],
        ["post", "/api/products", {}],
        ["post", "/api/products", []],
        ["patch", "/api/products/1", {}],
        ["get", "/api/products?page=abc"],
        ["get", "/api/products?limit=101"],
        ["get", "/api/products?page=999999999999"],
        ["get", "/api/products?lowStock=maybe"],
        ["post", "/api/customers", {}],
        ["patch", "/api/customers/1", {}],
        ["post", "/api/inventory/stock-in", {}],
        ["post", "/api/inventory/adjustments", {}],
        ["get", "/api/inventory/movements?type=BOGUS"],
        ["get", "/api/inventory/movements?from=not-a-date"],
        ["post", "/api/inventory/reservations/allocate", []],
        ["post", "/api/quotations", {}],
        ["patch", "/api/quotations/1", {}],
        ["post", "/api/quotations/1/approve", {}],
        ["patch", "/api/quotations/1/validity", {}],
        ["get", "/api/quotations?status=BOGUS"],
        ["get", "/api/invoices?status=BOGUS"],
        ["get", "/api/invoices?shortage=maybe"],
        ["post", "/api/invoices/1/void", {}],
        ["post", "/api/installations", {}],
        ["patch", "/api/installations/1", {}],
        ["post", "/api/installations/1/release", {}],
        ["post", "/api/installations/1/consume", {}],
        ["post", "/api/installations/1/return", {}],
        [
            "post",
            "/api/installations/1/damage",
            { items: [{ itemId: 1, quantity: 1 }] },
        ],
        ["post", "/api/installations/1/cancel", { reason: 123 }],
        ["patch", "/api/warranties/1", {}],
        ["get", "/api/warranties?status=BOGUS"],
        ["get", "/api/warranties?productId=abc"],
        ["get", "/api/alerts/warranties?customerId=abc"],
        ["get", "/api/dashboard/summary?limit=0"],
        ["get", "/api/dashboard/summary?limit=101"],
        ["get", "/api/dashboard/summary?limit=abc"],
    ];

    it.each(invalidRequests)(
        "rejects malformed input for %s %s",
        async (method, path, body) => {
            const pendingRequest = agent[method](path);
            const response =
                body === undefined
                    ? await pendingRequest
                    : await pendingRequest.send(body);

            expectStandardError(response, 400, "VALIDATION_ERROR");
            expect(response.status).toBeLessThan(500);
        },
    );

    it("rejects malformed pagination without reaching the database", async () => {
        const response = await agent.get("/api/customers?page=2147483647");

        expectStandardError(response, 400, "VALIDATION_ERROR");
        expect(response.body.error.details[0].field).toBe("page");
    });
});

describe("production configuration audit", () => {
    it("keeps the PostgreSQL session store and documented proxy settings", () => {
        const productionApp = createApp({
            config: { ...app.locals.config, isProduction: true },
        });
        disposableApps.push(productionApp);

        expect(productionApp.get("trust proxy")).toBe(1);
        expect(productionApp.get("x-powered-by")).toBe(false);
        expect(productionApp.locals.sessionStore).not.toBeInstanceOf(
            session.MemoryStore,
        );
        expect(typeof productionApp.locals.sessionStore.get).toBe("function");
        expect(typeof productionApp.locals.sessionStore.close).toBe("function");
    });

    it("sets a Secure session cookie and clears it with the same attributes", async () => {
        const productionApp = createApp({
            config: { ...app.locals.config, isProduction: true },
        });
        disposableApps.push(productionApp);

        const login = await request(productionApp)
            .post("/api/auth/login")
            .set("X-Forwarded-Proto", "https")
            .send(credentials);

        expect(login.status).toBe(200);
        const setCookie = (login.headers["set-cookie"] ?? []).find((cookie) =>
            cookie.startsWith("solarflow.sid="),
        );
        expect(setCookie).toBeDefined();
        expect(setCookie).toMatch(/HttpOnly/i);
        expect(setCookie).toMatch(/SameSite=Lax/i);
        expect(setCookie).toMatch(/Secure/i);
        expect(setCookie).toMatch(/Path=\//);

        const cookie = setCookie.split(";")[0];
        const logout = await request(productionApp)
            .post("/api/auth/logout")
            .set("X-Forwarded-Proto", "https")
            .set("Cookie", cookie);

        expect(logout.status).toBe(200);
        const cleared = (logout.headers["set-cookie"] ?? []).find((value) =>
            value.startsWith("solarflow.sid=;"),
        );
        expect(cleared).toBeDefined();
        expect(cleared).toMatch(/HttpOnly/i);
        expect(cleared).toMatch(/SameSite=Lax/i);
        expect(cleared).toMatch(/Secure/i);
        expect(cleared).toMatch(/Path=\//);
    });

    it("allows only the configured origin with credentials", async () => {
        const productionApp = createApp({
            config: { ...app.locals.config, isProduction: true },
        });
        disposableApps.push(productionApp);

        const allowed = await request(productionApp)
            .get("/api/health")
            .set("Origin", productionApp.locals.config.clientOrigin);

        expect(allowed.headers["access-control-allow-origin"]).toBe(
            productionApp.locals.config.clientOrigin,
        );
        expect(allowed.headers["access-control-allow-credentials"]).toBe(
            "true",
        );

        const denied = await request(productionApp)
            .get("/api/health")
            .set("Origin", "https://malicious.example");

        expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    });
});
