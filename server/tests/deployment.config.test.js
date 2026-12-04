import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { assertConfig, getConfig } from "../src/config/env.js";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));

function read(relativePath) {
    return readFileSync(`${repositoryRoot}/${relativePath}`, "utf8");
}

const productionEnv = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@db.example.com:5432/solarflow",
    SESSION_SECRET: "a-production-length-session-secret",
    CLIENT_ORIGIN: "https://solarflow-client.onrender.com",
};

describe("deployment configuration", () => {
    it("requires an explicit CLIENT_ORIGIN in production and trims it", () => {
        const missing = getConfig({
            ...productionEnv,
            CLIENT_ORIGIN: "",
        });

        expect(missing.clientOrigin).toBeUndefined();
        expect(() => assertConfig(missing)).toThrow(/CLIENT_ORIGIN/);

        const configured = getConfig({
            ...productionEnv,
            CLIENT_ORIGIN: " https://solarflow-client.onrender.com/ ",
        });

        expect(configured.clientOrigin).toBe(
            "https://solarflow-client.onrender.com",
        );
        expect(() => assertConfig(configured)).not.toThrow();
    });

    it("keeps the local development origin fallback", () => {
        const config = getConfig({
            NODE_ENV: "development",
            DATABASE_URL: productionEnv.DATABASE_URL,
            SESSION_SECRET: productionEnv.SESSION_SECRET,
        });

        expect(config.clientOrigin).toBe("http://localhost:5173");
        expect(config.isProduction).toBe(false);
    });

    it("defines the Render API and static-site services", () => {
        const blueprint = read("render.yaml");

        expect(blueprint).toContain("name: solarflow-db");
        expect(blueprint).toContain("name: solarflow-api");
        expect(blueprint).toContain("name: solarflow-client");
        expect(blueprint).toContain("runtime: static");
        expect(blueprint).toContain(
            "buildCommand: npm ci --include=dev && npm run db:generate",
        );
        expect(blueprint).toContain("startCommand: npm run start:production");
        expect(blueprint).toContain("healthCheckPath: /api/health");
        expect(blueprint).toContain("staticPublishPath: ./dist");
        expect(blueprint).toContain("source: /*");
        expect(blueprint).toContain("destination: /index.html");

        for (const key of [
            "DATABASE_URL",
            "SESSION_SECRET",
            "ADMIN_USERNAME",
            "ADMIN_PASSWORD",
            "CLIENT_ORIGIN",
            "NODE_ENV",
            "WARRANTY_ALERT_DAYS",
            "VITE_API_URL",
        ]) {
            expect(blueprint).toContain(`key: ${key}`);
        }
    });

    it("defines the release and smoke-test scripts", () => {
        const packageJson = JSON.parse(read("server/package.json"));

        expect(packageJson.scripts["db:generate"]).toBe("prisma generate");
        expect(packageJson.scripts["db:migrate"]).toBe(
            "prisma migrate deploy",
        );
        expect(packageJson.scripts["db:seed"]).toBe("npm run seed");
        expect(packageJson.scripts["start:production"]).toBe(
            "npm run db:migrate && npm run db:seed && npm start",
        );
        expect(packageJson.scripts["smoke:deployment"]).toBe(
            "node scripts/deployment-smoke.js",
        );
    });

    it("documents the deployment and rollback runbook", () => {
        const runbook = read("docs/DEPLOYMENT.md");

        expect(runbook).toContain("Rollback");
        expect(runbook).toContain("Smoke test");
        expect(runbook).toContain("DATABASE_URL");
        expect(runbook).toContain("SESSION_SECRET");
        expect(runbook).toContain("VITE_API_URL");
        expect(runbook).toContain("prisma migrate deploy");
        expect(runbook).toContain("npm run seed");
    });

    it("keeps secrets and generated output out of git", () => {
        const rootIgnore = read(".gitignore");
        const serverIgnore = read("server/.gitignore");

        expect(rootIgnore).toMatch(/^\.env$/m);
        expect(rootIgnore).toContain("!.env.example");
        expect(rootIgnore).toContain("server/generated/");
        expect(serverIgnore).toMatch(/^\.env$/m);
        expect(serverIgnore).toContain("/generated/prisma");
    });
});
