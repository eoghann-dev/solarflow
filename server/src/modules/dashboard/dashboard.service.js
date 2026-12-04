import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../lib/prisma.js";
import { getConfig } from "../../config/env.js";
import { HttpError } from "../../errors.js";
import * as activityService from "../activity/activity.service.js";
import { computeInvoiceHasShortage } from "../invoices/invoices.service.js";
import {
    ACTIVE_INSTALLATION_STATUSES,
} from "../installations/installations.service.js";

/**
 * Live operational summary for the dashboard.
 *
 * Counts are derived from the module tables at read time; nothing is stored as
 * a dashboard figure. Recent activity is read from the append-only Activity
 * feed so the dashboard never queries the document modules for its feed.
 */

export const DEFAULT_DASHBOARD_ACTIVITY_LIMIT = 10;
export const MAX_DASHBOARD_ACTIVITY_LIMIT = 100;

// A quotation is pending until it is either rejected or converted. Approved
// quotations still need the owner to convert them, so they remain pending.
export const PENDING_QUOTATION_STATUSES = Object.freeze([
    "DRAFT",
    "APPROVED",
]);

// Payments are explicitly outside the MVP. The type stays reserved in the
// schema, but the dashboard feed must never surface a payment event.
export const DASHBOARD_EXCLUDED_ACTIVITY_TYPES = Object.freeze([
    "PAYMENT_RECORDED",
]);

const DAY_MS = 24 * 60 * 60 * 1000;

const productSummarySelect = {
    onHand: true,
    reserved: true,
    lowStockThreshold: true,
    unitCost: true,
};

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

/**
 * Validate the optional `limit` query used for the recent-activity list.
 * Defaults to 10 rows and never allows more than the documented maximum.
 */
export function normalizeDashboardActivityLimit(limit) {
    if (limit === undefined || limit === null || limit === "") {
        return DEFAULT_DASHBOARD_ACTIVITY_LIMIT;
    }

    let normalized = limit;

    if (typeof normalized === "string" && /^\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (!Number.isInteger(normalized) || normalized < 1) {
        throw validationError(
            "limit must be a positive integer",
            "limit",
        );
    }

    if (normalized > MAX_DASHBOARD_ACTIVITY_LIMIT) {
        throw validationError(
            `limit must not exceed ${MAX_DASHBOARD_ACTIVITY_LIMIT}`,
            "limit",
        );
    }

    return normalized;
}

/**
 * Availability is always derived: `onHand - reserved`.
 */
export function computeDashboardAvailability(product) {
    return (
        Number(product?.onHand ?? 0) - Number(product?.reserved ?? 0)
    );
}

/**
 * A product is low on stock only while its threshold is enabled (non-zero) and
 * its available quantity is at or below that threshold.
 */
export function isDashboardLowStockProduct(product) {
    const threshold = Number(product?.lowStockThreshold ?? 0);
    const available = computeDashboardAvailability(product);

    return threshold > 0 && available <= threshold;
}

export function countLowStockProducts(products = []) {
    return products.filter(isDashboardLowStockProduct).length;
}

/**
 * Inventory value uses unit cost, per `ASM-04`: `sum(unitCost * onHand)`.
 * The result is a two-decimal money string, matching the API convention.
 */
export function computeInventoryValue(products = []) {
    const total = products.reduce((sum, product) => {
        const unitCost = new Prisma.Decimal(product?.unitCost ?? 0);
        return sum.plus(unitCost.times(Number(product?.onHand ?? 0)));
    }, new Prisma.Decimal(0));

    return total.toFixed(2);
}

/**
 * Count approved invoices that still have unresolved demand. Pending and void
 * invoices are not shortages because they are not outstanding.
 */
export function countInvoiceShortages(invoices = []) {
    return invoices.filter(computeInvoiceHasShortage).length;
}

/**
 * The alert horizon for warranties: expired warranties and warranties expiring
 * within `WARRANTY_ALERT_DAYS`. This matches `GET /api/alerts/warranties`.
 */
export function getWarrantyAlertHorizon({
    now = new Date(),
    alertDays = getConfig().warrantyAlertDays,
} = {}) {
    const reference = now instanceof Date ? now : new Date(now);
    const days = Number(alertDays ?? 0);

    return new Date(reference.getTime() + days * DAY_MS);
}

/**
 * Keep the user-facing feed free of reserved payment events even if one is
 * ever written by mistake.
 */
export function filterDashboardActivity(rows = []) {
    return rows.filter(
        (row) => !DASHBOARD_EXCLUDED_ACTIVITY_TYPES.includes(row?.type),
    );
}

/**
 * Build the dashboard summary from live module data.
 *
 * Response shape (per `docs/04-api-spec.md`):
 * `{ inventoryValue, lowStockCount, activeInstallations, pendingQuotations,
 *    invoiceShortages, expiringWarranties, recentActivity }`
 */
export async function getDashboardSummary(query = {}) {
    const activityLimit = normalizeDashboardActivityLimit(query.limit);
    const warrantyHorizon = getWarrantyAlertHorizon();

    const [
        products,
        activeInstallations,
        pendingQuotations,
        approvedInvoices,
        expiringWarranties,
    ] = await prisma.$transaction([
        prisma.product.findMany({ select: productSummarySelect }),
        prisma.installation.count({
            where: {
                status: { in: [...ACTIVE_INSTALLATION_STATUSES] },
            },
        }),
        prisma.quotation.count({
            where: { status: { in: [...PENDING_QUOTATION_STATUSES] } },
        }),
        prisma.invoice.findMany({
            where: { status: "APPROVED" },
            select: {
                id: true,
                status: true,
                items: {
                    select: {
                        quantity: true,
                        consumedQty: true,
                        reservedQty: true,
                    },
                },
            },
        }),
        prisma.warranty.count({
            where: { expiresAt: { lte: warrantyHorizon } },
        }),
    ]);

    const recentActivity = filterDashboardActivity(
        await activityService.list(activityLimit),
    );

    return {
        inventoryValue: computeInventoryValue(products),
        lowStockCount: countLowStockProducts(products),
        activeInstallations,
        pendingQuotations,
        invoiceShortages: countInvoiceShortages(approvedInvoices),
        expiringWarranties,
        recentActivity,
    };
}
