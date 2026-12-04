import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { HttpError } from "../src/errors.js";
import {
    MAX_PAGE_LIMIT,
    MAX_PAGE_SKIP,
    parsePagination,
} from "../src/lib/pagination.js";
import { asyncHandler } from "../src/middlewares/asyncHandler.js";
import {
    createErrorHandler,
    notFoundHandler,
} from "../src/middlewares/errorHandler.js";
import { getSessionCookieOptions } from "../src/middlewares/session.js";

describe("pagination validation", () => {
    it("defaults to page 1 and 20 records", () => {
        expect(parsePagination()).toEqual({
            page: 1,
            limit: 20,
            skip: 0,
            take: 20,
        });
    });

    it("rejects a limit above the documented maximum", () => {
        expect(() => parsePagination("1", String(MAX_PAGE_LIMIT + 1))).toThrow(
            /limit must not exceed/,
        );
    });

    it("rejects non-numeric and fractional page values", () => {
        expect(() => parsePagination("abc", "20")).toThrow(
            /page must be a positive integer/,
        );
        expect(() => parsePagination("1.5", "20")).toThrow(
            /page must be a positive integer/,
        );
    });

    it("rejects unsafe and oversized page offsets before they reach Prisma", () => {
        expect(() =>
            parsePagination("9007199254740993", "20"),
        ).toThrow(/page must be a positive integer/);

        expect(() =>
            parsePagination(String(MAX_PAGE_SKIP), "100"),
        ).toThrow(/page is too large/);
    });

    it("accepts the largest safe offset", () => {
        const page = Math.floor(MAX_PAGE_SKIP / 100) + 1;
        const result = parsePagination(String(page), "100");

        expect(result.skip).toBeLessThanOrEqual(MAX_PAGE_SKIP);
        expect(result.take).toBe(100);
    });
});

function errorApp(handler, options = {}) {
    const app = express();
    app.get("/boom", asyncHandler(handler));
    app.use(notFoundHandler);
    app.use(createErrorHandler({ isProduction: false, ...options }));
    return app;
}

describe("centralized error contract", () => {
    it("maps malformed JSON to VALIDATION_ERROR", async () => {
        const app = express();
        app.use(express.json());
        app.post("/json", (req, res) => res.json({ ok: true }));
        app.use(createErrorHandler({ isProduction: false }));

        const response = await request(app)
            .post("/json")
            .set("Content-Type", "application/json")
            .send('{"broken":');

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
            error: {
                code: "VALIDATION_ERROR",
                message: "Invalid JSON body",
                details: [],
            },
        });
    });

    it("maps an oversized body to a documented VALIDATION_ERROR", async () => {
        const app = express();
        app.use(express.json({ limit: "1kb" }));
        app.post("/json", (req, res) => res.json({ ok: true }));
        app.use(createErrorHandler({ isProduction: false }));

        const response = await request(app)
            .post("/json")
            .send({ value: "x".repeat(2048) });

        expect(response.status).toBe(413);
        expect(response.body).toEqual({
            error: {
                code: "VALIDATION_ERROR",
                message: "Request body is too large",
                details: [],
            },
        });
    });

    it("maps an unsupported media type to a documented code", async () => {
        const app = errorApp((req, res, next) => {
            const error = new Error("Unsupported media type");
            error.status = 415;
            return next(error);
        });

        const response = await request(app).get("/boom");

        expect(response.status).toBe(415);
        expect(response.body.error.code).toBe("VALIDATION_ERROR");
        expect(response.body.error.details).toEqual([]);
    });

    it("keeps HttpError status, code, message, and details", async () => {
        const app = errorApp(() => {
            throw new HttpError(409, "INVALID_STATE", "Not allowed", [
                { field: "status", message: "Not allowed" },
            ]);
        });

        const response = await request(app).get("/boom");

        expect(response.status).toBe(409);
        expect(response.body).toEqual({
            error: {
                code: "INVALID_STATE",
                message: "Not allowed",
                details: [{ field: "status", message: "Not allowed" }],
            },
        });
    });

    it("hides unexpected error messages and stacks in production", async () => {
        const app = errorApp(
            () => {
                throw new Error("secret database connection string");
            },
            { isProduction: true, logger: { error: () => {} } },
        );

        const response = await request(app).get("/boom");

        expect(response.status).toBe(500);
        expect(response.body).toEqual({
            error: {
                code: "INTERNAL_ERROR",
                message: "Internal server error",
                details: [],
            },
        });
        expect(JSON.stringify(response.body)).not.toContain("secret database");
        expect(response.body.error).not.toHaveProperty("stack");
    });

    it("returns the standard shape for unknown routes", async () => {
        const app = express();
        app.use(notFoundHandler);

        const response = await request(app).get("/missing");

        expect(response.status).toBe(404);
        expect(response.body).toEqual({
            error: {
                code: "NOT_FOUND",
                message: expect.stringContaining("not found"),
                details: [],
            },
        });
    });
});

describe("session cookie options", () => {
    it("uses HttpOnly, SameSite=Lax, and a root path in development", () => {
        expect(getSessionCookieOptions({ isProduction: false })).toEqual({
            httpOnly: true,
            sameSite: "lax",
            secure: false,
            path: "/",
        });
    });

    it("adds Secure in production", () => {
        expect(getSessionCookieOptions({ isProduction: true })).toEqual({
            httpOnly: true,
            sameSite: "lax",
            secure: true,
            path: "/",
        });
    });
});
