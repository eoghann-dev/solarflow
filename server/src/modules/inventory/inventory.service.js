import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import { parsePagination } from "../../lib/pagination.js";
import * as activityService from "../activity/activity.service.js";
import { serializeProduct } from "../products/products.service.js";
import {
    allocateReservations,
    normalizeProductIds,
} from "./reservationAllocator.js";

/**
 * The documented `MovementType` values from the Prisma schema.
 */
export const MOVEMENT_TYPES = Object.freeze([
    "STOCK_IN",
    "ADJUSTMENT",
    "RESERVE",
    "RELEASE",
    "CONSUME",
    "RETURN",
    "DAMAGE",
]);

export const MOVEMENT_REFERENCE_TYPES = Object.freeze([
    "INVOICE",
    "INSTALLATION",
    "MANUAL",
]);

export const REASON_REQUIRED_TYPES = Object.freeze([
    "ADJUSTMENT",
    "DAMAGE",
]);

const MAX_INT = 2_147_483_647;
const MAX_REASON_LENGTH = 500;
const MAX_REFERENCE_LENGTH = 200;
const MAX_NOTES_LENGTH = 500;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function invalidStateError(message, field = "quantity") {
    return new HttpError(409, "INVALID_STATE", message, [
        { field, message },
    ]);
}

function notFoundError() {
    return new HttpError(404, "NOT_FOUND", "Product not found");
}

function assertObject(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw validationError(`${label} must be an object`, "body");
    }
}

function normalizeInteger(value, field, { min = -MAX_INT, max = MAX_INT } = {}) {
    if (value === undefined || value === null || value === "") {
        throw validationError(`${field} is required`, field);
    }

    let normalized = value;

    if (typeof normalized === "string" && /^-?\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (typeof normalized !== "number" || !Number.isInteger(normalized)) {
        throw validationError(`${field} must be an integer`, field);
    }

    if (normalized < min) {
        throw validationError(`${field} must be at least ${min}`, field);
    }

    if (normalized > max) {
        throw validationError(`${field} must be at most ${max}`, field);
    }

    return normalized;
}

export function normalizeProductId(value) {
    return normalizeInteger(value, "productId", { min: 1 });
}

function normalizeOptionalString(value, field, maxLength) {
    if (value === undefined || value === null) return null;

    if (typeof value !== "string") {
        throw validationError(`${field} must be a string`, field);
    }

    const normalized = value.trim();

    if (normalized.length === 0) return null;

    if (normalized.length > maxLength) {
        throw validationError(
            `${field} must be ${maxLength} characters or fewer`,
            field,
        );
    }

    return normalized;
}

function normalizeMovementType(value) {
    if (value === undefined || value === null || value === "") return null;

    if (typeof value !== "string") {
        throw validationError(
            `type must be one of: ${MOVEMENT_TYPES.join(", ")}`,
            "type",
        );
    }

    const normalized = value.trim().toUpperCase();

    if (!MOVEMENT_TYPES.includes(normalized)) {
        throw validationError(
            `type must be one of: ${MOVEMENT_TYPES.join(", ")}`,
            "type",
        );
    }

    return normalized;
}

function normalizeReferenceType(value) {
    if (value === undefined || value === null || value === "") return null;

    if (typeof value !== "string") {
        throw validationError(
            `referenceType must be one of: ${MOVEMENT_REFERENCE_TYPES.join(", ")}`,
            "referenceType",
        );
    }

    const normalized = value.trim().toUpperCase();

    if (!MOVEMENT_REFERENCE_TYPES.includes(normalized)) {
        throw validationError(
            `referenceType must be one of: ${MOVEMENT_REFERENCE_TYPES.join(", ")}`,
            "referenceType",
        );
    }

    return normalized;
}

/**
 * Movement quantities are signed only for ADJUSTMENT. Every other movement
 * type records a positive quantity and the type decides which bucket changes.
 */
export function normalizeMovementQuantity(
    type,
    quantity,
    field = "quantity",
) {
    const normalized = normalizeInteger(quantity, field, {
        min: -MAX_INT,
        max: MAX_INT,
    });

    if (type === "ADJUSTMENT") {
        if (normalized === 0) {
            throw validationError(
                `${field} must not be zero for an adjustment`,
                field,
            );
        }

        return normalized;
    }

    if (normalized <= 0) {
        throw validationError(
            `${field} must be a positive integer for ${type} movements`,
            field,
        );
    }

    return normalized;
}

export function validateStockInInput(input) {
    assertObject(input, "Stock-in payload");

    return {
        productId: normalizeProductId(input.productId),
        quantity: normalizeMovementQuantity("STOCK_IN", input.quantity),
        reference: normalizeOptionalString(
            input.reference,
            "reference",
            MAX_REFERENCE_LENGTH,
        ),
        notes: normalizeOptionalString(input.notes, "notes", MAX_NOTES_LENGTH),
    };
}

export function validateAdjustmentInput(input) {
    assertObject(input, "Adjustment payload");

    const delta = normalizeMovementQuantity(
        "ADJUSTMENT",
        input.delta,
        "delta",
    );
    const reason = normalizeOptionalString(
        input.reason,
        "reason",
        MAX_REASON_LENGTH,
    );

    if (!reason) {
        throw validationError(
            "reason is required for an inventory adjustment",
            "reason",
        );
    }

    return {
        productId: normalizeProductId(input.productId),
        delta,
        reason,
    };
}

/**
 * Validate the low-level input accepted by `applyMovement`.
 */
export function normalizeMovementInput(input) {
    assertObject(input, "Movement payload");

    const type = normalizeMovementType(input.type);

    if (!type) {
        throw validationError(
            `type must be one of: ${MOVEMENT_TYPES.join(", ")}`,
            "type",
        );
    }

    const quantity = normalizeMovementQuantity(type, input.quantity);
    const reason = normalizeOptionalString(
        input.reason,
        "reason",
        MAX_REASON_LENGTH,
    );

    if (REASON_REQUIRED_TYPES.includes(type) && !reason) {
        throw validationError(
            `reason is required for ${type} movements`,
            "reason",
        );
    }

    const referenceType = normalizeReferenceType(input.referenceType);

    let referenceId = null;
    if (input.referenceId !== undefined && input.referenceId !== null) {
        referenceId = normalizeInteger(input.referenceId, "referenceId", {
            min: 1,
        });
    }

    if (referenceId !== null && referenceType === null) {
        throw validationError(
            "referenceType is required when referenceId is provided",
            "referenceType",
        );
    }

    return {
        productId: normalizeProductId(input.productId),
        type,
        quantity,
        reason,
        referenceType,
        referenceId,
        // Standalone installation lines have no invoice reservation, so their
        // release deducts on-hand stock and their return restores it. The flag
        // only affects RELEASE, RETURN, and DAMAGE movements.
        standalone: input.standalone === true || input.standalone === "true",
    };
}

/**
 * Compute the resulting stock buckets for a movement without writing
 * anything. This is the single source of truth for movement effects.
 *
 * `standalone` distinguishes invoice-less installation lines:
 * - RELEASE deducts `onHand` instead of being audit-only;
 * - RETURN restores `onHand` instead of releasing a reservation;
 * - DAMAGE writes off already-released units, so neither bucket changes.
 */
export function computeMovementCounters(
    product,
    type,
    quantity,
    { standalone = false } = {},
) {
    let onHand = Number(product?.onHand ?? 0);
    let reserved = Number(product?.reserved ?? 0);

    switch (type) {
        case "STOCK_IN":
        case "ADJUSTMENT":
            onHand += quantity;
            break;
        case "RESERVE":
            reserved += quantity;
            break;
        case "RELEASE":
            // Invoice-backed release is audit-only: released units remain
            // reserved until consumed, returned, or damaged. Standalone lines
            // have no reservation, so release physically removes the units.
            if (standalone) {
                onHand -= quantity;
            }
            break;
        case "CONSUME":
            onHand -= quantity;
            reserved -= quantity;
            break;
        case "DAMAGE":
            // Standalone damage is reported after release, when the units have
            // already left on-hand stock. Only invoice-backed damage deducts.
            if (!standalone) {
                onHand -= quantity;
                reserved -= quantity;
            }
            break;
        case "RETURN":
            if (standalone) {
                onHand += quantity;
            } else {
                reserved -= quantity;
            }
            break;
        default:
            throw validationError(
                `Unknown movement type: ${String(type)}`,
                "type",
            );
    }

    return {
        onHand,
        reserved,
        available: onHand - reserved,
    };
}

/**
 * Enforce `onHand >= reserved >= 0` after a projected movement.
 */
export function assertMovementResult(type, counters) {
    const label = type === "ADJUSTMENT" ? "Adjustment" : `${type} movement`;

    if (counters.onHand < 0) {
        throw invalidStateError(
            `${label} would make on-hand stock negative`,
        );
    }

    if (counters.reserved < 0) {
        throw invalidStateError(
            `${label} would make reserved stock negative`,
        );
    }

    if (counters.onHand < counters.reserved) {
        throw invalidStateError(
            `${label} would make on-hand stock lower than reserved stock`,
        );
    }

    return counters;
}

function assertTransactionClient(tx) {
    if (
        !tx ||
        typeof tx.product?.findUnique !== "function" ||
        typeof tx.product?.updateMany !== "function" ||
        typeof tx.inventoryMovement?.create !== "function"
    ) {
        throw new Error(
            "inventoryService.applyMovement requires a Prisma transaction client",
        );
    }
}

/**
 * Apply one movement inside an existing transaction.
 *
 * The product counters, the append-only movement row, and the caller's other
 * writes commit or roll back together. The update is guarded by the counters
 * that were read so a concurrent operation cannot silently overwrite stock.
 */
export async function applyMovement(tx, input) {
    assertTransactionClient(tx);
    const movement = normalizeMovementInput(input);

    const product = await tx.product.findUnique({
        where: { id: movement.productId },
    });

    if (!product) {
        throw notFoundError();
    }

    const counters = assertMovementResult(
        movement.type,
        computeMovementCounters(product, movement.type, movement.quantity, {
            standalone: movement.standalone,
        }),
    );

    // Some movements are audit-only for the counters (invoice-backed RELEASE
    // and standalone DAMAGE). Skip the optimistic update when nothing changes.
    const countersChanged =
        counters.onHand !== Number(product.onHand ?? 0) ||
        counters.reserved !== Number(product.reserved ?? 0);

    if (countersChanged) {
        const updated = await tx.product.updateMany({
            where: {
                id: product.id,
                onHand: Number(product.onHand ?? 0),
                reserved: Number(product.reserved ?? 0),
            },
            data: {
                onHand: counters.onHand,
                reserved: counters.reserved,
            },
        });

        if (updated.count !== 1) {
            throw new HttpError(
                409,
                "CONFLICT",
                "Stock was updated concurrently; retry the operation",
            );
        }
    }

    const created = await tx.inventoryMovement.create({
        data: {
            productId: movement.productId,
            type: movement.type,
            quantity: movement.quantity,
            reason: movement.reason,
            referenceType: movement.referenceType,
            referenceId: movement.referenceId,
        },
    });

    return {
        movement: created,
        product: {
            id: product.id,
            name: product.name,
            sku: product.sku,
            onHand: counters.onHand,
            reserved: counters.reserved,
            available: counters.available,
        },
    };
}

export function serializeMovement(movement) {
    const serialized = {
        id: movement.id,
        productId: movement.productId,
        type: movement.type,
        quantity: movement.quantity,
        reason: movement.reason ?? null,
        referenceType: movement.referenceType ?? null,
        referenceId: movement.referenceId ?? null,
        createdAt: movement.createdAt,
    };

    if (movement.product) {
        serialized.product = {
            id: movement.product.id,
            name: movement.product.name,
            sku: movement.product.sku,
        };
    }

    return serialized;
}

/**
 * Stock receipts combine the optional external reference and notes into the
 * ledger's free-text `reason` so the movement history is self-describing.
 */
export function buildStockInReason(reference, notes) {
    return [reference, notes].filter(Boolean).join(" — ") || null;
}

/**
 * Re-read the product after allocation so the response reflects the final
 * counters rather than the intermediate state captured by the movement.
 */
async function readProductState(tx, productId) {
    const product = await tx.product.findUnique({
        where: { id: productId },
        select: {
            id: true,
            name: true,
            sku: true,
            onHand: true,
            reserved: true,
        },
    });

    return {
        ...product,
        available: Number(product.onHand) - Number(product.reserved),
    };
}

export async function stockIn(input) {
    const data = validateStockInInput(input);
    const reason = buildStockInReason(data.reference, data.notes);

    return prisma.$transaction(async (tx) => {
        const applied = await applyMovement(tx, {
            productId: data.productId,
            type: "STOCK_IN",
            quantity: data.quantity,
            reason,
            referenceType: "MANUAL",
            referenceId: null,
        });

        await activityService.record(tx, {
            type: "INVENTORY_RECEIPT",
            entityType: "Product",
            entityId: applied.product.id,
            summary: `Received ${data.quantity} × ${applied.product.name} (${applied.product.sku})`,
            metadata: {
                productId: applied.product.id,
                sku: applied.product.sku,
                quantity: data.quantity,
                reference: data.reference,
                notes: data.notes,
                movementId: applied.movement.id,
                onHand: applied.product.onHand,
                reserved: applied.product.reserved,
                available: applied.product.available,
            },
        });

        // A receipt can satisfy outstanding approved-invoice demand, so the
        // allocator runs in the same transaction as the stock write.
        const allocation = await allocateReservations(tx, applied.product.id);

        return {
            movement: serializeMovement(applied.movement),
            product: await readProductState(tx, applied.product.id),
            allocation,
        };
    });
}

export async function adjustStock(input) {
    const data = validateAdjustmentInput(input);

    return prisma.$transaction(async (tx) => {
        const applied = await applyMovement(tx, {
            productId: data.productId,
            type: "ADJUSTMENT",
            quantity: data.delta,
            reason: data.reason,
            referenceType: "MANUAL",
            referenceId: null,
        });

        const signedDelta = data.delta > 0 ? `+${data.delta}` : `${data.delta}`;

        await activityService.record(tx, {
            type: "INVENTORY_ADJUSTMENT",
            entityType: "Product",
            entityId: applied.product.id,
            summary: `Adjusted ${applied.product.name} (${applied.product.sku}) by ${signedDelta}: ${data.reason}`,
            metadata: {
                productId: applied.product.id,
                sku: applied.product.sku,
                delta: data.delta,
                reason: data.reason,
                movementId: applied.movement.id,
                onHand: applied.product.onHand,
                reserved: applied.product.reserved,
                available: applied.product.available,
            },
        });

        // Only a positive adjustment adds availability that can satisfy
        // outstanding approved-invoice demand.
        const allocation =
            data.delta > 0
                ? await allocateReservations(tx, applied.product.id)
                : { allocated: [], remainingShortages: [] };

        return {
            movement: serializeMovement(applied.movement),
            product: await readProductState(tx, applied.product.id),
            allocation,
        };
    });
}

/**
 * Low-stock rule: an alert requires a non-zero threshold and availability at
 * or below it. A threshold of `0` disables alerts for the product.
 */
export function isLowStock(product) {
    const threshold = Number(product?.lowStockThreshold ?? 0);

    if (threshold <= 0) return false;

    const available =
        Number(product?.onHand ?? 0) - Number(product?.reserved ?? 0);

    return available <= threshold;
}

/**
 * Read-only low-stock alert list. Products are serialized exactly like the
 * product list so the client can reuse the same availability/badge fields.
 */
export async function listAlerts() {
    const products = await prisma.product.findMany({
        where: { lowStockThreshold: { gt: 0 } },
        orderBy: [{ name: "asc" }, { id: "asc" }],
    });

    const items = products.filter(isLowStock).map(serializeProduct);

    return { items, total: items.length };
}

/**
 * Validate the optional manual-allocation payload. Omitting `productIds`
 * allocates every product; a single id or an array restricts the run.
 */
export function validateAllocationInput(input) {
    if (input === undefined || input === null) {
        return { productIds: null };
    }

    assertObject(input, "Allocation payload");

    return { productIds: normalizeProductIds(input.productIds) };
}

/**
 * Idempotent manual allocation. The allocator derives demand from what is
 * already reserved, so rerunning only reserves newly available stock.
 */
export async function allocateInventoryReservations(input) {
    const { productIds } = validateAllocationInput(input);

    return prisma.$transaction((tx) => allocateReservations(tx, productIds));
}

function normalizeDateFilter(value, field, { endOfDay = false } = {}) {
    if (value === undefined || value === null || value === "") return null;

    if (typeof value !== "string") {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    const normalized = value.trim();
    const parsed = DATE_ONLY_PATTERN.test(normalized)
        ? new Date(
              `${normalized}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`,
          )
        : new Date(normalized);

    if (Number.isNaN(parsed.getTime())) {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    return parsed;
}

export function parseMovementFilters(query = {}) {
    const productId =
        query.productId === undefined ||
        query.productId === null ||
        query.productId === ""
            ? null
            : normalizeProductId(query.productId);
    const type = normalizeMovementType(query.type);
    const from = normalizeDateFilter(query.from, "from");
    const to = normalizeDateFilter(query.to, "to", { endOfDay: true });

    if (from && to && from.getTime() > to.getTime()) {
        throw validationError("from must be on or before to", "from");
    }

    return { productId, type, from, to };
}

function buildMovementWhere(filters) {
    const where = {};

    if (filters.productId !== null) {
        where.productId = filters.productId;
    }

    if (filters.type !== null) {
        where.type = filters.type;
    }

    if (filters.from || filters.to) {
        where.createdAt = {};

        if (filters.from) {
            where.createdAt.gte = filters.from;
        }

        if (filters.to) {
            where.createdAt.lte = filters.to;
        }
    }

    return where;
}

export async function listMovements(query = {}) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const filters = parseMovementFilters(query);
    const where = buildMovementWhere(filters);

    const [total, movements] = await prisma.$transaction([
        prisma.inventoryMovement.count({ where }),
        prisma.inventoryMovement.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip,
            take,
            include: {
                product: { select: { id: true, name: true, sku: true } },
            },
        }),
    ]);

    return {
        items: movements.map(serializeMovement),
        total,
    };
}

/**
 * Read-only availability projection used by callers that must not load the
 * full product record. `available` is always derived, never stored.
 */
export async function getAvailability(productId) {
    const id = normalizeProductId(productId);

    const product = await prisma.product.findUnique({
        where: { id },
        select: { id: true, onHand: true, reserved: true },
    });

    if (!product) {
        throw notFoundError();
    }

    return {
        productId: product.id,
        onHand: product.onHand,
        reserved: product.reserved,
        available: product.onHand - product.reserved,
    };
}
