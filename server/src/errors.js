export const ERROR_CODES = [
    "VALIDATION_ERROR",
    "UNAUTHORIZED",
    "NOT_FOUND",
    "CONFLICT",
    "INVALID_STATE",
    "PDF_ERROR",
    "INTERNAL_ERROR",
];

/**
 * An error that is safe to expose to API clients.
 *
 * `status` is the HTTP status code, `code` is one of the documented API error
 * codes, and `details` is an optional list of field-level problems.
 */
export class HttpError extends Error {
    constructor(status, code, message, details = []) {
        super(message);
        this.name = "HttpError";
        this.status = status;
        this.code = code;
        this.details = details;
        this.expose = true;
    }
}

export function notFound(message = "Resource not found") {
    return new HttpError(404, "NOT_FOUND", message);
}
