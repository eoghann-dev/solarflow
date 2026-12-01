import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import express from "express";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { asyncHandler } from "../src/middlewares/asyncHandler.js";
import {
    createErrorHandler,
    notFoundHandler,
} from "../src/middlewares/errorHandler.js";

// Provision a throwaway PostgreSQL database so the session store and auth
// lookups never touch the development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_app_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "api-user",
    password: "strong-password",
};

let admin;
let app;
let createApp;
let prisma;
let config;
let disposableApps = [];

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function sessionCookie(response) {
    const cookies = response.headers["set-cookie"] ?? [];
    return cookies.find((cookie) => cookie.startsWith("solarflow.sid="));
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

describe("Express application", () => {
    it("returns 200 JSON from GET /api/health", async () => {
        const response = await request(app).get("/api/health");

        expect(response.status).toBe(200);
        expect(response.type).toMatch(/json/);
        expect(response.body).toEqual({ status: "ok" });
    });

    it("returns the standard error shape for unknown routes", async () => {
        const response = await request(app).get("/api/does-not-exist");

        expect(response.status).toBe(404);
        expect(response.body).toEqual({
            error: {
                code: "NOT_FOUND",
                message: expect.stringContaining("not found"),
                details: [],
            },
        });
    });

    it("turns malformed JSON into a validation error", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .set("Content-Type", "application/json")
            .send('{"username":');

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
            error: {
                code: "VALIDATION_ERROR",
                message: "Invalid JSON body",
                details: [],
            },
        });
    });

    it("allows only the configured client origin with credentials", async () => {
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
    });

    it("sets a session cookie with the documented attributes", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .send(credentials);

        expect(response.status).toBe(200);
        expect(response.body.user).toMatchObject({
            username: credentials.username,
        });
        expect(response.body.user).not.toHaveProperty("passwordHash");

        const cookie = sessionCookie(response);
        expect(cookie).toBeDefined();
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/SameSite=Lax/i);
        expect(cookie).toMatch(/Path=\//);
        expect(cookie).not.toMatch(/Secure/i);
    });

    it("marks the session cookie Secure in production over HTTPS", async () => {
        const productionApp = createApp({
            config: { ...config, isProduction: true },
        });
        disposableApps.push(productionApp);

        const response = await request(productionApp)
            .post("/api/auth/login")
            .set("X-Forwarded-Proto", "https")
            .send(credentials);

        expect(response.status).toBe(200);
        expect(sessionCookie(response)).toMatch(/Secure/i);
    });

    it("persists sessions in PostgreSQL across app instances", async () => {
        const firstApp = createApp();
        const secondApp = createApp();
        disposableApps.push(firstApp, secondApp);

        const login = await request(firstApp)
            .post("/api/auth/login")
            .send(credentials);

        expect(login.status).toBe(200);
        const cookie = sessionCookie(login);
        expect(cookie).toBeDefined();

        const storedSessions = await prisma.$queryRaw`
            SELECT sid FROM "session"
        `;
        expect(storedSessions.length).toBeGreaterThan(0);

        const me = await request(secondApp)
            .get("/api/auth/me")
            .set("Cookie", cookie);

        expect(me.status).toBe(200);
        expect(me.body.user).toMatchObject({
            username: credentials.username,
        });
        expect(me.body.user).not.toHaveProperty("passwordHash");
    });
});

describe("error middleware", () => {
    it("returns a generic 500 in production without leaking details", async () => {
        const errorApp = express();
        errorApp.get(
            "/boom",
            asyncHandler(async () => {
                throw new Error("sensitive database detail");
            }),
        );
        errorApp.use(notFoundHandler);
        errorApp.use(
            createErrorHandler({
                isProduction: true,
                logger: { error: () => {} },
            }),
        );

        const response = await request(errorApp).get("/boom");

        expect(response.status).toBe(500);
        expect(response.body).toEqual({
            error: {
                code: "INTERNAL_ERROR",
                message: "Internal server error",
                details: [],
            },
        });
        expect(JSON.stringify(response.body)).not.toContain(
            "sensitive database detail",
        );
        expect(response.body.error).not.toHaveProperty("stack");
    });
});
