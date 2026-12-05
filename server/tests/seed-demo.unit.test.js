import { describe, expect, it } from "vitest";

import {
    assertDemoSeedAllowed,
    parseDatabaseTarget,
} from "../scripts/seed-demo-guard.js";

const LOCAL_DATABASE_URL =
    "postgresql://demo_user:demo_password@localhost:5432/solarflow";

describe("parseDatabaseTarget", () => {
    it("describes a local PostgreSQL target without credentials", () => {
        const target = parseDatabaseTarget(LOCAL_DATABASE_URL);

        expect(target).toEqual({
            hostname: "localhost",
            database: "solarflow",
            isLocal: true,
            isDemoDatabase: false,
        });
        expect(JSON.stringify(target)).not.toContain("demo_password");
    });

    it("treats a unix-socket connection as local", () => {
        const target = parseDatabaseTarget(
            "postgresql:///solarflow?host=/var/run/postgresql",
        );

        expect(target).toMatchObject({
            hostname: "",
            database: "solarflow",
            isLocal: true,
        });
    });

    it("detects demo/test database names", () => {
        expect(
            parseDatabaseTarget(
                "postgresql://user:pass@db.internal:5432/solarflow_demo",
            ).isDemoDatabase,
        ).toBe(true);
        expect(
            parseDatabaseTarget(
                "postgresql://user:pass@db.internal:5432/solarflow_test_123",
            ).isDemoDatabase,
        ).toBe(true);
        expect(
            parseDatabaseTarget(
                "postgresql://user:pass@db.internal:5432/latest_production",
            ).isDemoDatabase,
        ).toBe(false);
        expect(
            parseDatabaseTarget(
                "postgresql://user:pass@db.internal:5432/demo",
            ).isDemoDatabase,
        ).toBe(true);
    });

    it("requires DATABASE_URL", () => {
        expect(() => parseDatabaseTarget(undefined)).toThrow(
            "DATABASE_URL is required",
        );
    });

    it("rejects an invalid URL", () => {
        expect(() => parseDatabaseTarget("not-a-url")).toThrow(
            "not a valid connection URL",
        );
    });

    it("rejects a non-PostgreSQL URL", () => {
        expect(() =>
            parseDatabaseTarget("mysql://user:pass@localhost:3306/solarflow"),
        ).toThrow("requires a PostgreSQL DATABASE_URL");
    });

    it("rejects a URL without a database name", () => {
        expect(() =>
            parseDatabaseTarget("postgresql://user:pass@localhost:5432/"),
        ).toThrow("does not name a database");
    });
});

describe("assertDemoSeedAllowed", () => {
    it("requires explicit SEED_DEMO opt-in", () => {
        expect(() =>
            assertDemoSeedAllowed({
                DATABASE_URL: LOCAL_DATABASE_URL,
                NODE_ENV: "development",
            }),
        ).toThrow("SEED_DEMO=1");
    });

    it("accepts a local database with explicit opt-in", () => {
        const target = assertDemoSeedAllowed({
            DATABASE_URL: LOCAL_DATABASE_URL,
            NODE_ENV: "development",
            SEED_DEMO: "1",
        });

        expect(target).toMatchObject({
            hostname: "localhost",
            database: "solarflow",
            isLocal: true,
        });
    });

    it("accepts the string value true as opt-in", () => {
        expect(() =>
            assertDemoSeedAllowed({
                DATABASE_URL: LOCAL_DATABASE_URL,
                NODE_ENV: "test",
                SEED_DEMO: "true",
            }),
        ).not.toThrow();
    });

    it("refuses production even when opted in", () => {
        expect(() =>
            assertDemoSeedAllowed({
                DATABASE_URL: LOCAL_DATABASE_URL,
                NODE_ENV: "production",
                SEED_DEMO: "1",
            }),
        ).toThrow("NODE_ENV=production");
    });

    it("refuses a remote production-looking database", () => {
        expect(() =>
            assertDemoSeedAllowed({
                DATABASE_URL:
                    "postgresql://user:pass@db.production.example.com:5432/solarflow",
                NODE_ENV: "development",
                SEED_DEMO: "1",
            }),
        ).toThrow("neither local nor clearly named as demo/test data");
    });

    it("allows a remote database that is clearly named for demo/test data", () => {
        expect(() =>
            assertDemoSeedAllowed({
                DATABASE_URL:
                    "postgresql://user:pass@db.ci.example.com:5432/solarflow_demo_test",
                NODE_ENV: "test",
                SEED_DEMO: "1",
            }),
        ).not.toThrow();
    });

    it("fails clearly when the target cannot be verified", () => {
        expect(() =>
            assertDemoSeedAllowed({
                DATABASE_URL: undefined,
                NODE_ENV: "development",
                SEED_DEMO: "1",
            }),
        ).toThrow("DATABASE_URL is required");
    });
});
