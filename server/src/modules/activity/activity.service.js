import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";

/**
 * The documented `ActivityType` values from the Prisma schema. Modules must
 * use one of these values so the feed stays consistent.
 */
export const ACTIVITY_TYPES = Object.freeze([
    "QUOTATION_CREATED",
    "QUOTATION_APPROVED",
    "INVOICE_ISSUED",
    "INVOICE_VOIDED",
    "PAYMENT_RECORDED",
    "INSTALLATION_CREATED",
    "INSTALLATION_STATUS_CHANGED",
    "INSTALLATION_COMPLETED",
    "INSTALLATION_CANCELLED",
    "INVENTORY_RECEIPT",
    "INVENTORY_RESERVATION",
    "INVENTORY_RELEASE",
    "INVENTORY_DEDUCTION",
    "INVENTORY_RETURN",
    "INVENTORY_ADJUSTMENT",
    "INVENTORY_DAMAGE",
]);

export const DEFAULT_ACTIVITY_LIMIT = 20;
export const MAX_ACTIVITY_LIMIT = 100;

function validationError(message, details = []) {
    return new HttpError(400, "VALIDATION_ERROR", message, details);
}

function assertJsonSafe(value, path, seen) {
    if (value === null) return;

    if (typeof value === "string" || typeof value === "boolean") return;

    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw validationError(`Activity metadata at ${path} must be a finite number`);
        }
        return;
    }

    if (Array.isArray(value)) {
        if (seen.has(value)) {
            throw validationError(`Activity metadata at ${path} is circular`);
        }

        seen.add(value);
        value.forEach((item, index) => {
            if (item === undefined) {
                throw validationError(
                    `Activity metadata at ${path}[${index}] must be JSON-safe`,
                );
            }
            assertJsonSafe(item, `${path}[${index}]`, seen);
        });
        seen.delete(value);
        return;
    }

    if (typeof value === "object") {
        const prototype = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null) {
            throw validationError(
                `Activity metadata at ${path} must be a plain JSON object`,
            );
        }

        if (seen.has(value)) {
            throw validationError(`Activity metadata at ${path} is circular`);
        }

        seen.add(value);
        for (const [key, entry] of Object.entries(value)) {
            if (entry === undefined) {
                throw validationError(
                    `Activity metadata at ${path}.${key} must be JSON-safe`,
                );
            }
            assertJsonSafe(entry, `${path}.${key}`, seen);
        }
        seen.delete(value);
        return;
    }

    throw validationError(`Activity metadata at ${path} must be JSON-safe`);
}

function normalizeMetadata(metadata) {
    if (metadata === undefined || metadata === null) return null;

    assertJsonSafe(metadata, "metadata", new Set());
    return metadata;
}

function normalizeEvent(event) {
    if (!event || typeof event !== "object" || Array.isArray(event)) {
        throw validationError("Activity event is required");
    }

    if (!ACTIVITY_TYPES.includes(event.type)) {
        throw validationError(
            `Unknown activity type: ${String(event.type)}`,
            [{ field: "type", message: "Must be a documented ActivityType" }],
        );
    }

    if (typeof event.summary !== "string" || event.summary.trim().length === 0) {
        throw validationError("Activity summary is required", [
            { field: "summary", message: "Must be a non-empty string" },
        ]);
    }

    let entityType = null;
    if (event.entityType !== undefined && event.entityType !== null) {
        if (
            typeof event.entityType !== "string" ||
            event.entityType.trim().length === 0
        ) {
            throw validationError("Activity entityType must be a non-empty string", [
                { field: "entityType", message: "Must be a non-empty string" },
            ]);
        }
        entityType = event.entityType.trim();
    }

    let entityId = null;
    if (event.entityId !== undefined && event.entityId !== null) {
        if (!Number.isInteger(event.entityId) || event.entityId <= 0) {
            throw validationError("Activity entityId must be a positive integer", [
                { field: "entityId", message: "Must be a positive integer" },
            ]);
        }
        entityId = event.entityId;
    }

    return {
        type: event.type,
        entityType,
        entityId,
        summary: event.summary.trim(),
        metadata: normalizeMetadata(event.metadata),
    };
}

function assertTransactionClient(tx) {
    if (!tx || typeof tx.activity?.create !== "function") {
        throw new Error(
            "activityService.record requires a Prisma transaction client",
        );
    }
}

/**
 * Append an activity event inside an existing transaction.
 *
 * The transaction client is passed explicitly so the event commits or rolls
 * back with the document, installation, or inventory change it describes.
 */
export async function record(tx, event) {
    assertTransactionClient(tx);
    const data = normalizeEvent(event);

    return tx.activity.create({ data });
}

function normalizeLimit(limit) {
    if (limit === undefined) return DEFAULT_ACTIVITY_LIMIT;

    if (!Number.isInteger(limit) || limit < 1) {
        throw validationError("Activity limit must be a positive integer", [
            { field: "limit", message: "Must be a positive integer" },
        ]);
    }

    if (limit > MAX_ACTIVITY_LIMIT) {
        throw validationError(
            `Activity limit must not exceed ${MAX_ACTIVITY_LIMIT}`,
            [{ field: "limit", message: `Maximum is ${MAX_ACTIVITY_LIMIT}` }],
        );
    }

    return limit;
}

function normalizeBefore(before) {
    if (before === undefined || before === null) return null;

    if (!Number.isInteger(before) || before <= 0) {
        throw validationError("Activity before cursor must be a positive integer id", [
            { field: "before", message: "Must be a positive integer id" },
        ]);
    }

    return before;
}

/**
 * Read the activity feed newest-first.
 *
 * `before` is the id of the last row already seen; pass it to fetch the next
 * page. Ordering is `createdAt` descending with `id` descending as a stable
 * tie-breaker, so pagination is deterministic even for equal timestamps.
 */
export async function list(limit, before) {
    const take = normalizeLimit(limit);
    const cursor = normalizeBefore(before);

    let where;

    if (cursor !== null) {
        const cursorRow = await prisma.activity.findUnique({
            where: { id: cursor },
            select: { id: true, createdAt: true },
        });

        if (!cursorRow) return [];

        where = {
            OR: [
                { createdAt: { lt: cursorRow.createdAt } },
                {
                    createdAt: cursorRow.createdAt,
                    id: { lt: cursorRow.id },
                },
            ],
        };
    }

    return prisma.activity.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
    });
}
