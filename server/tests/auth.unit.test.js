import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma.js", () => ({
    prisma: {
        user: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
    },
}));

import { prisma } from "../lib/prisma.js";
import {
    changeUserPassword,
    getSafeUser,
    hashPassword,
    validateLoginCredentials,
    validatePassword,
    validateUsername,
    verifyPassword,
} from "../src/modules/auth/auth.service.js";

const createdAt = new Date("2026-01-01T00:00:00Z");
const updatedAt = new Date("2026-01-02T00:00:00Z");
const currentPassword = "current-password";

let user;

beforeEach(async () => {
    vi.clearAllMocks();

    user = {
        id: 1,
        username: "admin",
        passwordHash: await bcrypt.hash(currentPassword, 10),
        createdAt,
        updatedAt,
    };

    prisma.user.findUnique.mockResolvedValue(user);
    prisma.user.update.mockImplementation(async ({ data }) => ({
        ...user,
        ...data,
        updatedAt,
    }));
});

describe("validateUsername", () => {
    it("trims and accepts a valid username", () => {
        expect(validateUsername("  admin.user-1  ")).toBe("admin.user-1");
    });

    it("rejects non-string, short, long, and invalid usernames", () => {
        for (const value of [undefined, null, 42]) {
            expect(() => validateUsername(value)).toThrow("Invalid username");
        }

        expect(() => validateUsername("ab")).toThrow(
            "Username must be at least 3 characters",
        );
        expect(() => validateUsername("a".repeat(31))).toThrow(
            "Username must be 30 characters or fewer",
        );
        expect(() => validateUsername("admin user")).toThrow(
            "Username may contain only letters, numbers, dots, underscores, and hyphens",
        );
    });

    it("reports a validation error with a field detail", () => {
        expect.assertions(4);

        try {
            validateUsername("ab");
        } catch (error) {
            expect(error.status).toBe(400);
            expect(error.code).toBe("VALIDATION_ERROR");
            expect(error.details).toEqual([
                {
                    field: "username",
                    message: "Username must be at least 3 characters",
                },
            ]);
            expect(error.expose).toBe(true);
        }
    });
});

describe("validatePassword", () => {
    it("accepts a valid password unchanged", () => {
        expect(validatePassword("strong-password")).toBe("strong-password");
    });

    it("rejects non-string, short, long, and whitespace-only passwords", () => {
        expect(() => validatePassword(undefined)).toThrow("Invalid password");
        expect(() => validatePassword("short")).toThrow(
            "Password must be at least 8 characters",
        );
        expect(() => validatePassword("a".repeat(73))).toThrow(
            "Password must be 72 characters or fewer",
        );
        expect(() => validatePassword("        ")).toThrow(
            "Password cannot contain only whitespace",
        );
    });

    it("uses the supplied field name in validation details", () => {
        expect.assertions(2);

        try {
            validatePassword("short", "newPassword");
        } catch (error) {
            expect(error.code).toBe("VALIDATION_ERROR");
            expect(error.details[0].field).toBe("newPassword");
        }
    });
});

describe("validateLoginCredentials", () => {
    it("normalises the username and keeps the password", () => {
        expect(
            validateLoginCredentials("  admin  ", "strong-password"),
        ).toEqual({ username: "admin", password: "strong-password" });
    });

    it("rejects a missing or empty password", () => {
        for (const password of [undefined, null, "", 42]) {
            expect(() =>
                validateLoginCredentials("admin", password),
            ).toThrow("Password is required");
        }
    });
});

describe("getSafeUser", () => {
    it("never exposes passwordHash", () => {
        const safeUser = getSafeUser(user);

        expect(safeUser).toEqual({
            id: 1,
            username: "admin",
            createdAt,
            updatedAt,
        });
        expect(safeUser).not.toHaveProperty("passwordHash");
    });

    it("returns null for a missing user", () => {
        expect(getSafeUser(null)).toBeNull();
    });
});

describe("password hashing", () => {
    it("stores a bcryptjs hash that verifies the original password", async () => {
        const passwordHash = await hashPassword("strong-password");

        expect(passwordHash).not.toBe("strong-password");
        await expect(
            bcrypt.compare("strong-password", passwordHash),
        ).resolves.toBe(true);
        await expect(
            verifyPassword("strong-password", passwordHash),
        ).resolves.toBe(true);
        await expect(
            verifyPassword("different-password", passwordHash),
        ).resolves.toBe(false);
    });
});

describe("changeUserPassword", () => {
    it("rejects an incorrect current password without updating", async () => {
        await expect(
            changeUserPassword(user.id, "wrong-password", "new-password"),
        ).rejects.toMatchObject({
            status: 401,
            code: "UNAUTHORIZED",
            message: "Current password is incorrect",
        });

        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("rejects reusing the current password", async () => {
        await expect(
            changeUserPassword(user.id, currentPassword, currentPassword),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "New password must differ from the current password",
        });

        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("rejects an invalid new password before looking up the user", async () => {
        await expect(
            changeUserPassword(user.id, currentPassword, "short"),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Password must be at least 8 characters",
        });

        expect(prisma.user.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("requires the current password", async () => {
        await expect(
            changeUserPassword(user.id, "", "new-password"),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Current password is required",
        });
    });

    it("replaces the stored hash and returns the safe user", async () => {
        const result = await changeUserPassword(
            user.id,
            currentPassword,
            "new-password",
        );

        expect(result).toEqual({
            id: user.id,
            username: user.username,
            createdAt,
            updatedAt,
        });
        expect(result).not.toHaveProperty("passwordHash");

        const update = prisma.user.update.mock.calls[0][0];
        expect(update.where).toEqual({ id: user.id });
        expect(update.data.passwordHash).not.toBe("new-password");

        await expect(
            bcrypt.compare("new-password", update.data.passwordHash),
        ).resolves.toBe(true);
        await expect(
            bcrypt.compare(currentPassword, update.data.passwordHash),
        ).resolves.toBe(false);
    });
});
