import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";

export const DEFAULT_PRODUCT_LIMIT = 20;
export const MAX_PRODUCT_LIMIT = 100;
export const DEFAULT_WARRANTY_MONTHS = 12;
export const RECENT_MOVEMENT_LIMIT = 20;

const MAX_INT = 2_147_483_647;
const MAX_WARRANTY_MONTHS = 1_200;
const MAX_MONEY = 9_999_999_999.99;

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function conflictError(message) {
    return new HttpError(409, "CONFLICT", message);
}

function notFoundError() {
    return new HttpError(404, "NOT_FOUND", "Product not found");
}

function hasOwn(object, field) {
    return Object.prototype.hasOwnProperty.call(object, field);
}

function assertObject(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw validationError(`${label} must be an object`, "body");
    }
}

function normalizeRequiredString(value, field, maxLength) {
    if (typeof value !== "string") {
        throw validationError(`${field} is required`, field);
    }

    const normalized = value.trim();

    if (normalized.length === 0) {
        throw validationError(`${field} is required`, field);
    }

    if (normalized.length > maxLength) {
        throw validationError(
            `${field} must be ${maxLength} characters or fewer`,
            field,
        );
    }

    return normalized;
}

function normalizeInteger(value, field, { defaultValue, min = 0, max = MAX_INT } = {}) {
    if (value === undefined) {
        if (defaultValue === undefined) {
            throw validationError(`${field} is required`, field);
        }
        return defaultValue;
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

function normalizeSearch(search) {
    if (search === undefined || search === null || search === "") {
        return "";
    }

    if (typeof search !== "string") {
        throw validationError("search must be a single string", "search");
    }

    return search.trim();
}

function normalizeQueryInteger(value, field, fallback) {
    if (value === undefined || value === null || value === "") {
        return fallback;
    }

    let normalized = value;

    if (typeof normalized === "string" && /^\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (typeof normalized !== "number" || !Number.isInteger(normalized)) {
        throw validationError(`${field} must be a positive integer`, field);
    }

    if (normalized < 1) {
        throw validationError(`${field} must be a positive integer`, field);
    }

    return normalized;
}

/**
 * Parse the documented `page`/`limit` query parameters. Lists default to 20
 * records and never allow more than 100 in one page.
 */
export function parsePagination(page, limit) {
    const currentPage = normalizeQueryInteger(page, "page", 1);
    const pageSize = normalizeQueryInteger(
        limit,
        "limit",
        DEFAULT_PRODUCT_LIMIT,
    );

    if (pageSize > MAX_PRODUCT_LIMIT) {
        throw validationError(
            `limit must not exceed ${MAX_PRODUCT_LIMIT}`,
            "limit",
        );
    }

    return {
        page: currentPage,
        limit: pageSize,
        skip: (currentPage - 1) * pageSize,
        take: pageSize,
    };
}

export function parseLowStockFilter(lowStock) {
    if (lowStock === undefined || lowStock === null || lowStock === "") {
        return false;
    }

    if (lowStock === true || lowStock === "true" || lowStock === "1") {
        return true;
    }

    if (lowStock === false || lowStock === "false" || lowStock === "0") {
        return false;
    }

    throw validationError("lowStock must be true or false", "lowStock");
}

export function normalizeProductId(id) {
    let normalized = id;

    if (typeof normalized === "string" && /^\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (!Number.isInteger(normalized) || normalized <= 0) {
        throw validationError("Product id must be a positive integer", "id");
    }

    return normalized;
}

/**
 * Availability is always derived, never stored: `onHand - reserved`.
 */
export function computeAvailable(product) {
    return Number(product?.onHand ?? 0) - Number(product?.reserved ?? 0);
}

export function formatMoney(value) {
    if (value === null || value === undefined) return null;

    const numeric = Number(value);

    return Number.isFinite(numeric) ? numeric.toFixed(2) : String(value);
}

export function serializeProduct(product) {
    const available = computeAvailable(product);
    const lowStockThreshold = Number(product.lowStockThreshold ?? 0);

    return {
        id: product.id,
        name: product.name,
        sku: product.sku,
        onHand: product.onHand,
        reserved: product.reserved,
        available,
        lowStockThreshold,
        isLowStock: lowStockThreshold > 0 && available <= lowStockThreshold,
        unitCost: formatMoney(product.unitCost),
        unitPrice: formatMoney(product.unitPrice),
        defaultWarrantyMonths: product.defaultWarrantyMonths,
        createdAt: product.createdAt,
        updatedAt: product.updatedAt,
    };
}

function serializeMovement(movement) {
    return {
        id: movement.id,
        productId: movement.productId,
        type: movement.type,
        quantity: movement.quantity,
        reason: movement.reason ?? null,
        referenceType: movement.referenceType ?? null,
        referenceId: movement.referenceId ?? null,
        createdAt: movement.createdAt,
    };
}

export function validateCreateProductInput(input) {
    assertObject(input, "Product payload");

    if (hasOwn(input, "reserved")) {
        throw validationError("reserved cannot be set directly", "reserved");
    }

    return {
        name: normalizeRequiredString(input.name, "name", 200),
        sku: normalizeRequiredString(input.sku, "sku", 100),
        onHand: normalizeInteger(input.onHand, "onHand", {
            defaultValue: 0,
            min: 0,
        }),
        lowStockThreshold: normalizeInteger(
            input.lowStockThreshold,
            "lowStockThreshold",
            { defaultValue: 0, min: 0 },
        ),
        unitCost: normalizeMoney(input.unitCost, "unitCost"),
        unitPrice: normalizeMoney(input.unitPrice, "unitPrice"),
        defaultWarrantyMonths: normalizeInteger(
            input.defaultWarrantyMonths,
            "defaultWarrantyMonths",
            {
                defaultValue: DEFAULT_WARRANTY_MONTHS,
                min: 0,
                max: MAX_WARRANTY_MONTHS,
            },
        ),
    };
}

export function validateUpdateProductInput(input) {
    assertObject(input, "Product payload");

    for (const field of ["onHand", "reserved"]) {
        if (hasOwn(input, field)) {
            throw validationError(
                `${field} cannot be updated through the product endpoint`,
                field,
            );
        }
    }

    const data = {};

    if (hasOwn(input, "name")) {
        data.name = normalizeRequiredString(input.name, "name", 200);
    }

    if (hasOwn(input, "sku")) {
        data.sku = normalizeRequiredString(input.sku, "sku", 100);
    }

    if (hasOwn(input, "lowStockThreshold")) {
        data.lowStockThreshold = normalizeInteger(
            input.lowStockThreshold,
            "lowStockThreshold",
            { min: 0 },
        );
    }

    if (hasOwn(input, "unitCost")) {
        data.unitCost = normalizeMoney(input.unitCost, "unitCost");
    }

    if (hasOwn(input, "unitPrice")) {
        data.unitPrice = normalizeMoney(input.unitPrice, "unitPrice");
    }

    if (hasOwn(input, "defaultWarrantyMonths")) {
        data.defaultWarrantyMonths = normalizeInteger(
            input.defaultWarrantyMonths,
            "defaultWarrantyMonths",
            { min: 0, max: MAX_WARRANTY_MONTHS },
        );
    }

    if (Object.keys(data).length === 0) {
        throw validationError("No updatable fields were provided", "body");
    }

    return data;
}

function buildSearchWhere(search) {
    if (!search) return undefined;

    return {
        OR: [
            { name: { contains: search, mode: "insensitive" } },
            { sku: { contains: search, mode: "insensitive" } },
        ],
    };
}

export async function listProducts(query = {}) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const search = normalizeSearch(query.search);
    const lowStockOnly = parseLowStockFilter(query.lowStock);
    const where = buildSearchWhere(search);
    const orderBy = [{ name: "asc" }, { id: "asc" }];

    if (!lowStockOnly) {
        const [total, products] = await prisma.$transaction([
            prisma.product.count({ where }),
            prisma.product.findMany({ where, orderBy, skip, take }),
        ]);

        return {
            items: products.map(serializeProduct),
            total,
        };
    }

    const products = await prisma.product.findMany({ where, orderBy });
    const lowStockProducts = products.filter((product) => {
        const threshold = Number(product.lowStockThreshold ?? 0);

        return threshold > 0 && computeAvailable(product) <= threshold;
    });

    return {
        items: lowStockProducts.slice(skip, skip + take).map(serializeProduct),
        total: lowStockProducts.length,
    };
}

export async function getProduct(id) {
    const productId = normalizeProductId(id);

    const product = await prisma.product.findUnique({
        where: { id: productId },
        include: {
            movements: {
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: RECENT_MOVEMENT_LIMIT,
            },
        },
    });

    if (!product) {
        throw notFoundError();
    }

    const { movements, ...productFields } = product;

    return {
        ...serializeProduct(productFields),
        movements: movements.map(serializeMovement),
    };
}

export async function createProduct(input) {
    const data = validateCreateProductInput(input);

    try {
        const product = await prisma.product.create({ data });
        return serializeProduct(product);
    } catch (error) {
        if (error?.code === "P2002") {
            throw conflictError("A product with this SKU already exists");
        }

        throw error;
    }
}

export async function updateProduct(id, input) {
    const productId = normalizeProductId(id);
    const data = validateUpdateProductInput(input);

    const existing = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true },
    });

    if (!existing) {
        throw notFoundError();
    }

    try {
        const product = await prisma.product.update({
            where: { id: productId },
            data,
        });

        return serializeProduct(product);
    } catch (error) {
        if (error?.code === "P2002") {
            throw conflictError("A product with this SKU already exists");
        }

        if (error?.code === "P2025") {
            throw notFoundError();
        }

        throw error;
    }
}

export async function deleteProduct(id) {
    const productId = normalizeProductId(id);

    const existing = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true },
    });

    if (!existing) {
        throw notFoundError();
    }

    try {
        await prisma.product.delete({ where: { id: productId } });
    } catch (error) {
        if (error?.code === "P2003") {
            throw conflictError(
                "Product is referenced by existing records and cannot be deleted",
            );
        }

        if (error?.code === "P2025") {
            throw notFoundError();
        }

        throw error;
    }

    return { message: "Product deleted" };
}
