import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import express from "express";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createErrorHandler } from "../src/middlewares/errorHandler.js";

// Provision a throwaway PostgreSQL database so the audit never touches the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_security_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "security-user",
    password: "security-password",
};

const protectedRoutes = [
    ["post", "/api/auth/logout"],
    ["get", "/api/auth/me"],
    ["patch", "/api/auth/password"],
    ["get", "/api/products"],
    ["post", "/api/products"],
    ["get", "/api/products/1"],
    ["patch", "/api/products/1"],
    ["delete", "/api/products/1"],
    ["post", "/api/inventory/stock-in"],
    ["post", "/api/inventory/adjustments"],
    ["get", "/api/inventory/movements"],
    ["get", "/api/inventory/alerts"],
    ["post", "/api/inventory/reservations/allocate"],
    ["get", "/api/customers"],
    ["post", "/api/customers"],
    ["get", "/api/customers/1"],
    ["patch", "/api/customers/1"],
    ["delete", "/api/customers/1"],
    ["get", "/api/quotations"],
    ["post", "/api/quotations"],
    ["get", "/api/quotations/1"],
    ["get", "/api/quotations/1/pdf"],
    ["patch", "/api/quotations/1"],
    ["post", "/api/quotations/1/approve"],
    ["post", "/api/quotations/1/reject"],
    ["post", "/api/quotations/1/convert"],
    ["patch", "/api/quotations/1/validity"],
    ["get", "/api/invoices"],
    ["get", "/api/invoices/1"],
    ["get", "/api/invoices/1/pdf"],
    ["post", "/api/invoices/1/approve"],
    ["post", "/api/invoices/1/void"],
    ["get", "/api/installations"],
    ["post", "/api/installations"],
    ["get", "/api/installations/1"],
    ["patch", "/api/installations/1"],
    ["post", "/api/installations/1/release"],
    ["post", "/api/installations/1/consume"],
    ["post", "/api/installations/1/return"],
    ["post", "/api/installations/1/damage"],
    ["post", "/api/installations/1/complete"],
    ["post", "/api/installations/1/cancel"],
    ["get", "/api/warranties"],
    ["get", "/api/warranties/1"],
    ["patch", "/api/warranties/1"],
    ["get", "/api/alerts/warranties"],
    ["get", "/api/dashboard/summary"],
];

// Each case must be rejected before any write reaches the database.
const invalidRequests = [
    ["post", "/api/products", []],
    ["post", "/api/products", {}],
    ["post", "/api/products", null],
    ["patch", "/api/products/abc", {}],
    ["delete", "/api/products/abc"],
    ["get", "/api/products?limit=101"],
    ["get", "/api/products?page=0"],
    ["get", "/api/products?lowStock=maybe"],
    ["get", "/api/products?search=a&search=b"],
    ["post", "/api/inventory/stock-in", {}],
    ["post", "/api/inventory/adjustments", { productId: 1, delta: 0, reason: "x" }],
    ["post", "/api/inventory/adjustments", { productId: 1, delta: 1 }],
    ["get", "/api/inventory/movements?type=BOGUS"],
    ["get", "/api/inventory/movements?from=not-a-date"],
    ["get", "/api/inventory/movements?limit=0"],
    ["post", "/api/inventory/reservations/allocate", { productIds: ["x"] }],
    ["post", "/api/customers", {}],
    ["post", "/api/customers", { name: "x", address: "y", email: "bad" }],
    ["patch", "/api/customers/abc", {}],
    ["get", "/api/customers?page=0"],
    ["post", "/api/quotations", {}],
    ["post", "/api/quotations", { customerId: 1, items: [] }],
    ["patch", "/api/quotations/abc", {}],
    ["post", "/api/quotations/abc/approve", {}],
    ["post", "/api/quotations/1/approve", {}],
    ["patch", "/api/quotations/1/validity", {}],
    ["post", "/api/quotations/abc/convert"],
    ["get", "/api/quotations?status=BOGUS"],
    ["post", "/api/invoices/abc/approve"],
    ["post", "/api/invoices/1/void", {}],
    ["get", "/api/invoices?shortage=maybe"],
    ["get", "/api/invoices?status=BOGUS"],
    ["post", "/api/installations", {}],
    ["post", "/api/installations", { customerId: 1, items: [] }],
    ["patch", "/api/installations/abc", {}],
    ["post", "/api/installations/abc/release", {}],
    ["post", "/api/installations/1/release", { items: [] }],
    ["post", "/api/installations/1/damage", { items: [{ itemId: 1, quantity: 1 }] }],
    ["get", "/api/installations?status=BOGUS"],
    ["get", "/api/installations?customerId=abc"],
    ["patch", "/api/warranties/abc", {}],
    ["patch", "/api/warranties/1", {}],
    ["patch", "/api/warranties/1", { durationMonths: -1 }],
    ["get", "/api/warranties?status=BOGUS"],
    ["get", "/api/warranties?productId=abc"],
    ["get", "/api/dashboard/summary?limit=0"],
    ["get", "/api/dashboard/summary?limit=abc"],
    ["post", "/api/auth/login", {}],
];

let admin;
let app;
let createApp;
let prisma;
let config;
let sessionCookieValue;
const disposableApps = [];

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function sessionCookie(response) {
    const cookies = response.headers["set-cookie"] ?? [];
    return cookies.find((cookie) => cookie.startsWith("solarflow.sid="));
}

function expectErrorShape(response, status, code) {
    expect(response.status).toBe(status);
    expect(response.type).toMatch(/json/);
    expect(response.body).toEqual({
        error: {
            code,
            message: expect.any(String),
            details: expect.any(Array),
        },
    });
    expect(response.body.error.message.length).toBeGreaterThan(0);
    expect(response.body.error).not.toHaveProperty("stack");
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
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
    config = app.locals.config;

    await prisma.user.create({
        data: {
            username: credentials.username,
            passwordHash: await bcrypt.hash(credentials.password, 10),
        },
    });

    const login = await request(app).post("/api/auth/login").send(credentials);
    expect(login.status).toBe(200);
    sessionCookieValue = sessionCookie(login);
}, 60000);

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

describe("authentication coverage", () => {
    it("rejects every protected API route without a session", async () => {
        for (const [method, path] of protectedRoutes) {
            const response = await request(app)[method](path);
            expectErrorShape(response, 401, "UNAUTHORIZED");
        }
    });

    it("keeps login public and exposes no registration route", async () => {
        const badLogin = await request(app)
            .post("/api/auth/login")
            .send({ username: credentials.username, password: "wrong-password" });
        expectErrorShape(badLogin, 401, "UNAUTHORIZED");

        const registration = await request(app)
            .post("/api/auth/register")
            .send({ username: "new-user", password: "new-password" });
        expectErrorShape(registration, 404, "NOT_FOUND");

        const health = await request(app).get("/api/health");
        expect(health.status).toBe(200);
        expect(health.body).toEqual({ status: "ok" });
    });

    it("returns safe user objects without password hashes", async () => {
        const me = await request(app)
            .get("/api/auth/me")
            .set("Cookie", sessionCookieValue);

        expect(me.status).toBe(200);
        expect(me.body.user.username).toBe(credentials.username);
        expect(me.body.user).not.toHaveProperty("passwordHash");
        expect(JSON.stringify(me.body)).not.toContain("passwordHash");

        const login = await request(app)
            .post("/api/auth/login")
            .send(credentials);

        expect(login.status).toBe(200);
        expect(login.body.user).not.toHaveProperty("passwordHash");
        expect(JSON.stringify(login.body)).not.toContain("passwordHash");
    });
});

describe("input validation", () => {
    it("rejects malformed input on every write and filter path", async () => {
        for (const [method, path, body] of invalidRequests) {
            let req = request(app)
                [method](path)
                .set("Cookie", sessionCookieValue);

            if (body !== undefined) {
                req = req.send(body);
            }

            const response = await req;
            expectErrorShape(response, 400, "VALIDATION_ERROR");
        }
    });

    it("does not echo submitted sensitive values in error responses", async () => {
        const secret = "audit-secret-value-9f83";

        const productResponse = await request(app)
            .post("/api/products")
            .set("Cookie", sessionCookieValue)
            .send({ name: secret });

        expectErrorShape(productResponse, 400, "VALIDATION_ERROR");
        expect(JSON.stringify(productResponse.body)).not.toContain(secret);

        const loginResponse = await request(app)
            .post("/api/auth/login")
            .send({ username: credentials.username, password: secret });

        expectErrorShape(loginResponse, 401, "UNAUTHORIZED");
        expect(JSON.stringify(loginResponse.body)).not.toContain(secret);
    });
});

describe("error contract", () => {
    it("returns documented not-found and immutable-resource responses", async () => {
        const missingPaths = [
            "/api/customers/999999",
            "/api/products/999999",
            "/api/quotations/999999",
            "/api/invoices/999999",
            "/api/installations/999999",
            "/api/warranties/999999",
        ];

        for (const path of missingPaths) {
            const response = await request(app)
                .get(path)
                .set("Cookie", sessionCookieValue);
            expectErrorShape(response, 404, "NOT_FOUND");
        }

        for (const method of ["patch", "delete"]) {
            const response = await request(app)
                [method]("/api/invoices/1")
                .set("Cookie", sessionCookieValue)
                .send({});
            expectErrorShape(response, 404, "NOT_FOUND");
        }

        const unknownRoute = await request(app)
            .get("/api/does-not-exist")
            .set("Cookie", sessionCookieValue);
        expectErrorShape(unknownRoute, 404, "NOT_FOUND");

        const wrongMethod = await request(app)
            .put("/api/products/1")
            .set("Cookie", sessionCookieValue);
        expectErrorShape(wrongMethod, 404, "NOT_FOUND");
    });

    it("turns malformed JSON into a validation error", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .set("Content-Type", "application/json")
            .send('{"username":');

        expectErrorShape(response, 400, "VALIDATION_ERROR");
        expect(response.body.error.message).toBe("Invalid JSON body");
    });

    it("logs only safe error fields for unexpected failures", async () => {
        const logs = [];
        const logger = {
            error: (...args) => logs.push(args),
        };
        const errorApp = express();

        errorApp.get("/boom", () => {
            const error = new Error("database unavailable");
            error.body = { password: "log-secret-value" };
            error.meta = { token: "log-secret-value" };
            throw error;
        });

        errorApp.use(createErrorHandler({ isProduction: true, logger }));

        const response = await request(errorApp).get("/boom");

        expectErrorShape(response, 500, "INTERNAL_ERROR");
        expect(response.body.error.message).toBe("Internal server error");

        const serializedLogs = JSON.stringify(logs);
        expect(serializedLogs).toContain("database unavailable");
        expect(serializedLogs).not.toContain("log-secret-value");
    });
});

describe("production configuration", () => {
    it("uses the configured proxy, CORS, and secure session settings", async () => {
        expect(app.get("trust proxy")).toBe(1);
        expect(app.locals.sessionStore.constructor.name).toBe("PGStore");

        const allowed = await request(app)
            .get("/api/health")
            .set("Origin", config.clientOrigin);

        expect(allowed.headers["access-control-allow-origin"]).toBe(
            config.clientOrigin,
        );
        expect(allowed.headers["access-control-allow-credentials"]).toBe(
            "true",
        );

        const denied = await request(app)
            .get("/api/health")
            .set("Origin", "http://malicious.example");

        expect(denied.headers["access-control-allow-origin"]).toBeUndefined();

        const productionApp = createApp({
            config: { ...config, isProduction: true },
        });
        disposableApps.push(productionApp);

        expect(productionApp.get("trust proxy")).toBe(1);

        const login = await request(productionApp)
            .post("/api/auth/login")
            .set("X-Forwarded-Proto", "https")
            .send(credentials);

        expect(login.status).toBe(200);

        const cookie = sessionCookie(login);
        expect(cookie).toBeDefined();
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/SameSite=Lax/i);
        expect(cookie).toMatch(/Secure/i);
        expect(cookie).toMatch(/Path=\//);
    });
});
