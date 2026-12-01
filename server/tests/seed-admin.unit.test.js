import bcrypt from "bcryptjs";
import { describe, expect, it, vi } from "vitest";

import {
    resolveAdminCredentials,
    seedAdmin,
} from "../scripts/seed-admin.js";

function createFakeClient(existingUser = null) {
    let user = existingUser;

    return {
        user: {
            findUnique: vi.fn(async ({ where }) =>
                user && user.username === where.username ? user : null,
            ),
            create: vi.fn(async ({ data }) => {
                if (user && user.username === data.username) {
                    const error = new Error("Unique constraint failed");
                    error.code = "P2002";
                    throw error;
                }

                user = {
                    id: 1,
                    createdAt: new Date("2026-01-01T00:00:00Z"),
                    updatedAt: new Date("2026-01-01T00:00:00Z"),
                    ...data,
                };

                return user;
            }),
        },
        getUser: () => user,
    };
}

describe("resolveAdminCredentials", () => {
    it("requires ADMIN_USERNAME", () => {
        expect(() => resolveAdminCredentials({})).toThrow(
            "ADMIN_USERNAME is required",
        );
    });

    it("requires ADMIN_PASSWORD", () => {
        expect(() =>
            resolveAdminCredentials({ ADMIN_USERNAME: "admin" }),
        ).toThrow("ADMIN_PASSWORD is required");
    });

    it("rejects an invalid username", () => {
        expect(() =>
            resolveAdminCredentials({
                ADMIN_USERNAME: "ab",
                ADMIN_PASSWORD: "strong-password",
            }),
        ).toThrow("Username must be at least 3 characters");
    });

    it("rejects an invalid password", () => {
        expect(() =>
            resolveAdminCredentials({
                ADMIN_USERNAME: "admin",
                ADMIN_PASSWORD: "short",
            }),
        ).toThrow("Password must be at least 8 characters");
    });

    it("normalises the username", () => {
        expect(
            resolveAdminCredentials({
                ADMIN_USERNAME: "  admin  ",
                ADMIN_PASSWORD: "strong-password",
            }),
        ).toEqual({ username: "admin", password: "strong-password" });
    });
});

describe("seedAdmin", () => {
    it("creates the admin with a bcrypt hash and no plaintext exposure", async () => {
        const client = createFakeClient();
        const log = vi.fn();

        const result = await seedAdmin({
            username: "admin",
            password: "strong-password",
            client,
            log,
        });

        expect(result.status).toBe("created");
        expect(result.user).toMatchObject({ id: 1, username: "admin" });
        expect(result.user).not.toHaveProperty("passwordHash");

        const storedUser = client.getUser();
        expect(storedUser.passwordHash).not.toBe("strong-password");
        await expect(
            bcrypt.compare("strong-password", storedUser.passwordHash),
        ).resolves.toBe(true);
        expect(log).toHaveBeenCalledWith('Admin user "admin" created.');
        expect(log.mock.calls.flat().join(" ")).not.toContain(
            "strong-password",
        );
    });

    it("skips an existing admin without changing the password", async () => {
        const existingPasswordHash = await bcrypt.hash(
            "original-password",
            10,
        );
        const client = createFakeClient({
            id: 7,
            username: "admin",
            passwordHash: existingPasswordHash,
            createdAt: new Date("2026-01-01T00:00:00Z"),
            updatedAt: new Date("2026-01-01T00:00:00Z"),
        });
        const log = vi.fn();

        const result = await seedAdmin({
            username: "admin",
            password: "different-password",
            client,
            log,
        });

        expect(result.status).toBe("skipped");
        expect(client.user.create).not.toHaveBeenCalled();
        expect(client.getUser().passwordHash).toBe(existingPasswordHash);
        await expect(
            bcrypt.compare(
                "original-password",
                client.getUser().passwordHash,
            ),
        ).resolves.toBe(true);
        await expect(
            bcrypt.compare(
                "different-password",
                client.getUser().passwordHash,
            ),
        ).resolves.toBe(false);
        expect(log).toHaveBeenCalledWith(
            'Admin user "admin" already exists; skipping seed.',
        );
    });

    it("treats a concurrent duplicate insert as an idempotent skip", async () => {
        const existingUser = {
            id: 9,
            username: "admin",
            passwordHash: "existing-hash",
            createdAt: new Date("2026-01-01T00:00:00Z"),
            updatedAt: new Date("2026-01-01T00:00:00Z"),
        };
        let lookups = 0;
        const client = {
            user: {
                findUnique: vi.fn(async () => {
                    lookups += 1;
                    return lookups === 1 ? null : existingUser;
                }),
                create: vi.fn(async () => {
                    const error = new Error("Unique constraint failed");
                    error.code = "P2002";
                    throw error;
                }),
            },
        };

        const result = await seedAdmin({
            username: "admin",
            password: "strong-password",
            client,
            log: () => {},
        });

        expect(result.status).toBe("skipped");
        expect(result.user).toMatchObject({ id: 9, username: "admin" });
    });

    it("validates credentials before touching the database", async () => {
        const client = createFakeClient();

        await expect(
            seedAdmin({
                username: "ab",
                password: "strong-password",
                client,
                log: () => {},
            }),
        ).rejects.toThrow("Username must be at least 3 characters");

        expect(client.user.findUnique).not.toHaveBeenCalled();
        expect(client.user.create).not.toHaveBeenCalled();
    });
});
