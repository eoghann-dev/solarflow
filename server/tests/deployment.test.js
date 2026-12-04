import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import net from "node:net";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runDeploymentSmoke } from "../scripts/deployment-smoke.js";

// T42 proves the release sequence and a production-like process start.
// A disposable PostgreSQL database receives `prisma migrate deploy` twice and
// the idempotent admin seed twice, then the real Node entry point starts with
// NODE_ENV=production. The deployment smoke script drives health, auth, a
// customer CRUD round trip, and logout over HTTP.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_deployment_${process.pid}_${Date.now()}`;

const credentials = {
    username: "deployment-admin",
    password: "deployment-admin-password",
};

const clientOrigin = "https://solarflow-client.onrender.com";

let admin;
let targetDatabase;
let databaseUrl;
let deploymentEnv;
let firstPasswordHash;
let secondPasswordHash;
let serverProcess;
let serverOutput = "";
let baseUrl;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
}

function delay(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function getFreePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();

        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });
}

function runMigration(databaseUrlValue) {
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
        cwd: serverDirectory,
        env: { ...deploymentEnv, DATABASE_URL: databaseUrlValue },
        stdio: "pipe",
    });
}

function runSeed(databaseUrlValue) {
    execFileSync(process.execPath, ["scripts/seed-admin.js"], {
        cwd: serverDirectory,
        env: {
            ...deploymentEnv,
            DATABASE_URL: databaseUrlValue,
            ADMIN_USERNAME: credentials.username,
            ADMIN_PASSWORD: credentials.password,
        },
        stdio: "pipe",
    });
}

async function readPasswordHash() {
    const result = await targetDatabase.query(
        `SELECT "passwordHash" FROM "User" WHERE username = $1`,
        [credentials.username],
    );

    return result.rows[0]?.passwordHash;
}

async function waitForHealth(url) {
    const deadline = Date.now() + 30_000;

    while (Date.now() < deadline) {
        if (serverProcess.exitCode !== null) {
            throw new Error(
                `Production server exited with code ${serverProcess.exitCode}.\n${serverOutput}`,
            );
        }

        try {
            const response = await fetch(`${url}/api/health`);

            if (response.ok) {
                return;
            }
        } catch {
            // The listener may not be ready yet.
        }

        await delay(200);
    }

    throw new Error(`Production server did not become healthy.\n${serverOutput}`);
}

beforeAll(async () => {
    admin = new Client({ connectionString: adminConnectionString() });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);

    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${databaseName}`;
    databaseUrl = url.toString();

    deploymentEnv = {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: "deployment-test-session-secret-rotate-me",
        ADMIN_USERNAME: credentials.username,
        ADMIN_PASSWORD: credentials.password,
        CLIENT_ORIGIN: clientOrigin,
        WARRANTY_ALERT_DAYS: "30",
    };

    // The release command must be repeatable on every deploy.
    runMigration(databaseUrl);
    runMigration(databaseUrl);

    targetDatabase = new Client({ connectionString: databaseUrl });
    await targetDatabase.connect();

    runSeed(databaseUrl);
    firstPasswordHash = await readPasswordHash();

    // Re-running the seed must not create a duplicate or rewrite the password.
    runSeed(databaseUrl);
    secondPasswordHash = await readPasswordHash();

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;

    serverProcess = spawn(process.execPath, ["src/index.js"], {
        cwd: serverDirectory,
        env: { ...deploymentEnv, PORT: String(port) },
        stdio: ["ignore", "pipe", "pipe"],
    });

    serverProcess.stdout.on("data", (chunk) => {
        serverOutput += chunk.toString();
    });
    serverProcess.stderr.on("data", (chunk) => {
        serverOutput += chunk.toString();
    });

    await waitForHealth(baseUrl);
}, 120_000);

afterAll(async () => {
    if (serverProcess && serverProcess.exitCode === null) {
        serverProcess.kill("SIGTERM");
        await Promise.race([once(serverProcess, "exit"), delay(10_000)]);

        if (serverProcess.exitCode === null) {
            serverProcess.kill("SIGKILL");
            await Promise.race([once(serverProcess, "exit"), delay(5_000)]);
        }
    }

    await targetDatabase?.end();

    if (admin) {
        await admin.query(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
            [databaseName],
        );
        await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
        await admin.end();
    }
});

describe("T42 deployment configuration and runbook", () => {
    it("applies migrations and seeds the admin idempotently", async () => {
        const migrations = await targetDatabase.query(
            `SELECT "migration_name", "finished_at", "rolled_back_at"
             FROM "_prisma_migrations"`,
        );

        expect(migrations.rows.length).toBeGreaterThan(0);
        expect(
            migrations.rows.every(
                (row) => row.finished_at && !row.rolled_back_at,
            ),
        ).toBe(true);

        const users = await targetDatabase.query(
            `SELECT COUNT(*)::int AS count FROM "User" WHERE username = $1`,
            [credentials.username],
        );

        expect(users.rows[0].count).toBe(1);
        expect(firstPasswordHash).toBeDefined();
        expect(secondPasswordHash).toBe(firstPasswordHash);
        await expect(
            bcrypt.compare(credentials.password, firstPasswordHash),
        ).resolves.toBe(true);
    });

    it("starts a production-like server and passes the deployment smoke test", async () => {
        const result = await runDeploymentSmoke({
            baseUrl,
            username: credentials.username,
            password: credentials.password,
            forwardedProto: "https",
        });

        expect(result.checks.length).toBeGreaterThanOrEqual(10);
        expect(result.loginSetCookie).toMatch(/HttpOnly/i);
        expect(result.loginSetCookie).toMatch(/SameSite=Lax/i);
        expect(result.loginSetCookie).toMatch(/Secure/i);
        expect(result.loginSetCookie).toMatch(/Path=\//);
        expect(result.logoutSetCookie).toMatch(/solarflow\.sid=/);

        const allowed = await fetch(`${baseUrl}/api/health`, {
            headers: { Origin: clientOrigin },
        });
        expect(allowed.headers.get("access-control-allow-origin")).toBe(
            clientOrigin,
        );
        expect(
            allowed.headers.get("access-control-allow-credentials"),
        ).toBe("true");

        const denied = await fetch(`${baseUrl}/api/health`, {
            headers: { Origin: "https://malicious.example" },
        });
        expect(denied.headers.get("access-control-allow-origin")).toBeNull();

        expect(serverOutput).toContain("production");
    }, 60_000);
});
