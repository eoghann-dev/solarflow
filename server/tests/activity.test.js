import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Each run provisions a throwaway PostgreSQL database so activity tests never
// touch the development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_activity_test_${process.pid}_${Date.now()}`;

let admin;
let prisma;
let activityService;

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
    activityService = await import(
        "../src/modules/activity/activity.service.js"
    );
}, 60000);

beforeEach(async () => {
    await prisma.activity.deleteMany();
});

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

describe("activityService.record integration", () => {
    it("persists an event inside an existing transaction", async () => {
        const activity = await prisma.$transaction((tx) =>
            activityService.record(tx, {
                type: "INVOICE_ISSUED",
                entityType: "Invoice",
                entityId: 7,
                summary: "Invoice INV-2026-0007 issued",
                metadata: { number: "INV-2026-0007", itemCount: 2 },
            }),
        );

        const stored = await prisma.activity.findUniqueOrThrow({
            where: { id: activity.id },
        });

        expect(stored).toMatchObject({
            type: "INVOICE_ISSUED",
            entityType: "Invoice",
            entityId: 7,
            summary: "Invoice INV-2026-0007 issued",
            metadata: { number: "INV-2026-0007", itemCount: 2 },
        });
    });

    it("leaves no activity row when the surrounding transaction fails", async () => {
        await expect(
            prisma.$transaction(async (tx) => {
                await activityService.record(tx, {
                    type: "INSTALLATION_COMPLETED",
                    entityType: "Installation",
                    entityId: 3,
                    summary: "Installation INS-0003 completed",
                });

                throw new Error("force rollback");
            }),
        ).rejects.toThrow("force rollback");

        await expect(prisma.activity.count()).resolves.toBe(0);
    });

    it("does not modify earlier activity rows", async () => {
        const original = await prisma.activity.create({
            data: {
                type: "INVENTORY_RECEIPT",
                entityType: "Product",
                entityId: 1,
                summary: "Received stock",
                metadata: { quantity: 5 },
            },
        });

        await prisma.$transaction((tx) =>
            activityService.record(tx, {
                type: "INVENTORY_RESERVATION",
                entityType: "Product",
                entityId: 1,
                summary: "Reserved stock",
            }),
        );

        const after = await prisma.activity.findUniqueOrThrow({
            where: { id: original.id },
        });

        expect(after).toEqual(original);
        await expect(prisma.activity.count()).resolves.toBe(2);
    });
});

describe("activityService.list integration", () => {
    it("returns rows newest-first with a stable id tie-breaker", async () => {
        const oldest = await prisma.activity.create({
            data: {
                type: "QUOTATION_CREATED",
                summary: "Oldest",
                createdAt: new Date("2026-01-01T00:00:00Z"),
            },
        });
        const middle = await prisma.activity.create({
            data: {
                type: "QUOTATION_APPROVED",
                summary: "Middle",
                createdAt: new Date("2026-02-01T00:00:00Z"),
            },
        });
        const newestFirst = await prisma.activity.create({
            data: {
                type: "INVOICE_ISSUED",
                summary: "Newest A",
                createdAt: new Date("2026-03-01T00:00:00Z"),
            },
        });
        const newestSecond = await prisma.activity.create({
            data: {
                type: "INVOICE_VOIDED",
                summary: "Newest B",
                createdAt: new Date("2026-03-01T00:00:00Z"),
            },
        });

        const rows = await activityService.list(10);

        expect(rows.map((row) => row.id)).toEqual([
            newestSecond.id,
            newestFirst.id,
            middle.id,
            oldest.id,
        ]);
    });

    it("pages backwards using the last seen id", async () => {
        const rows = await Promise.all(
            ["first", "second", "third", "fourth"].map((summary, index) =>
                prisma.activity.create({
                    data: {
                        type: "INVENTORY_ADJUSTMENT",
                        summary,
                        createdAt: new Date(
                            `2026-01-0${index + 1}T00:00:00Z`,
                        ),
                    },
                }),
            ),
        );

        const firstPage = await activityService.list(2);
        expect(firstPage.map((row) => row.summary)).toEqual([
            "fourth",
            "third",
        ]);

        const secondPage = await activityService.list(
            2,
            firstPage[firstPage.length - 1].id,
        );
        expect(secondPage.map((row) => row.summary)).toEqual([
            "second",
            "first",
        ]);
        expect(new Set([...firstPage, ...secondPage].map((row) => row.id)).size).toBe(
            rows.length,
        );
    });

    it("defaults to 20 rows", async () => {
        await prisma.activity.createMany({
            data: Array.from({ length: 25 }, (_, index) => ({
                type: "INVENTORY_RECEIPT",
                summary: `Event ${index + 1}`,
            })),
        });

        const rows = await activityService.list();

        expect(rows).toHaveLength(activityService.DEFAULT_ACTIVITY_LIMIT);
    });

    it("returns an empty list when there is no activity", async () => {
        await expect(activityService.list(20)).resolves.toEqual([]);
    });
});
