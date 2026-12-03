import { prisma } from "../../../lib/prisma.js";
import {
    DEFAULT_WARRANTY_ALERT_DAYS,
    getConfig,
} from "../../config/env.js";
import { HttpError } from "../../errors.js";
import {
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    parsePagination,
} from "../../lib/pagination.js";

/**
 * Warranty date math, creation helpers, queries, and owner overrides.
 *
 * Warranties are created when an installation completes, one per consumed
 * installation line. The same module owns the read/update API so completion
 * and the warranty endpoints share one date/status implementation.
 */

export const DEFAULT_WARRANTY_LIMIT = DEFAULT_PAGE_LIMIT;
export const MAX_WARRANTY_LIMIT = MAX_PAGE_LIMIT;
export { parsePagination };

export const WARRANTY_STATUSES = Object.freeze([
    "ACTIVE",
    "EXPIRING_SOON",
    "EXPIRED",
]);

const MAX_DURATION_MONTHS = 1_200;
const MAX_SERIAL_NUMBER_LENGTH = 200;
const MAX_NOTES_LENGTH = 2_000;
const MAX_INT = 2_147_483_647;
const DAY_MS = 24 * 60 * 60 * 1000;

const warrantyInclude = {
    product: {
        select: { id: true, name: true, sku: true },
    },
    installation: {
        select: {
            id: true,
            number: true,
            status: true,
            customerId: true,
            completedAt: true,
            customer: {
                select: { id: true, name: true, email: true, phone: true },
            },
        },
    },
};

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function notFoundError() {
    return new HttpError(404, "NOT_FOUND", "Warranty not found");
}

function hasOwn(object, field) {
    return Object.prototype.hasOwnProperty.call(object, field);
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

function normalizeDate(value, field) {
    if (value === undefined || value === null || value === "") {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    if (typeof value !== "string" && !(value instanceof Date)) {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    const date =
        value instanceof Date ? new Date(value.getTime()) : new Date(value);

    if (Number.isNaN(date.getTime())) {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    return date;
}

function normalizeAlertDays(value) {
    let normalized = value;

    if (
        typeof normalized === "string" &&
        /^\d+$/.test(normalized.trim())
    ) {
        normalized = Number(normalized.trim());
    }

    if (!Number.isInteger(normalized) || normalized < 0) {
        throw validationError(
            "alertDays must be a non-negative integer",
            "alertDays",
        );
    }

    return normalized;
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
 * Operational alert window: `WARRANTY_ALERT_DAYS`, defaulting to 30.
 * Read at call time so tests and deployments can override it via the
 * environment without re-importing the module.
 */
export function getWarrantyAlertDays() {
    return getConfig().warrantyAlertDays;
}

/**
 * Compute the documented warranty status at a point in time.
 *
 * - `EXPIRED` when `expiresAt < now`.
 * - `EXPIRING_SOON` when the expiry is at most `alertDays` away.
 * - `ACTIVE` otherwise.
 *
 * `now` and `alertDays` are injectable so the boundaries can be tested
 * without depending on the wall clock.
 */
export function computeWarrantyStatus(
    expiresAt,
    { now = new Date(), alertDays = DEFAULT_WARRANTY_ALERT_DAYS } = {},
) {
    const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
    const reference = now instanceof Date ? now : new Date(now);
    const days = normalizeAlertDays(alertDays);

    if (Number.isNaN(expiry.getTime())) {
        throw validationError("expiresAt must be a valid date", "expiresAt");
    }

    if (Number.isNaN(reference.getTime())) {
        throw validationError("now must be a valid date", "now");
    }

    if (expiry.getTime() < reference.getTime()) {
        return "EXPIRED";
    }

    if (expiry.getTime() <= reference.getTime() + days * DAY_MS) {
        return "EXPIRING_SOON";
    }

    return "ACTIVE";
}

/**
 * Build the Prisma create payload for one consumed installation line.
 */
export function buildWarrantyCreate({
    installationId,
    installationItemId,
    product,
    quantity,
    startDate,
}) {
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

export function serializeWarranty(warranty, options = {}) {
    const installation = warranty.installation;
    const now = options.now ?? new Date();
    const alertDays = options.alertDays ?? getWarrantyAlertDays();
    const status = computeWarrantyStatus(warranty.expiresAt, {
        now,
        alertDays,
    });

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
        status,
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
        ...(installation
            ? {
                  customerId: installation.customerId,
                  installation: {
                      id: installation.id,
                      number: installation.number,
                      status: installation.status,
                      customerId: installation.customerId,
                      completedAt: installation.completedAt ?? null,
                      customer: installation.customer
                          ? {
                                id: installation.customer.id,
                                name: installation.customer.name,
                                email: installation.customer.email ?? null,
                                phone: installation.customer.phone ?? null,
                            }
                          : null,
                  },
              }
            : {}),
    };
}

export function normalizeWarrantyId(id) {
    return normalizeInteger(id, "id", { min: 1 });
}

export function normalizeWarrantyStatusFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    if (typeof value !== "string") {
        throw validationError(
            `status must be one of: ${WARRANTY_STATUSES.join(", ")}`,
            "status",
        );
    }

    const normalized = value.trim().toUpperCase();

    if (!WARRANTY_STATUSES.includes(normalized)) {
        throw validationError(
            `status must be one of: ${WARRANTY_STATUSES.join(", ")}`,
            "status",
        );
    }

    return normalized;
}

export function normalizeWarrantyIdFilter(value, field) {
    if (value === undefined || value === null || value === "") return null;

    return normalizeInteger(value, field, { min: 1 });
}

export function validateUpdateWarrantyInput(input) {
    assertObject(input, "Warranty payload");

    const data = {};

    if (hasOwn(input, "startDate")) {
        data.startDate = normalizeDate(input.startDate, "startDate");
    }

    if (hasOwn(input, "durationMonths")) {
        data.durationMonths = normalizeDurationMonths(input.durationMonths);
    }

    if (hasOwn(input, "serialNumber")) {
        data.serialNumber = normalizeOptionalString(
            input.serialNumber,
            "serialNumber",
            MAX_SERIAL_NUMBER_LENGTH,
        );
    }

    if (hasOwn(input, "notes")) {
        data.notes = normalizeOptionalString(
            input.notes,
            "notes",
            MAX_NOTES_LENGTH,
        );
    }

    if (Object.keys(data).length === 0) {
        throw validationError("No updatable fields were provided", "body");
    }

    return data;
}

function buildStatusWhere(status, now, alertDays) {
    if (status === "EXPIRED") {
        return { expiresAt: { lt: now } };
    }

    if (status === "EXPIRING_SOON") {
        return {
            expiresAt: {
                gte: now,
                lte: new Date(now.getTime() + alertDays * DAY_MS),
            },
        };
    }

    // ACTIVE: strictly beyond the alert window.
    return {
        expiresAt: { gt: new Date(now.getTime() + alertDays * DAY_MS) },
    };
}

function buildWarrantyWhere({ productId, customerId }) {
    const where = {};

    if (productId !== null) where.productId = productId;
    if (customerId !== null) where.installation = { customerId };

    return where;
}

async function queryWarranties(query, { alertsOnly }) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const now = new Date();
    const alertDays = getWarrantyAlertDays();
    const status = alertsOnly
        ? null
        : normalizeWarrantyStatusFilter(query.status);

    const where = buildWarrantyWhere({
        productId: normalizeWarrantyIdFilter(query.productId, "productId"),
        customerId: normalizeWarrantyIdFilter(query.customerId, "customerId"),
    });

    if (alertsOnly) {
        // Expired and expiring warranties are exactly those at or before the
        // alert horizon.
        where.expiresAt = {
            lte: new Date(now.getTime() + alertDays * DAY_MS),
        };
    } else if (status !== null) {
        Object.assign(where, buildStatusWhere(status, now, alertDays));
    }

    const orderBy = [{ expiresAt: "asc" }, { id: "asc" }];

    const [total, warranties] = await prisma.$transaction([
        prisma.warranty.count({ where }),
        prisma.warranty.findMany({
            where,
            orderBy,
            skip,
            take,
            include: warrantyInclude,
        }),
    ]);

    return {
        items: warranties.map((warranty) =>
            serializeWarranty(warranty, { now, alertDays }),
        ),
        total,
    };
}

export async function listWarranties(query = {}) {
    return queryWarranties(query, { alertsOnly: false });
}

/**
 * In-app warranty alerts: every expired or expiring-soon warranty, soonest
 * expiry first.
 */
export async function listWarrantyAlerts(query = {}) {
    return queryWarranties(query, { alertsOnly: true });
}

export async function getWarranty(id) {
    const warrantyId = normalizeWarrantyId(id);

    const warranty = await prisma.warranty.findUnique({
        where: { id: warrantyId },
        include: warrantyInclude,
    });

    if (!warranty) {
        throw notFoundError();
    }

    return serializeWarranty(warranty);
}

export async function updateWarranty(id, input) {
    const warrantyId = normalizeWarrantyId(id);
    const data = validateUpdateWarrantyInput(input);

    try {
        const warranty = await prisma.$transaction(async (tx) => {
            const existing = await tx.warranty.findUnique({
                where: { id: warrantyId },
            });

            if (!existing) {
                throw notFoundError();
            }

            const updates = { ...data };

            if (
                hasOwn(data, "startDate") ||
                hasOwn(data, "durationMonths")
            ) {
                updates.expiresAt = computeWarrantyExpiry(
                    data.startDate ?? existing.startDate,
                    data.durationMonths ?? existing.durationMonths,
                );
            }

            return tx.warranty.update({
                where: { id: warrantyId },
                data: updates,
                include: warrantyInclude,
            });
        });

        return serializeWarranty(warranty);
    } catch (error) {
        if (error?.code === "P2025") {
            throw notFoundError();
        }

        throw error;
    }
}
