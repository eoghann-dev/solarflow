import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Provision a throwaway database so the seed is exercised against real
// PostgreSQL without touching the development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_seed_test_${process.pid}_${Date.now()}`;

let admin;
let prisma;
let seedAdmin;

function adminConnectionString() {
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = "/postgres";
    return url.toString();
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
    ({ seedAdmin } = await import("../scripts/seed-admin.js"));
}, 60000);

afterAll(async () => {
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

describe("admin seed integration", () => {
    it("creates exactly one admin on an empty database", async () => {
        const result = await seedAdmin({
            username: "admin",
            password: "strong-password",
            client: prisma,
            log: () => {},
        });

        expect(result.status).toBe("created");
        expect(result.user).not.toHaveProperty("passwordHash");
        expect(await prisma.user.count()).toBe(1);

        const storedUser = await prisma.user.findUniqueOrThrow({
            where: { username: "admin" },
        });
        await expect(
            bcrypt.compare("strong-password", storedUser.passwordHash),
        ).resolves.toBe(true);
    });

    it("does not create a duplicate or change the password on rerun", async () => {
        const before = await prisma.user.findUniqueOrThrow({
            where: { username: "admin" },
        });

        const result = await seedAdmin({
            username: "admin",
            password: "different-password",
            client: prisma,
            log: () => {},
        });

        expect(result.status).toBe("skipped");
        expect(await prisma.user.count()).toBe(1);

        const after = await prisma.user.findUniqueOrThrow({
            where: { username: "admin" },
        });
        expect(after.passwordHash).toBe(before.passwordHash);
        await expect(
            bcrypt.compare("strong-password", after.passwordHash),
        ).resolves.toBe(true);
        await expect(
            bcrypt.compare("different-password", after.passwordHash),
        ).resolves.toBe(false);
    });

    it("rejects invalid credentials without inserting a user", async () => {
        await expect(
            seedAdmin({
                username: "admin",
                password: "short",
                client: prisma,
                log: () => {},
            }),
        ).rejects.toThrow("Password must be at least 8 characters");

        expect(await prisma.user.count()).toBe(1);
    });
});
