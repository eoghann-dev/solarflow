import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import { parsePagination } from "../../lib/pagination.js";
import * as activityService from "../activity/activity.service.js";
import { allocateReservations } from "../inventory/reservationAllocator.js";
import { applyMovement } from "../inventory/inventory.service.js";
import { createForInstallation, serializeWarranty } from "../warranties/warranties.service.js";

export const INSTALLATION_STATUSES = Object.freeze([
    "PENDING",
    "SCHEDULED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
]);

export const ACTIVE_INSTALLATION_STATUSES = Object.freeze([
    "PENDING",
    "SCHEDULED",
    "IN_PROGRESS",
]);

// PATCH only moves an installation forward to IN_PROGRESS. The terminal states
// are owned by /complete and /cancel so inventory reconciliation cannot be
// bypassed with a plain status update.
export const PATCHABLE_STATUSES = Object.freeze([
    "PENDING",
    "SCHEDULED",
    "IN_PROGRESS",
]);

const FORWARD_TRANSITIONS = Object.freeze({
    PENDING: "SCHEDULED",
    SCHEDULED: "IN_PROGRESS",
});

const INSTALLATION_NUMBER_LOCK_NAMESPACE = 1803;
const MAX_INT = 2_147_483_647;
const MAX_NOTES_LENGTH = 2_000;
const MAX_REASON_LENGTH = 500;

const productSelect = {
    id: true,
    name: true,
    sku: true,
    onHand: true,
    reserved: true,
    defaultWarrantyMonths: true,
};

const installationListInclude = {
    customer: {
        select: { id: true, name: true, email: true, phone: true },
    },
    invoice: {
        select: { id: true, number: true, status: true },
    },
    items: {
        orderBy: { id: "asc" },
        include: {
            product: { select: productSelect },
            invoiceItem: {
                select: {
                    id: true,
                    invoiceId: true,
                    productId: true,
                    quantity: true,
                    reservedQty: true,
                    consumedQty: true,
                    returnedQty: true,
                    damagedQty: true,
                },
            },
        },
    },
};

const installationDetailInclude = {
    ...installationListInclude,
    warranties: {
        orderBy: { id: "asc" },
        include: {
            product: { select: { id: true, name: true, sku: true } },
        },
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
        "Installation stock was updated concurrently; retry the operation",
    );
}

function notFoundError(entity = "Installation") {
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

export function normalizeInstallationId(id) {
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

function normalizeStatus(value, field = "status") {
    if (typeof value !== "string") {
        throw validationError(
            `status must be one of: ${INSTALLATION_STATUSES.join(", ")}`,
            field,
        );
    }

    const normalized = value.trim().toUpperCase();

    if (!INSTALLATION_STATUSES.includes(normalized)) {
        throw validationError(
            `status must be one of: ${INSTALLATION_STATUSES.join(", ")}`,
            field,
        );
    }

    return normalized;
}

function normalizeCreateItem(item, index) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw validationError(`items[${index}] must be an object`, "items");
    }

    const quantity = normalizeInteger(
        item.quantity,
        `items[${index}].quantity`,
        { min: 1 },
    );

    const hasInvoiceItemId =
        item.invoiceItemId !== undefined &&
        item.invoiceItemId !== null &&
        item.invoiceItemId !== "";

    if (hasInvoiceItemId) {
        return {
            type: "invoice",
            invoiceItemId: normalizeInteger(
                item.invoiceItemId,
                `items[${index}].invoiceItemId`,
                { min: 1 },
            ),
            quantity,
        };
    }

    return {
        type: "standalone",
        productId: normalizeInteger(
            item.productId,
            `items[${index}].productId`,
            { min: 1 },
        ),
        quantity,
    };
}

export function validateCreateInstallationInput(input) {
    assertObject(input, "Installation payload");

    if (!Array.isArray(input.items) || input.items.length === 0) {
        throw validationError("items must be a non-empty array", "items");
    }

    const items = input.items.map(normalizeCreateItem);
    const types = new Set(items.map((item) => item.type));

    if (types.size > 1) {
        throw validationError(
            "An installation cannot mix invoice-backed and standalone items",
            "items",
        );
    }

    const invoiceId =
        input.invoiceId === undefined ||
        input.invoiceId === null ||
        input.invoiceId === ""
            ? null
            : normalizeInteger(input.invoiceId, "invoiceId", { min: 1 });

    if (invoiceId !== null && items[0].type !== "invoice") {
        throw validationError(
            "Invoice-backed installations must use invoiceItemId items",
            "items",
        );
    }

    if (invoiceId === null && items[0].type !== "standalone") {
        throw validationError(
            "Standalone installations must use productId items",
            "items",
        );
    }

    const seen = new Set();

    for (const item of items) {
        const key =
            item.type === "invoice"
                ? `invoice-item:${item.invoiceItemId}`
                : `product:${item.productId}`;

        if (seen.has(key)) {
            throw validationError(
                item.type === "invoice"
                    ? "items must not repeat an invoice item"
                    : "items must not contain duplicate products",
                "items",
            );
        }

        seen.add(key);
    }

    return {
        customerId: normalizeInteger(input.customerId, "customerId", {
            min: 1,
        }),
        invoiceId,
        scheduledFor: normalizeOptionalDate(
            input.scheduledFor,
            "scheduledFor",
        ),
        notes: normalizeOptionalString(input.notes, "notes", MAX_NOTES_LENGTH),
        items,
    };
}

export function validateUpdateInstallationInput(input) {
    assertObject(input, "Installation payload");

    const data = {};

    if (hasOwn(input, "status")) {
        data.status = normalizeStatus(input.status);
    }

    if (hasOwn(input, "scheduledFor")) {
        data.scheduledFor = normalizeOptionalDate(
            input.scheduledFor,
            "scheduledFor",
        );
    }

    if (hasOwn(input, "notes")) {
        data.notes = normalizeOptionalString(input.notes, "notes", MAX_NOTES_LENGTH);
    }

    if (Object.keys(data).length === 0) {
        throw validationError("No updatable fields were provided", "body");
    }

    return data;
}

export function validateCancelInput(input) {
    if (input === undefined || input === null) {
        return { reason: null };
    }

    assertObject(input, "Cancellation payload");

    return {
        reason: normalizeOptionalString(
            input.reason,
            "reason",
            MAX_REASON_LENGTH,
        ),
    };
}

function normalizeActionItems(input, { requireReason = false } = {}) {
    assertObject(input, "Action payload");

    if (!Array.isArray(input.items) || input.items.length === 0) {
        throw validationError("items must be a non-empty array", "items");
    }

    const seen = new Set();

    return input.items.map((entry, index) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            throw validationError(`items[${index}] must be an object`, "items");
        }

        const itemId = normalizeInteger(
            entry.itemId,
            `items[${index}].itemId`,
            { min: 1 },
        );

        if (seen.has(itemId)) {
            throw validationError(
                "items must not repeat an installation item",
                "items",
            );
        }

        seen.add(itemId);

        const quantity = normalizeInteger(
            entry.quantity,
            `items[${index}].quantity`,
            { min: 1 },
        );

        const reason = requireReason
            ? normalizeOptionalString(
                  entry.reason,
                  `items[${index}].reason`,
                  MAX_REASON_LENGTH,
              )
            : null;

        if (requireReason && !reason) {
            throw validationError(
                `items[${index}].reason is required for damage`,
                `items[${index}].reason`,
            );
        }

        return { itemId, quantity, reason };
    });
}

export function validateActionInput(input) {
    return { items: normalizeActionItems(input) };
}

export function validateDamageInput(input) {
    return { items: normalizeActionItems(input, { requireReason: true }) };
}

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
 * How many units can still be released for a line.
 *
 * Invoice-backed lines are limited by the invoice reservation and by the
 * planned line quantity. Standalone lines have no reservation, so only the
 * planned quantity caps the action; the server additionally checks availability
 * when the movement is applied.
 */
export function computeReleasable(item) {
    const plannedRemaining = Math.max(
        0,
        Number(item?.quantity ?? 0) - Number(item?.releasedQty ?? 0),
    );

    if (item?.invoiceItemId === null || item?.invoiceItemId === undefined) {
        return plannedRemaining;
    }

    const invoiceItem = item.invoiceItem;

    if (!invoiceItem) return 0;

    const reservedBased = Math.max(
        0,
        Number(invoiceItem.reservedQty ?? 0) - computeOutstandingReleased(item),
    );

    return Math.min(reservedBased, plannedRemaining);
}

export function serializeInstallationItem(item) {
    const invoiceItem = item.invoiceItem ?? null;

    return {
        id: item.id,
        installationId: item.installationId,
        productId: item.productId,
        product: item.product
            ? {
                  id: item.product.id,
                  name: item.product.name,
                  sku: item.product.sku,
                  onHand: item.product.onHand,
                  reserved: item.product.reserved,
                  available:
                      Number(item.product.onHand ?? 0) -
                      Number(item.product.reserved ?? 0),
                  defaultWarrantyMonths: item.product.defaultWarrantyMonths,
              }
            : null,
        invoiceItemId: item.invoiceItemId ?? null,
        isStandalone: (item.invoiceItemId ?? null) === null,
        quantity: item.quantity,
        releasedQty: Number(item.releasedQty ?? 0),
        consumedQty: Number(item.consumedQty ?? 0),
        returnedQty: Number(item.returnedQty ?? 0),
        damagedQty: Number(item.damagedQty ?? 0),
        outstandingReleased: computeOutstandingReleased(item),
        releasable: computeReleasable(item),
        invoiceItem: invoiceItem
            ? {
                  id: invoiceItem.id,
                  invoiceId: invoiceItem.invoiceId,
                  productId: invoiceItem.productId,
                  quantity: invoiceItem.quantity,
                  reservedQty: Number(invoiceItem.reservedQty ?? 0),
                  consumedQty: Number(invoiceItem.consumedQty ?? 0),
                  returnedQty: Number(invoiceItem.returnedQty ?? 0),
                  damagedQty: Number(invoiceItem.damagedQty ?? 0),
              }
            : null,
        warranties: Array.isArray(item.warranties)
            ? item.warranties.map(serializeWarranty)
            : undefined,
    };
}

export function serializeInstallation(installation) {
    const items = (installation.items ?? []).map(serializeInstallationItem);

    const totals = items.reduce(
        (sum, item) => ({
            quantity: sum.quantity + item.quantity,
            releasedQty: sum.releasedQty + item.releasedQty,
            consumedQty: sum.consumedQty + item.consumedQty,
            returnedQty: sum.returnedQty + item.returnedQty,
            damagedQty: sum.damagedQty + item.damagedQty,
            outstandingReleased:
                sum.outstandingReleased + item.outstandingReleased,
        }),
        {
            quantity: 0,
            releasedQty: 0,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
            outstandingReleased: 0,
        },
    );

    return {
        id: installation.id,
        number: installation.number,
        status: installation.status,
        customerId: installation.customerId,
        customer: installation.customer
            ? {
                  id: installation.customer.id,
                  name: installation.customer.name,
                  email: installation.customer.email ?? null,
                  phone: installation.customer.phone ?? null,
              }
            : null,
        invoiceId: installation.invoiceId ?? null,
        invoice: installation.invoice
            ? {
                  id: installation.invoice.id,
                  number: installation.invoice.number,
                  status: installation.invoice.status,
              }
            : null,
        scheduledFor: installation.scheduledFor ?? null,
        completedAt: installation.completedAt ?? null,
        notes: installation.notes ?? null,
        items,
        itemCount: items.length,
        ...totals,
        warranties: Array.isArray(installation.warranties)
            ? installation.warranties.map(serializeWarranty)
            : [],
        createdAt: installation.createdAt,
        updatedAt: installation.updatedAt,
    };
}

export function formatInstallationNumber(sequence) {
    if (!Number.isInteger(sequence) || sequence < 1) {
        throw new Error("Installation sequence must be a positive integer");
    }

    return `INS-${String(sequence).padStart(4, "0")}`;
}

/**
 * Generate the next global installation number inside the caller's
 * transaction. `INS-0001` has no year component, so one advisory lock key
 * serialises every create.
 */
export async function nextInstallationNumber(tx) {
    if (!tx || typeof tx.installation?.findMany !== "function") {
        throw new Error(
            "nextInstallationNumber requires a Prisma transaction client",
        );
    }

    if (typeof tx.$queryRaw === "function") {
        await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${INSTALLATION_NUMBER_LOCK_NAMESPACE}, 0)) AS lock`;
    }

    const existing = await tx.installation.findMany({
        where: { number: { startsWith: "INS-" } },
        select: { number: true },
    });

    let highestSequence = 0;

    for (const row of existing) {
        const suffix = row.number.slice(4);

        if (/^\d+$/.test(suffix)) {
            highestSequence = Math.max(highestSequence, Number(suffix));
        }
    }

    return formatInstallationNumber(highestSequence + 1);
}

function normalizeCustomerFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    return normalizeInteger(value, "customerId", { min: 1 });
}

function normalizeStatusFilter(value) {
    if (value === undefined || value === null || value === "") return null;

    return normalizeStatus(value);
}

function buildInstallationWhere({ customerId, status }) {
    const where = {};

    if (customerId !== null) where.customerId = customerId;
    if (status !== null) where.status = status;

    return where;
}

export async function listInstallations(query = {}) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const where = buildInstallationWhere({
        customerId: normalizeCustomerFilter(query.customerId),
        status: normalizeStatusFilter(query.status),
    });

    const [total, installations] = await prisma.$transaction([
        prisma.installation.count({ where }),
        prisma.installation.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip,
            take,
            include: installationListInclude,
        }),
    ]);

    return {
        items: installations.map(serializeInstallation),
        total,
    };
}

export async function getInstallation(id) {
    const installationId = normalizeInstallationId(id);

    const installation = await prisma.installation.findUnique({
        where: { id: installationId },
        include: installationDetailInclude,
    });

    if (!installation) {
        throw notFoundError();
    }

    return serializeInstallation(installation);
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

async function buildCreateItems(tx, data) {
    if (data.invoiceId === null) {
        const productIds = [
            ...new Set(data.items.map((item) => item.productId)),
        ];
        const products = await tx.product.findMany({
            where: { id: { in: productIds } },
            select: { id: true, name: true },
        });
        const byId = new Map(products.map((product) => [product.id, product]));
        const missing = productIds.filter((id) => !byId.has(id));

        if (missing.length > 0) {
            throw new HttpError(
                404,
                "NOT_FOUND",
                `Product not found: ${missing.join(", ")}`,
            );
        }

        return data.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
        }));
    }

    const invoice = await tx.invoice.findUnique({
        where: { id: data.invoiceId },
        include: {
            items: {
                orderBy: { id: "asc" },
            },
        },
    });

    if (!invoice) {
        throw notFoundError("Invoice");
    }

    if (invoice.status === "VOID") {
        throw invalidStateError(
            "A void invoice cannot be used for an installation",
        );
    }

    if (invoice.customerId !== data.customerId) {
        throw invalidStateError(
            "The installation customer must match the invoice customer",
            "customerId",
        );
    }

    const invoiceItemIds = data.items.map((item) => item.invoiceItemId);

    const alreadyUsed = await tx.installationItem.findMany({
        where: {
            invoiceItemId: { in: invoiceItemIds },
            installation: {
                status: { not: "CANCELLED" },
            },
        },
        select: {
            invoiceItemId: true,
            installation: { select: { number: true } },
        },
    });

    if (alreadyUsed.length > 0) {
        const used = alreadyUsed[0];

        throw invalidStateError(
            `Invoice item ${used.invoiceItemId} is already used by installation ${used.installation.number}`,
            "items",
        );
    }

    const invoiceItemsById = new Map(
        invoice.items.map((item) => [item.id, item]),
    );

    return data.items.map((item) => {
        const invoiceItem = invoiceItemsById.get(item.invoiceItemId);

        if (!invoiceItem) {
            throw new HttpError(
                404,
                "NOT_FOUND",
                `Invoice item ${item.invoiceItemId} does not belong to invoice ${invoice.number}`,
            );
        }

        if (item.quantity > invoiceItem.quantity) {
            throw invalidStateError(
                `Quantity for invoice item ${invoiceItem.id} cannot exceed ${invoiceItem.quantity}`,
                "items",
            );
        }

        return {
            productId: invoiceItem.productId,
            invoiceItemId: invoiceItem.id,
            quantity: item.quantity,
        };
    });
}

export async function createInstallation(input) {
    const data = validateCreateInstallationInput(input);

    return prisma.$transaction(async (tx) => {
        const customer = await requireCustomer(tx, data.customerId);
        const itemRows = await buildCreateItems(tx, data);
        const number = await nextInstallationNumber(tx);

        const installation = await tx.installation.create({
            data: {
                number,
                customerId: data.customerId,
                invoiceId: data.invoiceId,
                status: "PENDING",
                scheduledFor: data.scheduledFor,
                notes: data.notes,
                items: { create: itemRows },
            },
            include: installationDetailInclude,
        });

        await activityService.record(tx, {
            type: "INSTALLATION_CREATED",
            entityType: "Installation",
            entityId: installation.id,
            summary: `Installation ${installation.number} created for ${customer.name}`,
            metadata: {
                installationId: installation.id,
                installationNumber: installation.number,
                customerId: customer.id,
                customerName: customer.name,
                invoiceId: data.invoiceId,
                invoiceNumber: installation.invoice?.number ?? null,
                standalone: data.invoiceId === null,
                itemCount: installation.items.length,
                scheduledFor: data.scheduledFor
                    ? data.scheduledFor.toISOString()
                    : null,
            },
        });

        return serializeInstallation(installation);
    });
}

export function validateStatusTransition(currentStatus, nextStatus) {
    if (currentStatus === nextStatus) return nextStatus;

    if (!PATCHABLE_STATUSES.includes(currentStatus)) {
        throw invalidStateError(
            "Completed or cancelled installations cannot change status",
        );
    }

    if (nextStatus === "COMPLETED" || nextStatus === "CANCELLED") {
        throw invalidStateError(
            nextStatus === "COMPLETED"
                ? "Use the complete endpoint to complete an installation"
                : "Use the cancel endpoint to cancel an installation",
        );
    }

    if (FORWARD_TRANSITIONS[currentStatus] !== nextStatus) {
        throw invalidStateError(
            `Invalid status transition from ${currentStatus} to ${nextStatus}`,
        );
    }

    return nextStatus;
}

export async function updateInstallation(id, input) {
    const installationId = normalizeInstallationId(id);
    const data = validateUpdateInstallationInput(input);

    return prisma.$transaction(async (tx) => {
        const existing = await tx.installation.findUnique({
            where: { id: installationId },
            include: installationDetailInclude,
        });

        if (!existing) {
            throw notFoundError();
        }

        if (
            data.status !== undefined &&
            data.status !== existing.status
        ) {
            validateStatusTransition(existing.status, data.status);
        } else if (!PATCHABLE_STATUSES.includes(existing.status)) {
            throw invalidStateError(
                "Completed or cancelled installations cannot be edited",
            );
        }

        const updateData = {};

        if (data.status !== undefined) updateData.status = data.status;
        if (hasOwn(data, "scheduledFor")) {
            updateData.scheduledFor = data.scheduledFor;
        }
        if (hasOwn(data, "notes")) updateData.notes = data.notes;

        const updated = await tx.installation.updateMany({
            where: { id: installationId, status: existing.status },
            data: updateData,
        });

        if (updated.count !== 1) {
            throw conflictError();
        }

        if (data.status !== undefined && data.status !== existing.status) {
            await activityService.record(tx, {
                type: "INSTALLATION_STATUS_CHANGED",
                entityType: "Installation",
                entityId: installationId,
                summary: `Installation ${existing.number} moved from ${existing.status} to ${data.status}`,
                metadata: {
                    installationId,
                    installationNumber: existing.number,
                    fromStatus: existing.status,
                    toStatus: data.status,
                },
            });
        }

        const installation = await tx.installation.findUniqueOrThrow({
            where: { id: installationId },
            include: installationDetailInclude,
        });

        return serializeInstallation(installation);
    });
}

async function loadInstallationForAction(tx, installationId) {
    const installation = await tx.installation.findUnique({
        where: { id: installationId },
        include: installationDetailInclude,
    });

    if (!installation) {
        throw notFoundError();
    }

    return installation;
}

function assertActionable(installation) {
    if (installation.status === "COMPLETED" || installation.status === "CANCELLED") {
        throw invalidStateError(
            "Completed or cancelled installations cannot change inventory",
        );
    }
}

function findActionItem(installation, itemId) {
    const item = installation.items.find((entry) => entry.id === itemId);

    if (!item) {
        throw new HttpError(
            404,
            "NOT_FOUND",
            `Installation item ${itemId} not found`,
        );
    }

    return item;
}

async function incrementInstallationItem(tx, item, data) {
    const updated = await tx.installationItem.updateMany({
        where: {
            id: item.id,
            releasedQty: Number(item.releasedQty ?? 0),
            consumedQty: Number(item.consumedQty ?? 0),
            returnedQty: Number(item.returnedQty ?? 0),
            damagedQty: Number(item.damagedQty ?? 0),
        },
        data,
    });

    if (updated.count !== 1) {
        throw conflictError();
    }
}

async function updateInvoiceItemReservation(
    tx,
    invoiceItem,
    {
        reservedDelta = 0,
        consumedDelta = 0,
        returnedDelta = 0,
        damagedDelta = 0,
    },
) {
    const nextReserved =
        Number(invoiceItem.reservedQty ?? 0) + reservedDelta;
    const nextConsumed =
        Number(invoiceItem.consumedQty ?? 0) + consumedDelta;
    const nextReturned =
        Number(invoiceItem.returnedQty ?? 0) + returnedDelta;
    const nextDamaged =
        Number(invoiceItem.damagedQty ?? 0) + damagedDelta;

    if (
        nextReserved < 0 ||
        nextConsumed < 0 ||
        nextReturned < 0 ||
        nextDamaged < 0
    ) {
        throw conflictError();
    }

    const updated = await tx.invoiceItem.updateMany({
        where: {
            id: invoiceItem.id,
            reservedQty: Number(invoiceItem.reservedQty ?? 0),
            consumedQty: Number(invoiceItem.consumedQty ?? 0),
            returnedQty: Number(invoiceItem.returnedQty ?? 0),
            damagedQty: Number(invoiceItem.damagedQty ?? 0),
        },
        data: {
            reservedQty: nextReserved,
            consumedQty: nextConsumed,
            returnedQty: nextReturned,
            damagedQty: nextDamaged,
        },
    });

    if (updated.count !== 1) {
        throw conflictError();
    }
}

export async function releaseInstallation(id, input) {
    const installationId = normalizeInstallationId(id);
    const data = validateActionInput(input);

    return prisma.$transaction(async (tx) => {
        const installation = await loadInstallationForAction(tx, installationId);
        assertActionable(installation);

        const applied = [];

        for (const entry of data.items) {
            const item = findActionItem(installation, entry.itemId);
            const releasable = computeReleasable(item);

            if (entry.quantity > releasable) {
                throw invalidStateError(
                    `Cannot release ${entry.quantity} unit(s) of item ${item.id}; at most ${releasable} can be released`,
                    "quantity",
                );
            }

            const standalone = (item.invoiceItemId ?? null) === null;

            const movement = await applyMovement(tx, {
                productId: item.productId,
                type: "RELEASE",
                quantity: entry.quantity,
                reason: standalone
                    ? `Released standalone stock for installation ${installation.number}`
                    : `Released reserved stock for installation ${installation.number}`,
                referenceType: "INSTALLATION",
                referenceId: installation.id,
                standalone,
            });

            await incrementInstallationItem(tx, item, {
                releasedQty:
                    Number(item.releasedQty ?? 0) + entry.quantity,
            });

            applied.push({
                itemId: item.id,
                productId: item.productId,
                quantity: entry.quantity,
                standalone,
                movementId: movement.movement.id,
            });
        }

        await activityService.record(tx, {
            type: "INVENTORY_RELEASE",
            entityType: "Installation",
            entityId: installation.id,
            summary: `Released ${applied.reduce(
                (sum, entry) => sum + entry.quantity,
                0,
            )} unit(s) for installation ${installation.number}`,
            metadata: {
                installationId: installation.id,
                installationNumber: installation.number,
                items: applied,
            },
        });

        const updated = await tx.installation.findUniqueOrThrow({
            where: { id: installationId },
            include: installationDetailInclude,
        });

        return serializeInstallation(updated);
    });
}

export async function consumeInstallation(id, input) {
    const installationId = normalizeInstallationId(id);
    const data = validateActionInput(input);

    return prisma.$transaction(async (tx) => {
        const installation = await loadInstallationForAction(tx, installationId);
        assertActionable(installation);

        const applied = [];

        for (const entry of data.items) {
            const item = findActionItem(installation, entry.itemId);
            const outstanding = computeOutstandingReleased(item);

            if (entry.quantity > outstanding) {
                throw invalidStateError(
                    `Cannot consume ${entry.quantity} unit(s) of item ${item.id}; only ${outstanding} released unit(s) are outstanding`,
                    "quantity",
                );
            }

            await incrementInstallationItem(tx, item, {
                consumedQty:
                    Number(item.consumedQty ?? 0) + entry.quantity,
            });

            applied.push({
                itemId: item.id,
                productId: item.productId,
                quantity: entry.quantity,
                standalone: (item.invoiceItemId ?? null) === null,
            });
        }

        await activityService.record(tx, {
            type: "INVENTORY_DEDUCTION",
            entityType: "Installation",
            entityId: installation.id,
            summary: `Recorded ${applied.reduce(
                (sum, entry) => sum + entry.quantity,
                0,
            )} installed unit(s) for installation ${installation.number}`,
            metadata: {
                installationId: installation.id,
                installationNumber: installation.number,
                stockDeducted: false,
                items: applied,
            },
        });

        const updated = await tx.installation.findUniqueOrThrow({
            where: { id: installationId },
            include: installationDetailInclude,
        });

        return serializeInstallation(updated);
    });
}

async function applyReturnOrDamage(
    tx,
    installation,
    data,
    type,
) {
    const applied = [];
    const productIds = new Set();

    for (const entry of data.items) {
        const item = findActionItem(installation, entry.itemId);
        const outstanding = computeOutstandingReleased(item);

        if (entry.quantity > outstanding) {
            throw invalidStateError(
                `Cannot ${type.toLowerCase()} ${entry.quantity} unit(s) of item ${item.id}; only ${outstanding} released unit(s) are outstanding`,
                "quantity",
            );
        }

        const standalone = (item.invoiceItemId ?? null) === null;

        await applyMovement(tx, {
            productId: item.productId,
            type,
            quantity: entry.quantity,
            reason:
                type === "DAMAGE"
                    ? entry.reason
                    : `Returned undamaged stock from installation ${installation.number}`,
            referenceType: "INSTALLATION",
            referenceId: installation.id,
            standalone,
        });

        if (type === "RETURN") {
            if (!standalone) {
                await updateInvoiceItemReservation(tx, item.invoiceItem, {
                    reservedDelta: -entry.quantity,
                    returnedDelta: entry.quantity,
                });
            }

            await incrementInstallationItem(tx, item, {
                returnedQty:
                    Number(item.returnedQty ?? 0) + entry.quantity,
            });

            productIds.add(item.productId);
        } else {
            if (!standalone) {
                await updateInvoiceItemReservation(tx, item.invoiceItem, {
                    reservedDelta: -entry.quantity,
                    damagedDelta: entry.quantity,
                });
                productIds.add(item.productId);
            }

            await incrementInstallationItem(tx, item, {
                damagedQty:
                    Number(item.damagedQty ?? 0) + entry.quantity,
            });
        }

        applied.push({
            itemId: item.id,
            productId: item.productId,
            quantity: entry.quantity,
            standalone,
            ...(entry.reason ? { reason: entry.reason } : {}),
        });
    }

    if (productIds.size > 0) {
        await allocateReservations(tx, [...productIds]);
    }

    const total = applied.reduce((sum, entry) => sum + entry.quantity, 0);

    await activityService.record(tx, {
        type: type === "RETURN" ? "INVENTORY_RETURN" : "INVENTORY_DAMAGE",
        entityType: "Installation",
        entityId: installation.id,
        summary:
            type === "RETURN"
                ? `Returned ${total} unit(s) from installation ${installation.number}`
                : `Recorded ${total} damaged unit(s) for installation ${installation.number}`,
        metadata: {
            installationId: installation.id,
            installationNumber: installation.number,
            items: applied,
        },
    });

    const updated = await tx.installation.findUniqueOrThrow({
        where: { id: installation.id },
        include: installationDetailInclude,
    });

    return serializeInstallation(updated);
}

export async function returnInstallation(id, input) {
    const installationId = normalizeInstallationId(id);
    const data = validateActionInput(input);

    return prisma.$transaction(async (tx) => {
        const installation = await loadInstallationForAction(tx, installationId);
        assertActionable(installation);

        return applyReturnOrDamage(tx, installation, data, "RETURN");
    });
}

export async function damageInstallation(id, input) {
    const installationId = normalizeInstallationId(id);
    const data = validateDamageInput(input);

    return prisma.$transaction(async (tx) => {
        const installation = await loadInstallationForAction(tx, installationId);
        assertActionable(installation);

        return applyReturnOrDamage(tx, installation, data, "DAMAGE");
    });
}

export async function completeInstallation(id) {
    const installationId = normalizeInstallationId(id);

    return prisma.$transaction(async (tx) => {
        const installation = await loadInstallationForAction(tx, installationId);

        if (installation.status !== "IN_PROGRESS") {
            throw invalidStateError(
                "Only in-progress installations can be completed",
            );
        }

        const blockers = installation.items.filter(
            (item) => computeOutstandingReleased(item) > 0,
        );

        if (blockers.length > 0) {
            throw invalidStateError(
                "Completion requires zero outstanding released stock",
                "outstandingReleased",
            );
        }

        const completedAt = new Date();

        const claimed = await tx.installation.updateMany({
            where: { id: installationId, status: "IN_PROGRESS" },
            data: { status: "COMPLETED", completedAt },
        });

        if (claimed.count !== 1) {
            throw invalidStateError(
                "Only in-progress installations can be completed",
            );
        }

        const deductions = [];

        for (const item of installation.items) {
            const quantity = Number(item.consumedQty ?? 0);

            if (quantity <= 0) continue;

            const standalone = (item.invoiceItemId ?? null) === null;

            if (!standalone) {
                await applyMovement(tx, {
                    productId: item.productId,
                    type: "CONSUME",
                    quantity,
                    reason: `Consumed on completion of installation ${installation.number}`,
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                    standalone: false,
                });

                await updateInvoiceItemReservation(tx, item.invoiceItem, {
                    reservedDelta: -quantity,
                    consumedDelta: quantity,
                });

                deductions.push({
                    itemId: item.id,
                    productId: item.productId,
                    quantity,
                    standalone: false,
                });
            }
        }

        const warranties = await createForInstallation(
            tx,
            installation,
            completedAt,
        );

        if (deductions.length > 0) {
            await activityService.record(tx, {
                type: "INVENTORY_DEDUCTION",
                entityType: "Installation",
                entityId: installation.id,
                summary: `Deducted ${deductions.reduce(
                    (sum, entry) => sum + entry.quantity,
                    0,
                )} unit(s) on completion of installation ${installation.number}`,
                metadata: {
                    installationId: installation.id,
                    installationNumber: installation.number,
                    stockDeducted: true,
                    items: deductions,
                },
            });
        }

        await activityService.record(tx, {
            type: "INSTALLATION_COMPLETED",
            entityType: "Installation",
            entityId: installation.id,
            summary: `Installation ${installation.number} completed`,
            metadata: {
                installationId: installation.id,
                installationNumber: installation.number,
                completedAt: completedAt.toISOString(),
                warrantyCount: warranties.length,
                deductedQuantity: deductions.reduce(
                    (sum, entry) => sum + entry.quantity,
                    0,
                ),
            },
        });

        const updated = await tx.installation.findUniqueOrThrow({
            where: { id: installationId },
            include: installationDetailInclude,
        });

        return serializeInstallation(updated);
    });
}

export async function cancelInstallation(id, input) {
    const installationId = normalizeInstallationId(id);
    const data = validateCancelInput(input);

    return prisma.$transaction(async (tx) => {
        const installation = await loadInstallationForAction(tx, installationId);

        if (
            installation.status === "COMPLETED" ||
            installation.status === "CANCELLED"
        ) {
            throw invalidStateError(
                "Only pending, scheduled, or in-progress installations can be cancelled",
            );
        }

        const claimed = await tx.installation.updateMany({
            where: {
                id: installationId,
                status: { in: [...ACTIVE_INSTALLATION_STATUSES] },
            },
            data: { status: "CANCELLED" },
        });

        if (claimed.count !== 1) {
            throw invalidStateError(
                "Only pending, scheduled, or in-progress installations can be cancelled",
            );
        }

        const deductions = [];
        const returns = [];
        const productIds = new Set();

        for (const item of installation.items) {
            const standalone = (item.invoiceItemId ?? null) === null;
            const consumed = Number(item.consumedQty ?? 0);
            const outstanding = computeOutstandingReleased(item);

            let reservedDelta = 0;
            let consumedDelta = 0;
            let returnedDelta = 0;

            if (!standalone && consumed > 0) {
                await applyMovement(tx, {
                    productId: item.productId,
                    type: "CONSUME",
                    quantity: consumed,
                    reason: `Consumed on cancellation of installation ${installation.number}`,
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                    standalone: false,
                });

                reservedDelta -= consumed;
                consumedDelta += consumed;

                deductions.push({
                    itemId: item.id,
                    productId: item.productId,
                    quantity: consumed,
                    standalone: false,
                });
            }

            if (outstanding > 0) {
                await applyMovement(tx, {
                    productId: item.productId,
                    type: "RETURN",
                    quantity: outstanding,
                    reason: `Returned on cancellation of installation ${installation.number}`,
                    referenceType: "INSTALLATION",
                    referenceId: installation.id,
                    standalone,
                });

                if (!standalone) {
                    reservedDelta -= outstanding;
                    returnedDelta += outstanding;
                }

                await incrementInstallationItem(tx, item, {
                    returnedQty:
                        Number(item.returnedQty ?? 0) + outstanding,
                });

                returns.push({
                    itemId: item.id,
                    productId: item.productId,
                    quantity: outstanding,
                    standalone,
                });

                productIds.add(item.productId);
            }

            // Apply the invoice-item aggregate changes in one guarded update.
            // Updating the same row twice would break the optimistic guard
            // because the second write would compare against stale counters.
            if (!standalone && (consumed > 0 || outstanding > 0)) {
                await updateInvoiceItemReservation(tx, item.invoiceItem, {
                    reservedDelta,
                    consumedDelta,
                    returnedDelta,
                });
            }
        }

        if (productIds.size > 0) {
            await allocateReservations(tx, [...productIds]);
        }

        await activityService.record(tx, {
            type: "INSTALLATION_CANCELLED",
            entityType: "Installation",
            entityId: installation.id,
            summary: `Installation ${installation.number} cancelled`,
            metadata: {
                installationId: installation.id,
                installationNumber: installation.number,
                reason: data.reason,
                deducted: deductions,
                returned: returns,
            },
        });

        const updated = await tx.installation.findUniqueOrThrow({
            where: { id: installationId },
            include: installationDetailInclude,
        });

        return serializeInstallation(updated);
    });
}
