import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import { parsePagination } from "../../lib/pagination.js";
import * as activityService from "../activity/activity.service.js";
import { applyMovement } from "../inventory/inventory.service.js";
import { allocateReservations } from "../inventory/reservationAllocator.js";
import { formatMoney } from "../products/products.service.js";
import {
    isQuotationExpired,
    normalizeQuotationId,
} from "../quotations/quotations.service.js";

export const INVOICE_STATUSES = Object.freeze(["PENDING", "APPROVED", "VOID"]);

// Void is allowed before or after approval; voiding is terminal.
export const VOIDABLE_INVOICE_STATUSES = Object.freeze([
    "PENDING",
    "APPROVED",
]);

// Installations in these states still expect stock, so the invoice cannot be
// voided until they are completed or cancelled.
export const ACTIVE_INSTALLATION_STATUSES = Object.freeze([
    "PENDING",
    "SCHEDULED",
    "IN_PROGRESS",
]);

const MAX_VOID_REASON_LENGTH = 500;

// Invoice numbering uses its own advisory-lock namespace so it can never
// collide with the quotation sequence lock.
const INVOICE_NUMBER_LOCK_NAMESPACE = 1802;

const MAX_INT = 2_147_483_647;

export const invoiceInclude = {
    customer: {
        select: {
            id: true,
            name: true,
            email: true,
            phone: true,
        },
    },
    quotation: {
        select: {
            id: true,
            number: true,
        },
    },
    items: {
        orderBy: { id: "asc" },
    },
};

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function invalidStateError(message, field = "status") {
    return new HttpError(409, "INVALID_STATE", message, [
        { field, message },
    ]);
}

function conflictError() {
    return new HttpError(
        409,
        "CONFLICT",
        "Invoice stock was updated concurrently; retry the operation",
    );
}

function assertObject(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw validationError(`${label} must be an object`, "body");
    }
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

export function normalizeInvoiceId(id) {
    return normalizeInteger(id, "id", { min: 1 });
}

/**
 * Voiding requires a non-empty reason so the audit trail explains why the
 * invoice was cancelled.
 */
export function validateVoidInput(input) {
    assertObject(input, "Void payload");

    const reason = normalizeOptionalString(
        input.reason,
        "reason",
        MAX_VOID_REASON_LENGTH,
    );

    if (!reason) {
        throw validationError("reason is required to void an invoice", "reason");
    }

    return { reason };
}

/**
 * Remaining demand for an invoice line. Consumption is finalized on
 * installation completion, so it reduces the quantity that still needs to be
 * reserved.
 */
export function computeItemRemainingDemand(item) {
    return Math.max(
        0,
        Number(item?.quantity ?? 0) -
            Number(item?.consumedQty ?? 0) -
            Number(item?.reservedQty ?? 0),
    );
}

/**
 * An invoice has a shortage when it has been approved and at least one line
 * still needs stock. Pending invoices have not attempted reservation yet, and
 * void invoices keep their history but are no longer outstanding.
 */
export function computeInvoiceHasShortage(invoice) {
    if (invoice?.status !== "APPROVED") return false;

    return (invoice.items ?? []).some(
        (item) => computeItemRemainingDemand(item) > 0,
    );
}

/**
 * `outstandingReleased = releasedQty - consumedQty - returnedQty - damagedQty`.
 * A non-zero value means stock handed to an installation has not been
 * reconciled, which blocks voiding.
 */
export function computeOutstandingReleased(item) {
    return Math.max(
        0,
        Number(item?.releasedQty ?? 0) -
            Number(item?.consumedQty ?? 0) -
            Number(item?.returnedQty ?? 0) -
            Number(item?.damagedQty ?? 0),
    );
}

/**
 * Every reason an invoice cannot currently be voided. Active installations and
 * unreconciled released stock both block void, and the detail endpoint exposes
 * the list so the client can disable the action and explain why.
 */
export function computeVoidBlockers(installations = []) {
    const blockers = [];

    for (const installation of installations) {
        if (ACTIVE_INSTALLATION_STATUSES.includes(installation?.status)) {
            blockers.push({
                type: "ACTIVE_INSTALLATION",
                installationId: installation.id,
                installationNumber: installation.number ?? null,
                status: installation.status,
                message: `Invoice cannot be voided while installation ${
                    installation.number ?? installation.id
                } is ${installation.status}`,
            });
        }

        for (const item of installation?.items ?? []) {
            const outstandingReleased = computeOutstandingReleased(item);

            if (outstandingReleased > 0) {
                blockers.push({
                    type: "OUTSTANDING_RELEASED",
                    installationId: installation.id,
                    installationNumber: installation.number ?? null,
                    installationItemId: item.id,
                    outstandingReleased,
                    message: `Invoice cannot be voided while installation ${
                        installation.number ?? installation.id
                    } has ${outstandingReleased} unit(s) of released stock unreconciled`,
                });
            }
        }
    }

    return blockers;
}

/**
 * Return the first reason an invoice cannot be voided, or `null` when it is
 * safe.
 */
export function findVoidBlocker(installations = []) {
    return computeVoidBlockers(installations)[0] ?? null;
}

/**
 * The void release plan only touches the remaining reservation. Consumed,
 * returned, and damaged quantities are historical and stay untouched.
 */
export function buildReservationReleasePlan(items = []) {
    return items
        .map((item) => ({
            item,
            quantity: Number(item?.reservedQty ?? 0),
        }))
        .filter((entry) => entry.quantity > 0);
}

export async function approveInvoice(id) {
    const invoiceId = normalizeInvoiceId(id);

    return prisma.$transaction(async (tx) => {
        const existing = await tx.invoice.findUnique({
            where: { id: invoiceId },
            include: {
                ...invoiceInclude,
                installations: {
                    include: { items: true },
                },
            },
        });

        if (!existing) {
            throw new HttpError(404, "NOT_FOUND", "Invoice not found");
        }

        if (existing.status !== "PENDING") {
            throw invalidStateError("Only pending invoices can be approved");
        }

        const approvedAt = new Date();

        const claimed = await tx.invoice.updateMany({
            where: { id: invoiceId, status: "PENDING" },
            data: { status: "APPROVED", approvedAt },
        });

        if (claimed.count !== 1) {
            throw invalidStateError("Only pending invoices can be approved");
        }

        // Reservation happens in the same transaction as approval. Restricting
        // the run to the invoice's products is sufficient because the allocator
        // still serves any older approved demand for those products first.
        const productIds = [
            ...new Set(existing.items.map((item) => item.productId)),
        ];

        const allocation = await allocateReservations(tx, productIds);

        const invoice = await tx.invoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: {
                ...invoiceInclude,
                installations: {
                    include: { items: true },
                },
            },
        });

        return {
            invoice: serializeInvoice(invoice, { includeVoidability: true }),
            allocation,
        };
    });
}

export async function voidInvoice(id, input) {
    const invoiceId = normalizeInvoiceId(id);
    const data = validateVoidInput(input);

    return prisma.$transaction(async (tx) => {
        const existing = await tx.invoice.findUnique({
            where: { id: invoiceId },
            include: {
                ...invoiceInclude,
                installations: {
                    include: { items: true },
                },
            },
        });

        if (!existing) {
            throw new HttpError(404, "NOT_FOUND", "Invoice not found");
        }

        if (!VOIDABLE_INVOICE_STATUSES.includes(existing.status)) {
            throw invalidStateError(
                "Only pending or approved invoices can be voided",
            );
        }

        const blocker = findVoidBlocker(existing.installations);

        if (blocker) {
            throw invalidStateError(
                blocker.message,
                blocker.type === "OUTSTANDING_RELEASED"
                    ? "releasedQty"
                    : "status",
            );
        }

        const voidedAt = new Date();

        // Claim the transition before touching stock so two concurrent voids
        // cannot both release reservations.
        const claimed = await tx.invoice.updateMany({
            where: {
                id: invoiceId,
                status: { in: [...VOIDABLE_INVOICE_STATUSES] },
            },
            data: {
                status: "VOID",
                voidedAt,
                voidReason: data.reason,
            },
        });

        if (claimed.count !== 1) {
            throw invalidStateError(
                "Only pending or approved invoices can be voided",
            );
        }

        const plan = buildReservationReleasePlan(existing.items);
        const released = [];

        for (const { item, quantity } of plan) {
            // RETURN is the only movement that reduces `reserved` without
            // changing `onHand`, which is exactly what releasing a voided
            // invoice's reservation needs.
            await applyMovement(tx, {
                productId: item.productId,
                type: "RETURN",
                quantity,
                reason: `Released reservation for voided invoice ${existing.number}`,
                referenceType: "INVOICE",
                referenceId: existing.id,
            });

            const updated = await tx.invoiceItem.updateMany({
                where: {
                    id: item.id,
                    reservedQty: Number(item.reservedQty ?? 0),
                },
                data: { reservedQty: 0 },
            });

            if (updated.count !== 1) {
                throw conflictError();
            }

            released.push({
                invoiceItemId: item.id,
                productId: item.productId,
                quantity,
            });
        }

        // Freed availability is immediately offered to other outstanding
        // approved demand, oldest first.
        const productIds = [
            ...new Set(plan.map((entry) => entry.item.productId)),
        ];
        const allocation =
            productIds.length > 0
                ? await allocateReservations(tx, productIds)
                : { allocated: [], remainingShortages: [] };

        const totalReleased = released.reduce(
            (sum, entry) => sum + entry.quantity,
            0,
        );

        await activityService.record(tx, {
            type: "INVOICE_VOIDED",
            entityType: "Invoice",
            entityId: existing.id,
            summary: `Invoice ${existing.number} voided: ${data.reason}`,
            metadata: {
                invoiceId: existing.id,
                invoiceNumber: existing.number,
                customerId: existing.customerId,
                customerName: existing.customer?.name ?? null,
                reason: data.reason,
                itemCount: existing.items.length,
                total: computeInvoiceTotal(existing.items),
                releasedQuantity: totalReleased,
                released,
                reallocatedQuantity: allocation.allocated.reduce(
                    (sum, entry) => sum + entry.quantity,
                    0,
                ),
                voidedAt: voidedAt.toISOString(),
            },
        });

        const invoice = await tx.invoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: {
                ...invoiceInclude,
                installations: {
                    include: { items: true },
                },
            },
        });

        return {
            invoice: serializeInvoice(invoice, { includeVoidability: true }),
            allocation,
        };
    });
}

export function computeInvoiceTotal(items = []) {
    const total = items.reduce((sum, item) => {
        const unitPrice = new Prisma.Decimal(item.unitPrice ?? 0);
        return sum.plus(unitPrice.times(item.quantity));
    }, new Prisma.Decimal(0));

    return total.toFixed(2);
}

export function serializeInvoiceItem(item, invoiceStatus) {
    const unitPrice = formatMoney(item.unitPrice);
    const remainingDemand = computeItemRemainingDemand(item);

    return {
        id: item.id,
        productId: item.productId,
        nameSnapshot: item.nameSnapshot,
        quantity: item.quantity,
        unitPrice,
        lineTotal: new Prisma.Decimal(unitPrice)
            .times(item.quantity)
            .toFixed(2),
        reservedQty: Number(item.reservedQty ?? 0),
        consumedQty: Number(item.consumedQty ?? 0),
        returnedQty: Number(item.returnedQty ?? 0),
        damagedQty: Number(item.damagedQty ?? 0),
        remainingDemand,
        hasShortage: invoiceStatus === "APPROVED" && remainingDemand > 0,
    };
}

export function serializeInvoice(invoice, { includeVoidability = false } = {}) {
    const items = (invoice.items ?? []).map((item) =>
        serializeInvoiceItem(item, invoice.status),
    );

    const aggregates = items.reduce(
        (totals, item) => ({
            reservedQty: totals.reservedQty + item.reservedQty,
            consumedQty: totals.consumedQty + item.consumedQty,
            returnedQty: totals.returnedQty + item.returnedQty,
            damagedQty: totals.damagedQty + item.damagedQty,
        }),
        {
            reservedQty: 0,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
        },
    );

    const customer = invoice.customer
        ? {
              id: invoice.customer.id,
              name: invoice.customer.name,
              email: invoice.customer.email ?? null,
              phone: invoice.customer.phone ?? null,
          }
        : null;

    const serialized = {
        id: invoice.id,
        number: invoice.number,
        status: invoice.status,
        customerId: invoice.customerId,
        customer,
        quotationId: invoice.quotationId ?? null,
        quotationNumber: invoice.quotation?.number ?? null,
        approvedAt: invoice.approvedAt ?? null,
        voidedAt: invoice.voidedAt ?? null,
        voidReason: invoice.voidReason ?? null,
        items,
        itemCount: items.length,
        total: computeInvoiceTotal(items),
        ...aggregates,
        hasShortage: computeInvoiceHasShortage(invoice),
        createdAt: invoice.createdAt,
        updatedAt: invoice.updatedAt,
    };

    if (includeVoidability) {
        const voidBlockers = computeVoidBlockers(invoice.installations);

        serialized.canVoid =
            VOIDABLE_INVOICE_STATUSES.includes(invoice.status) &&
            voidBlockers.length === 0;
        serialized.voidBlockers = voidBlockers;
    }

    return serialized;
}

/**
 * Copy a quotation item into a new invoice item. Name and price come from the
 * stored quotation snapshot, never from the live product.
 */
export function buildInvoiceItemCreate(item) {
    return {
        productId: item.productId,
        nameSnapshot: item.nameSnapshot,
        quantity: item.quantity,
        unitPrice: formatMoney(item.unitPrice),
    };
}

export function getInvoiceYear(date = new Date()) {
    return date.getUTCFullYear();
}

export function formatInvoiceNumber(year, sequence) {
    if (!Number.isInteger(year) || year < 1) {
        throw new Error("Invoice year must be a positive integer");
    }

    if (!Number.isInteger(sequence) || sequence < 1) {
        throw new Error("Invoice sequence must be a positive integer");
    }

    return `INV-${year}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Generate the next yearly invoice number inside the caller's transaction.
 * The advisory lock serialises concurrent conversions for the same year.
 */
export async function nextInvoiceNumber(tx, now = new Date()) {
    if (!tx || typeof tx.invoice?.findMany !== "function") {
        throw new Error("nextInvoiceNumber requires a Prisma transaction client");
    }

    const year = getInvoiceYear(now);
    const prefix = `INV-${year}-`;

    if (typeof tx.$queryRaw === "function") {
        await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${INVOICE_NUMBER_LOCK_NAMESPACE}, ${year})) AS lock`;
    }

    const existing = await tx.invoice.findMany({
        where: { number: { startsWith: prefix } },
        select: { number: true },
    });

    let highestSequence = 0;

    for (const row of existing) {
        const suffix = row.number.slice(prefix.length);

        if (/^\d+$/.test(suffix)) {
            highestSequence = Math.max(highestSequence, Number(suffix));
        }
    }

    return formatInvoiceNumber(year, highestSequence + 1);
}

function normalizeCustomerFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    return normalizeInteger(value, "customerId", { min: 1 });
}

function normalizeStatusFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    if (typeof value !== "string") {
        throw validationError(
            `status must be one of: ${INVOICE_STATUSES.join(", ")}`,
            "status",
        );
    }

    const normalized = value.trim().toUpperCase();

    if (!INVOICE_STATUSES.includes(normalized)) {
        throw validationError(
            `status must be one of: ${INVOICE_STATUSES.join(", ")}`,
            "status",
        );
    }

    return normalized;
}

export function normalizeShortageFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;

    throw validationError("shortage must be true or false", "shortage");
}

function buildInvoiceWhere({ customerId, status }) {
    const where = {};

    if (customerId !== null) where.customerId = customerId;
    if (status !== null) where.status = status;

    return where;
}

export async function listInvoices(query = {}) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const where = buildInvoiceWhere({
        customerId: normalizeCustomerFilter(query.customerId),
        status: normalizeStatusFilter(query.status),
    });
    const shortage = normalizeShortageFilter(query.shortage);
    const orderBy = [{ createdAt: "desc" }, { id: "desc" }];

    if (shortage === null) {
        const [total, invoices] = await prisma.$transaction([
            prisma.invoice.count({ where }),
            prisma.invoice.findMany({
                where,
                orderBy,
                skip,
                take,
                include: invoiceInclude,
            }),
        ]);

        return {
            items: invoices.map(serializeInvoice),
            total,
        };
    }

    // Shortage is derived from several counters, so it cannot be expressed as
    // a Prisma `where` clause. Filter in memory before applying pagination.
    const invoices = await prisma.invoice.findMany({
        where,
        orderBy,
        include: invoiceInclude,
    });

    const filtered = invoices.filter(
        (invoice) => computeInvoiceHasShortage(invoice) === shortage,
    );

    return {
        items: filtered.slice(skip, skip + take).map(serializeInvoice),
        total: filtered.length,
    };
}

export async function getInvoice(id) {
    const invoiceId = normalizeInvoiceId(id);

    const invoice = await prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: {
            ...invoiceInclude,
            installations: {
                include: { items: true },
            },
        },
    });

    if (!invoice) {
        throw new HttpError(404, "NOT_FOUND", "Invoice not found");
    }

    return serializeInvoice(invoice, { includeVoidability: true });
}

/**
 * Convert an approved, unconverted, unexpired quotation into a PENDING
 * invoice. The quotation status change is guarded so two concurrent requests
 * cannot both produce an invoice.
 */
export async function convertQuotation(id) {
    const quotationId = normalizeQuotationId(id);

    return prisma.$transaction(async (tx) => {
        const quotation = await tx.quotation.findUnique({
            where: { id: quotationId },
            include: {
                customer: {
                    select: { id: true, name: true },
                },
                items: {
                    orderBy: { id: "asc" },
                },
            },
        });

        if (!quotation) {
            throw new HttpError(404, "NOT_FOUND", "Quotation not found");
        }

        if (quotation.status === "CONVERTED") {
            throw invalidStateError("Quotation has already been converted");
        }

        if (quotation.status !== "APPROVED") {
            throw invalidStateError(
                "Only approved quotations can be converted",
            );
        }

        if (isQuotationExpired(quotation)) {
            throw invalidStateError(
                "Quotation has expired; extend its validity before conversion",
                "validUntil",
            );
        }

        const claimed = await tx.quotation.updateMany({
            where: { id: quotationId, status: "APPROVED" },
            data: { status: "CONVERTED" },
        });

        if (claimed.count !== 1) {
            throw invalidStateError("Quotation has already been converted");
        }

        const number = await nextInvoiceNumber(tx);

        const invoice = await tx.invoice.create({
            data: {
                number,
                customerId: quotation.customerId,
                quotationId: quotation.id,
                status: "PENDING",
                items: {
                    create: quotation.items.map(buildInvoiceItemCreate),
                },
            },
            include: invoiceInclude,
        });

        const total = computeInvoiceTotal(invoice.items);

        await activityService.record(tx, {
            type: "INVOICE_ISSUED",
            entityType: "Invoice",
            entityId: invoice.id,
            summary: `Invoice ${invoice.number} issued for ${quotation.customer.name}`,
            metadata: {
                invoiceId: invoice.id,
                invoiceNumber: invoice.number,
                quotationId: quotation.id,
                quotationNumber: quotation.number,
                customerId: quotation.customerId,
                customerName: quotation.customer.name,
                itemCount: invoice.items.length,
                total,
            },
        });

        return serializeInvoice(invoice);
    });
}
