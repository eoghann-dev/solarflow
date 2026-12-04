import { HttpError } from "../errors.js";

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

// Prisma/PostgreSQL integer columns are 32-bit. Rejecting an oversized `page`
// keeps pagination validation in the 400 path instead of letting the database
// driver throw a 500 for an out-of-range offset.
export const MAX_PAGE_SKIP = 2_147_483_647;

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function normalizeQueryInteger(value, field, fallback) {
    if (value === undefined || value === null || value === "") {
        return fallback;
    }

    let normalized = value;

    if (typeof normalized === "string" && /^\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (typeof normalized !== "number" || !Number.isSafeInteger(normalized)) {
        throw validationError(`${field} must be a positive integer`, field);
    }

    if (normalized < 1) {
        throw validationError(`${field} must be a positive integer`, field);
    }

    return normalized;
}

/**
 * Parse the documented `page`/`limit` query parameters. Lists default to 20
 * records and never allow more than 100 in one page.
 */
export function parsePagination(
    page,
    limit,
    { defaultLimit = DEFAULT_PAGE_LIMIT, maxLimit = MAX_PAGE_LIMIT } = {},
) {
    const currentPage = normalizeQueryInteger(page, "page", 1);
    const pageSize = normalizeQueryInteger(limit, "limit", defaultLimit);

    if (pageSize > maxLimit) {
        throw validationError(
            `limit must not exceed ${maxLimit}`,
            "limit",
        );
    }

    const skip = (currentPage - 1) * pageSize;

    if (!Number.isSafeInteger(skip) || skip > MAX_PAGE_SKIP) {
        throw validationError("page is too large", "page");
    }

    return {
        page: currentPage,
        limit: pageSize,
        skip,
        take: pageSize,
    };
}
