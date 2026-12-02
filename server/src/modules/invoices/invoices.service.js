import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import { parsePagination } from "../../lib/pagination.js";
import * as activityService from "../activity/activity.service.js";
import { formatMoney } from "../products/products.service.js";
import {
    isQuotationExpired,
    normalizeQuotationId,
} from "../quotations/quotations.service.js";

export const INVOICE_STATUSES = Object.freeze(["PENDING", "APPROVED", "VOID"]);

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

export function serializeInvoice(invoice) {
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

    return {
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
        include: invoiceInclude,
    });

    if (!invoice) {
        throw new HttpError(404, "NOT_FOUND", "Invoice not found");
    }

    return serializeInvoice(invoice);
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
