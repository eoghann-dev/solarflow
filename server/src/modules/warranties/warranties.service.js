import { HttpError } from "../../errors.js";

/**
 * Warranty date math and creation helpers.
 *
 * Warranties are created when an installation completes, one per consumed
 * installation line. T33 extends this module with reads, updates, and status
 * queries; the date helpers and creation path stay here so completion and the
 * warranty API share one implementation.
 */

const MAX_DURATION_MONTHS = 1_200;

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

export function normalizeDurationMonths(value, field = "durationMonths") {
    let normalized = value;

    if (typeof normalized === "string" && /^\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (!Number.isInteger(normalized) || normalized < 0) {
        throw validationError(`${field} must be a non-negative integer`, field);
    }

    if (normalized > MAX_DURATION_MONTHS) {
        throw validationError(
            `${field} must be at most ${MAX_DURATION_MONTHS}`,
            field,
        );
    }

    return normalized;
}

/**
 * Add calendar months in UTC, clamping to the last day of the target month.
 * For example, 31 January + 1 month becomes 28/29 February.
 */
export function addCalendarMonths(value, months) {
    const start = value instanceof Date ? value : new Date(value);

    if (Number.isNaN(start.getTime())) {
        throw validationError("startDate must be a valid date", "startDate");
    }

    const duration = normalizeDurationMonths(months);

    const targetYear = start.getUTCFullYear();
    const targetMonth = start.getUTCMonth() + duration;
    const day = start.getUTCDate();

    // Build the first of the target month so the JS Date constructor does not
    // roll a 31st into the following month before clamping.
    const firstOfMonth = new Date(
        Date.UTC(
            targetYear,
            targetMonth,
            1,
            start.getUTCHours(),
            start.getUTCMinutes(),
            start.getUTCSeconds(),
            start.getUTCMilliseconds(),
        ),
    );

    const lastDay = new Date(
        Date.UTC(
            firstOfMonth.getUTCFullYear(),
            firstOfMonth.getUTCMonth() + 1,
            0,
        ),
    ).getUTCDate();

    firstOfMonth.setUTCDate(Math.min(day, lastDay));

    return firstOfMonth;
}

export function computeWarrantyExpiry(startDate, durationMonths) {
    return addCalendarMonths(startDate, durationMonths);
}

/**
 * Build the Prisma create payload for one consumed installation line.
 */
export function buildWarrantyCreate({ installationId, installationItemId, product, quantity, startDate }) {
    const durationMonths = normalizeDurationMonths(
        product?.defaultWarrantyMonths ?? 0,
    );
    const expiresAt = computeWarrantyExpiry(startDate, durationMonths);

    return {
        installationId,
        installationItemId,
        productId: product.id,
        quantity,
        startDate,
        durationMonths,
        expiresAt,
    };
}

/**
 * Create the warranties for every consumed line of a completing installation.
 * The caller supplies the transaction client so warranty rows commit with the
 * completion, stock deductions, and activity event.
 */
export async function createForInstallation(tx, installation, completedAt) {
    if (!tx || typeof tx.warranty?.create !== "function") {
        throw new Error(
            "warrantiesService.createForInstallation requires a Prisma transaction client",
        );
    }

    const created = [];

    for (const item of installation.items ?? []) {
        const quantity = Number(item.consumedQty ?? 0);

        if (quantity <= 0) continue;

        const warranty = await tx.warranty.create({
            data: buildWarrantyCreate({
                installationId: installation.id,
                installationItemId: item.id,
                product: item.product,
                quantity,
                startDate: completedAt,
            }),
        });

        created.push(warranty);
    }

    return created;
}

export function serializeWarranty(warranty) {
    return {
        id: warranty.id,
        installationId: warranty.installationId,
        installationItemId: warranty.installationItemId,
        productId: warranty.productId,
        quantity: warranty.quantity,
        serialNumber: warranty.serialNumber ?? null,
        startDate: warranty.startDate,
        durationMonths: warranty.durationMonths,
        expiresAt: warranty.expiresAt,
        notes: warranty.notes ?? null,
        createdAt: warranty.createdAt,
        updatedAt: warranty.updatedAt,
        ...(warranty.product
            ? {
                  product: {
                      id: warranty.product.id,
                      name: warranty.product.name,
                      sku: warranty.product.sku,
                  },
              }
            : {}),
    };
}
