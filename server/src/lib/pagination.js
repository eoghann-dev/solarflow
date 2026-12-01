import { HttpError } from "../errors.js";

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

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

    if (typeof normalized !== "number" || !Number.isInteger(normalized)) {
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

    return {
        page: currentPage,
        limit: pageSize,
        skip: (currentPage - 1) * pageSize,
        take: pageSize,
    };
}
