import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import {
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    parsePagination,
} from "../../lib/pagination.js";
import * as activityService from "../activity/activity.service.js";
import { formatMoney } from "../products/products.service.js";

export const DEFAULT_QUOTATION_LIMIT = DEFAULT_PAGE_LIMIT;
export const MAX_QUOTATION_LIMIT = MAX_PAGE_LIMIT;
export { parsePagination };

export const QUOTATION_STATUSES = Object.freeze([
    "DRAFT",
    "APPROVED",
    "REJECTED",
    "CONVERTED",
]);

// Keep document-number locks in a dedicated namespace so future invoice
// numbering can use its own advisory-lock namespace without colliding.
const QUOTATION_NUMBER_LOCK_NAMESPACE = 1801;

const MAX_INT = 2_147_483_647;
const MAX_MONEY = 9_999_999_999.99;
const MAX_NOTES_LENGTH = 2_000;

const quotationInclude = {
    customer: {
        select: {
            id: true,
            name: true,
            email: true,
            phone: true,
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

function notFoundError(entity = "Quotation") {
    return new HttpError(404, "NOT_FOUND", `${entity} not found`);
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

export function normalizeQuotationId(id) {
    return normalizeInteger(id, "id", { min: 1 });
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

function normalizeMoney(value, field) {
    if (typeof value !== "string" && typeof value !== "number") {
        throw validationError(
            `${field} must be a non-negative amount with at most 2 decimal places`,
            field,
        );
    }

    const normalized = String(value).trim();

    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
        throw validationError(
            `${field} must be a non-negative amount with at most 2 decimal places`,
            field,
        );
    }

    const numeric = Number(normalized);

    if (!Number.isFinite(numeric) || numeric > MAX_MONEY) {
        throw validationError(
            `${field} must be a non-negative amount with at most 2 decimal places`,
            field,
        );
    }

    return numeric.toFixed(2);
}

function normalizeOptionalDate(value, field) {
    if (value === undefined || value === null || value === "") {
        return null;
    }

    if (typeof value !== "string" && !(value instanceof Date)) {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);

    if (Number.isNaN(date.getTime())) {
        throw validationError(`${field} must be a valid ISO-8601 date`, field);
    }

    return date;
}

function normalizeRequiredDate(value, field) {
    if (value === undefined || value === null || value === "") {
        throw validationError(`${field} is required`, field);
    }

    return normalizeOptionalDate(value, field);
}

function normalizeQuotationItems(items) {
    if (!Array.isArray(items) || items.length === 0) {
        throw validationError("items must be a non-empty array", "items");
    }

    const seenProductIds = new Set();

    return items.map((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw validationError(
                `items[${index}] must be an object`,
                "items",
            );
        }

        const productId = normalizeInteger(
            item.productId,
            `items[${index}].productId`,
            { min: 1 },
        );

        if (seenProductIds.has(productId)) {
            throw validationError(
                "items must not contain duplicate products",
                "items",
            );
        }

        seenProductIds.add(productId);

        const quantity = normalizeInteger(
            item.quantity,
            `items[${index}].quantity`,
            { min: 1 },
        );

        // An omitted override falls back to the product's current price when
        // the item is written. An explicit override is snapshotted as-is.
        const unitPrice =
            item.unitPrice === undefined || item.unitPrice === null
                ? null
                : normalizeMoney(
                      item.unitPrice,
                      `items[${index}].unitPrice`,
                  );

        return { productId, quantity, unitPrice };
    });
}

export function validateCreateQuotationInput(input) {
    assertObject(input, "Quotation payload");

    return {
        customerId: normalizeInteger(input.customerId, "customerId", { min: 1 }),
        validUntil: normalizeOptionalDate(input.validUntil, "validUntil"),
        notes: normalizeOptionalString(input.notes, "notes", MAX_NOTES_LENGTH),
        items: normalizeQuotationItems(input.items),
    };
}

export function validateUpdateQuotationInput(input) {
    assertObject(input, "Quotation payload");

    const data = {};

    if (hasOwn(input, "customerId")) {
        data.customerId = normalizeInteger(input.customerId, "customerId", {
            min: 1,
        });
    }

    if (hasOwn(input, "validUntil")) {
        data.validUntil = normalizeOptionalDate(input.validUntil, "validUntil");
    }

    if (hasOwn(input, "notes")) {
        data.notes = normalizeOptionalString(
            input.notes,
            "notes",
            MAX_NOTES_LENGTH,
        );
    }

    if (hasOwn(input, "items")) {
        data.items = normalizeQuotationItems(input.items);
    }

    if (Object.keys(data).length === 0) {
        throw validationError("No updatable fields were provided", "body");
    }

    return data;
}

export function validateApprovalInput(input) {
    assertObject(input, "Approval payload");

    return {
        customerApprovedAt: normalizeRequiredDate(
            input.customerApprovedAt,
            "customerApprovedAt",
        ),
    };
}

export function validateValidityInput(input) {
    assertObject(input, "Validity payload");

    return {
        validUntil: normalizeRequiredDate(input.validUntil, "validUntil"),
    };
}

/**
 * A quotation with no `validUntil` never expires. Expiry is evaluated against
 * the current instant so approval and conversion both reject stale documents.
 */
export function isQuotationExpired(quotation, now = new Date()) {
    if (!quotation?.validUntil) return false;

    return new Date(quotation.validUntil).getTime() < now.getTime();
}

const APPROVABLE_STATUSES = Object.freeze(["DRAFT"]);
const REJECTABLE_STATUSES = Object.freeze(["DRAFT", "APPROVED"]);
const RENEWABLE_STATUSES = Object.freeze(["DRAFT", "APPROVED"]);

function assertTransition(status, allowedStatuses, message) {
    if (!allowedStatuses.includes(status)) {
        throw invalidStateError(message);
    }
}

/**
 * Build the persisted item row. The product name and resolved unit price are
 * snapshotted so later product edits never change an existing quotation.
 */
export function buildQuotationItemCreate(item, product) {
    return {
        productId: product.id,
        nameSnapshot: product.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice ?? formatMoney(product.unitPrice),
    };
}

export function computeQuotationTotal(items = []) {
    const total = items.reduce((sum, item) => {
        const unitPrice = new Prisma.Decimal(item.unitPrice ?? 0);
        return sum.plus(unitPrice.times(item.quantity));
    }, new Prisma.Decimal(0));

    return total.toFixed(2);
}

export function serializeQuotationItem(item) {
    const unitPrice = formatMoney(item.unitPrice);

    return {
        id: item.id,
        productId: item.productId,
        nameSnapshot: item.nameSnapshot,
        quantity: item.quantity,
        unitPrice,
        lineTotal: new Prisma.Decimal(unitPrice)
            .times(item.quantity)
            .toFixed(2),
    };
}

export function serializeQuotation(quotation) {
    const items = (quotation.items ?? []).map(serializeQuotationItem);
    const customer = quotation.customer
        ? {
              id: quotation.customer.id,
              name: quotation.customer.name,
              email: quotation.customer.email ?? null,
              phone: quotation.customer.phone ?? null,
          }
        : null;

    return {
        id: quotation.id,
        number: quotation.number,
        status: quotation.status,
        customerId: quotation.customerId,
        customer,
        customerApprovedAt: quotation.customerApprovedAt ?? null,
        approvedAt: quotation.approvedAt ?? null,
        validUntil: quotation.validUntil ?? null,
        notes: quotation.notes ?? null,
        items,
        itemCount: items.length,
        total: computeQuotationTotal(items),
        createdAt: quotation.createdAt,
        updatedAt: quotation.updatedAt,
    };
}

export function getQuotationYear(date = new Date()) {
    return date.getUTCFullYear();
}

export function formatQuotationNumber(year, sequence) {
    if (!Number.isInteger(year) || year < 1) {
        throw new Error("Quotation year must be a positive integer");
    }

    if (!Number.isInteger(sequence) || sequence < 1) {
        throw new Error("Quotation sequence must be a positive integer");
    }

    return `QT-${year}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Generate the next yearly quotation number inside the caller's transaction.
 * An advisory lock serialises concurrent creates for the same year so two
 * requests can never pick the same sequence.
 */
export async function nextQuotationNumber(tx, now = new Date()) {
    if (!tx || typeof tx.quotation?.findMany !== "function") {
        throw new Error(
            "nextQuotationNumber requires a Prisma transaction client",
        );
    }

    const year = getQuotationYear(now);
    const prefix = `QT-${year}-`;

    if (typeof tx.$queryRaw === "function") {
        // Prisma cannot deserialize PostgreSQL's `void` return type, so select
        // a supported integer from the locking subquery instead.
        await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${QUOTATION_NUMBER_LOCK_NAMESPACE}, ${year})) AS lock`;
    }

    const existing = await tx.quotation.findMany({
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

    return formatQuotationNumber(year, highestSequence + 1);
}

function normalizeCustomerFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    return normalizeInteger(value, "customerId", { min: 1 });
}

function normalizeStatusFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    if (typeof value !== "string") {
        throw validationError(
            `status must be one of: ${QUOTATION_STATUSES.join(", ")}`,
            "status",
        );
    }

    const normalized = value.trim().toUpperCase();

    if (!QUOTATION_STATUSES.includes(normalized)) {
        throw validationError(
            `status must be one of: ${QUOTATION_STATUSES.join(", ")}`,
            "status",
        );
    }

    return normalized;
}

function normalizeSearch(value) {
    if (value === undefined || value === null || value === "") return "";

    if (typeof value !== "string") {
        throw validationError("search must be a single string", "search");
    }

    return value.trim();
}

function buildQuotationWhere({ customerId, status, search }) {
    const where = {};

    if (customerId !== null) where.customerId = customerId;
    if (status !== null) where.status = status;

    if (search) {
        where.OR = [
            { number: { contains: search, mode: "insensitive" } },
            { customer: { name: { contains: search, mode: "insensitive" } } },
        ];
    }

    return where;
}

async function loadProducts(tx, items) {
    const productIds = items.map((item) => item.productId);
    const products = await tx.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, name: true, unitPrice: true },
    });

    const byId = new Map(products.map((product) => [product.id, product]));
    const missing = productIds.filter((productId) => !byId.has(productId));

    if (missing.length > 0) {
        throw new HttpError(
            404,
            "NOT_FOUND",
            `Product not found: ${missing.join(", ")}`,
            missing.map((productId) => ({
                field: "items",
                message: `Product ${productId} does not exist`,
            })),
        );
    }

    return byId;
}

async function requireCustomer(tx, customerId) {
    const customer = await tx.customer.findUnique({
        where: { id: customerId },
        select: { id: true, name: true },
    });

    if (!customer) {
        throw notFoundError("Customer");
    }

    return customer;
}

export async function listQuotations(query = {}) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const where = buildQuotationWhere({
        customerId: normalizeCustomerFilter(query.customerId),
        status: normalizeStatusFilter(query.status),
        search: normalizeSearch(query.search),
    });
    const orderBy = [{ createdAt: "desc" }, { id: "desc" }];

    const [total, quotations] = await prisma.$transaction([
        prisma.quotation.count({ where }),
        prisma.quotation.findMany({
            where,
            orderBy,
            skip,
            take,
            include: quotationInclude,
        }),
    ]);

    return {
        items: quotations.map(serializeQuotation),
        total,
    };
}

export async function getQuotation(id) {
    const quotationId = normalizeQuotationId(id);

    const quotation = await prisma.quotation.findUnique({
        where: { id: quotationId },
        include: quotationInclude,
    });

    if (!quotation) {
        throw notFoundError();
    }

    return serializeQuotation(quotation);
}

export async function createQuotation(input) {
    const data = validateCreateQuotationInput(input);

    return prisma.$transaction(async (tx) => {
        const customer = await requireCustomer(tx, data.customerId);
        const products = await loadProducts(tx, data.items);
        const number = await nextQuotationNumber(tx);

        const quotation = await tx.quotation.create({
            data: {
                number,
                customerId: data.customerId,
                status: "DRAFT",
                validUntil: data.validUntil,
                notes: data.notes,
                items: {
                    create: data.items.map((item) =>
                        buildQuotationItemCreate(
                            item,
                            products.get(item.productId),
                        ),
                    ),
                },
            },
            include: quotationInclude,
        });

        await activityService.record(tx, {
            type: "QUOTATION_CREATED",
            entityType: "Quotation",
            entityId: quotation.id,
            summary: `Quotation ${quotation.number} created for ${customer.name}`,
            metadata: {
                quotationNumber: quotation.number,
                customerId: customer.id,
                customerName: customer.name,
                itemCount: quotation.items.length,
                total: computeQuotationTotal(quotation.items),
            },
        });

        return serializeQuotation(quotation);
    });
}

export async function updateQuotation(id, input) {
    const quotationId = normalizeQuotationId(id);
    const data = validateUpdateQuotationInput(input);

    return prisma.$transaction(async (tx) => {
        const existing = await tx.quotation.findUnique({
            where: { id: quotationId },
            select: { id: true, status: true },
        });

        if (!existing) {
            throw notFoundError();
        }

        if (existing.status !== "DRAFT") {
            throw invalidStateError(
                "Only draft quotations can be edited",
            );
        }

        const updateData = {};

        if (data.customerId !== undefined) {
            await requireCustomer(tx, data.customerId);
            updateData.customerId = data.customerId;
        }

        if (hasOwn(data, "validUntil")) {
            updateData.validUntil = data.validUntil;
        }

        if (hasOwn(data, "notes")) {
            updateData.notes = data.notes;
        }

        let itemRows = null;

        if (data.items !== undefined) {
            const products = await loadProducts(tx, data.items);
            itemRows = data.items.map((item) =>
                buildQuotationItemCreate(item, products.get(item.productId)),
            );

            await tx.quotationItem.deleteMany({ where: { quotationId } });
        }

        const quotation = await tx.quotation.update({
            where: { id: quotationId },
            data: {
                ...updateData,
                ...(itemRows ? { items: { create: itemRows } } : {}),
            },
            include: quotationInclude,
        });

        return serializeQuotation(quotation);
    });
}

/**
 * Record the owner-confirmed customer approval. Both timestamps are captured
 * in one transition: `customerApprovedAt` comes from the request and
 * `approvedAt` is the moment the owner confirms. Expired quotations cannot be
 * approved until their validity is extended.
 */
export async function approveQuotation(id, input) {
    const quotationId = normalizeQuotationId(id);
    const data = validateApprovalInput(input);
    const approvedAt = new Date();

    return prisma.$transaction(async (tx) => {
        const existing = await tx.quotation.findUnique({
            where: { id: quotationId },
            include: quotationInclude,
        });

        if (!existing) {
            throw notFoundError();
        }

        assertTransition(
            existing.status,
            APPROVABLE_STATUSES,
            "Only draft quotations can be approved",
        );

        if (isQuotationExpired(existing, approvedAt)) {
            throw invalidStateError(
                "Quotation has expired; extend its validity before approval",
                "validUntil",
            );
        }

        const updated = await tx.quotation.updateMany({
            where: { id: quotationId, status: "DRAFT" },
            data: {
                status: "APPROVED",
                customerApprovedAt: data.customerApprovedAt,
                approvedAt,
            },
        });

        if (updated.count === 0) {
            throw invalidStateError(
                "Only draft quotations can be approved",
            );
        }

        const quotation = await tx.quotation.findUniqueOrThrow({
            where: { id: quotationId },
            include: quotationInclude,
        });

        await activityService.record(tx, {
            type: "QUOTATION_APPROVED",
            entityType: "Quotation",
            entityId: quotation.id,
            summary: `Quotation ${quotation.number} approved for ${quotation.customer.name}`,
            metadata: {
                quotationNumber: quotation.number,
                customerId: quotation.customerId,
                customerName: quotation.customer.name,
                itemCount: quotation.items.length,
                total: computeQuotationTotal(quotation.items),
                customerApprovedAt: data.customerApprovedAt.toISOString(),
                approvedAt: approvedAt.toISOString(),
            },
        });

        return serializeQuotation(quotation);
    });
}

/**
 * Rejection is terminal. Draft and approved quotations can be rejected; a
 * converted or already-rejected document cannot change status again.
 */
export async function rejectQuotation(id) {
    const quotationId = normalizeQuotationId(id);

    return prisma.$transaction(async (tx) => {
        const existing = await tx.quotation.findUnique({
            where: { id: quotationId },
            select: { id: true, status: true },
        });

        if (!existing) {
            throw notFoundError();
        }

        assertTransition(
            existing.status,
            REJECTABLE_STATUSES,
            "Only draft or approved quotations can be rejected",
        );

        const updated = await tx.quotation.updateMany({
            where: {
                id: quotationId,
                status: { in: [...REJECTABLE_STATUSES] },
            },
            data: { status: "REJECTED" },
        });

        if (updated.count === 0) {
            throw invalidStateError(
                "Only draft or approved quotations can be rejected",
            );
        }

        const quotation = await tx.quotation.findUniqueOrThrow({
            where: { id: quotationId },
            include: quotationInclude,
        });

        return serializeQuotation(quotation);
    });
}

/**
 * Extend (renew) validity for a draft or approved quotation. The new date may
 * be past or future; approval and conversion still enforce expiry at the time
 * they run. Rejected and converted quotations are terminal.
 */
export async function updateQuotationValidity(id, input) {
    const quotationId = normalizeQuotationId(id);
    const data = validateValidityInput(input);

    return prisma.$transaction(async (tx) => {
        const existing = await tx.quotation.findUnique({
            where: { id: quotationId },
            select: { id: true, status: true },
        });

        if (!existing) {
            throw notFoundError();
        }

        assertTransition(
            existing.status,
            RENEWABLE_STATUSES,
            "Validity can only be extended for draft or approved quotations",
        );

        const updated = await tx.quotation.updateMany({
            where: {
                id: quotationId,
                status: { in: [...RENEWABLE_STATUSES] },
            },
            data: { validUntil: data.validUntil },
        });

        if (updated.count === 0) {
            throw invalidStateError(
                "Validity can only be extended for draft or approved quotations",
            );
        }

        const quotation = await tx.quotation.findUniqueOrThrow({
            where: { id: quotationId },
            include: quotationInclude,
        });

        return serializeQuotation(quotation);
    });
}

