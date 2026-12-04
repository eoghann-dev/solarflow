import { HttpError, ERROR_CODES } from "../errors.js";

const STATUS_TO_CODE = {
    400: "VALIDATION_ERROR",
    401: "UNAUTHORIZED",
    403: "UNAUTHORIZED",
    404: "NOT_FOUND",
    409: "CONFLICT",
    413: "VALIDATION_ERROR",
    415: "VALIDATION_ERROR",
    422: "VALIDATION_ERROR",
    500: "INTERNAL_ERROR",
};

function normalizeError(error) {
    if (error instanceof HttpError) {
        return {
            status: error.status,
            code: error.code,
            message: error.message,
            details: error.details,
            expose: true,
        };
    }

    if (error?.type === "entity.parse.failed") {
        return {
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Invalid JSON body",
            details: [],
            expose: true,
        };
    }

    if (error?.type === "entity.too.large") {
        return {
            status: 413,
            code: "VALIDATION_ERROR",
            message: "Request body is too large",
            details: [],
            expose: true,
        };
    }

    const status =
        Number.isInteger(error?.status) &&
        error.status >= 400 &&
        error.status <= 599
            ? error.status
            : 500;

    const code =
        typeof error?.code === "string" && ERROR_CODES.includes(error.code)
            ? error.code
            : STATUS_TO_CODE[status] ?? "INTERNAL_ERROR";

    return {
        status,
        code,
        message: error?.message || "Internal server error",
        details: Array.isArray(error?.details) ? error.details : [],
        expose: Boolean(error?.expose) || status < 500,
    };
}

/**
 * Final middleware for requests that did not match a route.
 */
export function notFoundHandler(req, res) {
    return res.status(404).json({
        error: {
            code: "NOT_FOUND",
            message: `Route ${req.method} ${req.originalUrl} not found`,
            details: [],
        },
    });
}

/**
 * Centralized error middleware. All routes and async handlers funnel their
 * failures here so the API always responds with the documented shape:
 *
 * { error: { code, message, details } }
 */
export function createErrorHandler({
    isProduction = process.env.NODE_ENV === "production",
    logger = console,
} = {}) {
    return function errorHandler(error, req, res, next) {
        if (res.headersSent) {
            return next(error);
        }

        const normalized = normalizeError(error);

        if (normalized.status >= 500) {
            logger.error(error);
        }

        const message =
            normalized.expose || !isProduction
                ? normalized.message
                : "Internal server error";

        return res.status(normalized.status).json({
            error: {
                code: normalized.code,
                message,
                details: normalized.details,
            },
        });
    };
}

export const errorHandler = createErrorHandler();
