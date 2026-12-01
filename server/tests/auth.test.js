import "dotenv/config";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Provision a throwaway PostgreSQL database so auth tests never touch the
// development database.
const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
const databaseName = `solarflow_auth_test_${process.pid}_${Date.now()}`;

const credentials = {
    username: "auth-user",
    password: "current-password",
};

let admin;
let app;
let prisma;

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
    ({ app } = await import("../src/app.js"));

    await prisma.user.create({
        data: {
            username: credentials.username,
            passwordHash: await bcrypt.hash(credentials.password, 10),
        },
    });
}, 60000);

afterAll(async () => {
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

describe("authentication API", () => {
    it("logs in, sets a session, and returns the safe user", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .send(credentials);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            message: "Login successful",
            user: expect.objectContaining({
                id: expect.any(Number),
                username: credentials.username,
            }),
        });
        expect(response.body.user).not.toHaveProperty("passwordHash");
        expect(sessionCookie(response)).toBeDefined();
    });

    it("accepts a trimmed username", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .send({ username: `  ${credentials.username}  `, password: credentials.password });

        expect(response.status).toBe(200);
        expect(response.body.user.username).toBe(credentials.username);
    });

    it("returns a standard 401 error for bad credentials", async () => {
        const wrongPassword = await request(app)
            .post("/api/auth/login")
            .send({ ...credentials, password: "wrong-password" });

        expect(wrongPassword.status).toBe(401);
        expect(wrongPassword.body).toEqual({
            error: {
                code: "UNAUTHORIZED",
                message: "Invalid username or password",
                details: [],
            },
        });

        const unknownUser = await request(app)
            .post("/api/auth/login")
            .send({ username: "missing-user", password: "strong-password" });

        expect(unknownUser.status).toBe(401);
        expect(unknownUser.body.error.code).toBe("UNAUTHORIZED");
    });

    it("validates malformed login input with the standard error shape", async () => {
        const missingPassword = await request(app)
            .post("/api/auth/login")
            .send({ username: credentials.username });

        expect(missingPassword.status).toBe(400);
        expect(missingPassword.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "Password is required",
            details: [{ field: "password" }],
        });

        const invalidUsername = await request(app)
            .post("/api/auth/login")
            .send({ username: "ab", password: credentials.password });

        expect(invalidUsername.status).toBe(400);
        expect(invalidUsername.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "Username must be at least 3 characters",
        });
    });

    it("requires a session for me and logout", async () => {
        const me = await request(app).get("/api/auth/me");
        expect(me.status).toBe(401);
        expect(me.body).toEqual({
            error: {
                code: "UNAUTHORIZED",
                message: "Authentication required",
                details: [],
            },
        });

        const logout = await request(app).post("/api/auth/logout");
        expect(logout.status).toBe(401);
        expect(logout.body.error.code).toBe("UNAUTHORIZED");
    });

    it("returns the current user without passwordHash", async () => {
        const agent = request.agent(app);

        await agent.post("/api/auth/login").send(credentials).expect(200);

        const response = await agent.get("/api/auth/me");

        expect(response.status).toBe(200);
        expect(response.body.user).toMatchObject({
            username: credentials.username,
        });
        expect(response.body.user).not.toHaveProperty("passwordHash");
    });

    it("clears the session on logout", async () => {
        const agent = request.agent(app);

        const login = await agent
            .post("/api/auth/login")
            .send(credentials);

        expect(login.status).toBe(200);

        const cookie = sessionCookie(login);

        const logout = await agent.post("/api/auth/logout");
        expect(logout.status).toBe(200);
        expect(logout.body).toEqual({ message: "Logout successful" });
        expect(
            (logout.headers["set-cookie"] ?? []).some((value) =>
                value.startsWith("solarflow.sid=;"),
            ),
        ).toBe(true);

        const me = await request(app)
            .get("/api/auth/me")
            .set("Cookie", cookie);

        expect(me.status).toBe(401);
        expect(me.body.error.code).toBe("UNAUTHORIZED");

        // express-session signs the cookie as "s:<sid>.<signature>"; the store
        // key is the unsigned sid.
        const signedSessionId = decodeURIComponent(
            cookie.split(";")[0].slice("solarflow.sid=".length),
        );
        const sessionId = signedSessionId.slice(
            2,
            signedSessionId.lastIndexOf("."),
        );

        const storedSessions = await prisma.$queryRaw`
            SELECT COUNT(*)::int AS count FROM "session" WHERE sid = ${sessionId}
        `;
        expect(storedSessions[0].count).toBe(0);
    });

    it("rejects a wrong current password and a reused password", async () => {
        const agent = request.agent(app);
        await agent.post("/api/auth/login").send(credentials).expect(200);

        const before = await prisma.user.findUniqueOrThrow({
            where: { username: credentials.username },
        });

        const wrongCurrent = await agent
            .patch("/api/auth/password")
            .send({
                currentPassword: "wrong-password",
                newPassword: "next-password",
            });

        expect(wrongCurrent.status).toBe(401);
        expect(wrongCurrent.body).toEqual({
            error: {
                code: "UNAUTHORIZED",
                message: "Current password is incorrect",
                details: [],
            },
        });

        const reused = await agent
            .patch("/api/auth/password")
            .send({
                currentPassword: credentials.password,
                newPassword: credentials.password,
            });

        expect(reused.status).toBe(400);
        expect(reused.body.error).toMatchObject({
            code: "VALIDATION_ERROR",
            message: "New password must differ from the current password",
            details: [{ field: "newPassword" }],
        });

        const after = await prisma.user.findUniqueOrThrow({
            where: { username: credentials.username },
        });
        expect(after.passwordHash).toBe(before.passwordHash);
    });

    it("changes the password, stores a bcrypt hash, and invalidates the old password", async () => {
        const agent = request.agent(app);
        await agent.post("/api/auth/login").send(credentials).expect(200);

        const newPassword = "replacement-password";
        const response = await agent
            .patch("/api/auth/password")
            .send({
                currentPassword: credentials.password,
                newPassword,
            });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            message: "Password changed successfully",
            user: expect.objectContaining({
                username: credentials.username,
            }),
        });
        expect(response.body.user).not.toHaveProperty("passwordHash");

        const storedUser = await prisma.user.findUniqueOrThrow({
            where: { username: credentials.username },
        });

        expect(storedUser.passwordHash).not.toBe(newPassword);
        await expect(
            bcrypt.compare(newPassword, storedUser.passwordHash),
        ).resolves.toBe(true);
        await expect(
            bcrypt.compare(credentials.password, storedUser.passwordHash),
        ).resolves.toBe(false);

        const oldPasswordLogin = await request(app)
            .post("/api/auth/login")
            .send(credentials);
        expect(oldPasswordLogin.status).toBe(401);

        const newPasswordLogin = await request(app)
            .post("/api/auth/login")
            .send({ ...credentials, password: newPassword });
        expect(newPasswordLogin.status).toBe(200);
    });

    it("has no registration endpoint", async () => {
        const response = await request(app)
            .post("/api/auth/register")
            .send({ username: "new-user", password: "strong-password" });

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
        expect(await prisma.user.count()).toBe(1);
    });
});
