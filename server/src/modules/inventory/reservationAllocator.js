import { HttpError } from "../../errors.js";
import * as activityService from "../activity/activity.service.js";
import { applyMovement } from "./inventory.service.js";

/**
 * Reservation allocator deep module.
 *
 * The allocator owns FIFO ordering, partial reservation, shortage reporting,
 * and idempotency. Callers must pass an existing Prisma transaction client so
 * the reservation writes, ledger movements, and activity events commit or
 * roll back together with the caller's own writes.
 */

const MAX_INT = 2_147_483_647;

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function conflictError() {
    return new HttpError(
        409,
        "CONFLICT",
        "Reservation was updated concurrently; retry the allocation",
    );
}

function normalizeInteger(value, field, { min = 1, max = MAX_INT } = {}) {
    if (value === undefined || value === null || value === "") {
        throw validationError(`${field} must be a positive integer`, field);
    }

    let normalized = value;

    if (typeof normalized === "string" && /^-?\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (typeof normalized !== "number" || !Number.isInteger(normalized)) {
        throw validationError(`${field} must be a positive integer`, field);
    }

    if (normalized < min || normalized > max) {
        throw validationError(`${field} must be a positive integer`, field);
    }

    return normalized;
}

/**
 * Normalize the optional product filter.
 *
 * `undefined`/`null` means every product. A single id or an array of ids
 * restricts allocation. Duplicate ids are removed. An empty array is a valid
 * no-op filter.
 */
export function normalizeProductIds(productIds) {
    if (productIds === undefined || productIds === null) return null;

    const values = Array.isArray(productIds) ? productIds : [productIds];
    const normalized = values.map((value) =>
        normalizeInteger(value, "productIds"),
    );

    return [...new Set(normalized)];
}

/**
 * Demand for an approved invoice item.
 *
 * Existing reservations and finalized consumption both reduce the quantity
 * that still needs to be reserved.
 */
export function computeDemand(item) {
    const quantity = Number(item?.quantity ?? 0);
    const consumedQty = Number(item?.consumedQty ?? 0);
    const reservedQty = Number(item?.reservedQty ?? 0);

    return Math.max(0, quantity - consumedQty - reservedQty);
}

function availabilityFor(state) {
    return Math.max(0, state.onHand - state.reserved);
}

/**
 * Build the FIFO reservation plan without writing anything.
 *
 * `items` must already be ordered by `invoice.approvedAt`, `invoice.id`, then
 * `invoiceItem.id`. Each item is expected to include its `product` counters.
 */
export function planAllocations(items) {
    const productStates = new Map();
    const planned = [];
    const shortages = [];

    for (const item of items) {
        const productId = item.productId;
        const product = item.product ?? {};

        if (!productStates.has(productId)) {
            productStates.set(productId, {
                onHand: Number(product.onHand ?? 0),
                reserved: Number(product.reserved ?? 0),
            });
        }

        const state = productStates.get(productId);
        const demand = computeDemand(item);
        const allocate = Math.min(demand, availabilityFor(state));
        const reservedQty = Number(item.reservedQty ?? 0) + allocate;
        const remainingDemand = Math.max(
            0,
            Number(item.quantity ?? 0) -
                Number(item.consumedQty ?? 0) -
                reservedQty,
        );

        if (allocate > 0) {
            state.reserved += allocate;
            planned.push({
                item,
                quantity: allocate,
                reservedQty,
                remainingDemand,
            });
        }

        if (remainingDemand > 0) {
            shortages.push({
                item,
                quantity: remainingDemand,
                reservedQty,
                remainingDemand,
            });
        }
    }

    return { planned, shortages };
}

function assertTransactionClient(tx) {
    if (
        !tx ||
        typeof tx.invoiceItem?.findMany !== "function" ||
        typeof tx.invoiceItem?.updateMany !== "function"
    ) {
        throw new Error(
            "reservationAllocator.allocateReservations requires a Prisma transaction client",
        );
    }
}

function serializeAllocation(entry) {
    const { item, quantity, reservedQty } = entry;

    return {
        invoiceId: item.invoice.id,
        invoiceNumber: item.invoice.number,
        invoiceItemId: item.id,
        productId: item.productId,
        sku: item.product?.sku ?? null,
        productName: item.product?.name ?? null,
        quantity,
        reservedQty,
    };
}

function serializeShortage(entry) {
    const { item, quantity, reservedQty } = entry;

    return {
        invoiceId: item.invoice.id,
        invoiceNumber: item.invoice.number,
        invoiceItemId: item.id,
        productId: item.productId,
        sku: item.product?.sku ?? null,
        productName: item.product?.name ?? null,
        quantity,
        reservedQty,
        orderedQuantity: Number(item.quantity ?? 0),
        consumedQty: Number(item.consumedQty ?? 0),
    };
}

/**
 * Allocate available stock to approved invoice items in FIFO order.
 *
 * The query orders by first approval, then invoice id, then invoice item id so
 * the oldest outstanding demand is served first. Partial reservations are
 * allowed; the remaining demand is returned as a shortage.
 *
 * Idempotency comes from the demand formula: an existing `reservedQty` reduces
 * the demand, so running the allocator again only reserves newly available
 * stock. The product and invoice-item updates are guarded by the counters that
 * were read, so concurrent allocations cannot double-reserve.
 */
export async function allocateReservations(tx, productIds) {
    assertTransactionClient(tx);

    const normalizedProductIds = normalizeProductIds(productIds);

    if (normalizedProductIds !== null && normalizedProductIds.length === 0) {
        return { allocated: [], remainingShortages: [] };
    }

    const where = {
        invoice: {
            is: {
                status: "APPROVED",
                approvedAt: { not: null },
            },
        },
    };

    if (normalizedProductIds !== null) {
        where.productId = { in: normalizedProductIds };
    }

    const items = await tx.invoiceItem.findMany({
        where,
        include: {
            invoice: {
                select: {
                    id: true,
                    number: true,
                    approvedAt: true,
                },
            },
            product: {
                select: {
                    id: true,
                    name: true,
                    sku: true,
                    onHand: true,
                    reserved: true,
                },
            },
        },
        orderBy: [
            { invoice: { approvedAt: "asc" } },
            { invoiceId: "asc" },
            { id: "asc" },
        ],
    });

    const { planned, shortages } = planAllocations(items);
    const allocated = [];

    for (const entry of planned) {
        const { item, quantity, reservedQty } = entry;

        let applied;

        try {
            applied = await applyMovement(tx, {
                productId: item.productId,
                type: "RESERVE",
                quantity,
                reason: `Reserved for invoice ${item.invoice.number}`,
                referenceType: "INVOICE",
                referenceId: item.invoice.id,
            });
        } catch (error) {
            // A concurrent transaction may have reserved the availability this
            // plan was built from. That is a retryable conflict, not a data
            // integrity failure.
            if (error instanceof HttpError && error.code === "INVALID_STATE") {
                throw conflictError();
            }

            throw error;
        }

        const updated = await tx.invoiceItem.updateMany({
            where: {
                id: item.id,
                reservedQty: Number(item.reservedQty ?? 0),
            },
            data: { reservedQty },
        });

        if (updated.count !== 1) {
            throw conflictError();
        }

        await activityService.record(tx, {
            type: "INVENTORY_RESERVATION",
            entityType: "Invoice",
            entityId: item.invoice.id,
            summary: `Reserved ${quantity} × ${item.product.name} for ${item.invoice.number}`,
            metadata: {
                invoiceId: item.invoice.id,
                invoiceNumber: item.invoice.number,
                invoiceItemId: item.id,
                productId: item.productId,
                sku: item.product.sku,
                quantity,
                reservedQty,
                remainingDemand: entry.remainingDemand,
                onHand: applied.product.onHand,
                productReserved: applied.product.reserved,
                available: applied.product.available,
            },
        });

        allocated.push(serializeAllocation(entry));
    }

    return {
        allocated,
        remainingShortages: shortages.map(serializeShortage),
    };
}
