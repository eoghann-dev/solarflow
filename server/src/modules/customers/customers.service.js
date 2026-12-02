import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import {
    DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
    parsePagination,
} from "../../lib/pagination.js";

export const DEFAULT_CUSTOMER_LIMIT = DEFAULT_PAGE_LIMIT;
export const MAX_CUSTOMER_LIMIT = MAX_PAGE_LIMIT;
export { parsePagination };

const MAX_NAME_LENGTH = 200;
const MAX_EMAIL_LENGTH = 254;
const MAX_PHONE_LENGTH = 50;
const MAX_ADDRESS_LENGTH = 500;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

function conflictError(message) {
    return new HttpError(409, "CONFLICT", message);
}

function notFoundError() {
    return new HttpError(404, "NOT_FOUND", "Customer not found");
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

function normalizeOptionalString(value, field, maxLength) {
    if (value === undefined || value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw validationError(`${field} must be a string`, field);
    }

    const normalized = value.trim();

    if (normalized.length === 0) {
        return null;
    }

    if (normalized.length > maxLength) {
        throw validationError(
            `${field} must be ${maxLength} characters or fewer`,
            field,
        );
    }

    return normalized;
}

function assertValidEmail(email) {
    if (email !== null && !EMAIL_PATTERN.test(email)) {
        throw validationError("email must be a valid email address", "email");
    }
}

export function normalizeCustomerId(id) {
    let normalized = id;

    if (typeof normalized === "string" && /^\d+$/.test(normalized.trim())) {
        normalized = Number(normalized.trim());
    }

    if (!Number.isInteger(normalized) || normalized <= 0) {
        throw validationError("Customer id must be a positive integer", "id");
    }

    return normalized;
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

/**
 * Customer list/detail responses expose counts of related documents so the
 * client can link to them without loading every related row in the list.
 */
export function serializeCustomer(customer) {
    return {
        id: customer.id,
        name: customer.name,
        email: customer.email ?? null,
        phone: customer.phone ?? null,
        address: customer.address,
        quotationCount: customer._count?.quotations ?? 0,
        invoiceCount: customer._count?.invoices ?? 0,
        installationCount: customer._count?.installations ?? 0,
        createdAt: customer.createdAt,
        updatedAt: customer.updatedAt,
    };
}

function serializeQuotationSummary(quotation) {
    return {
        id: quotation.id,
        number: quotation.number,
        status: quotation.status,
        validUntil: quotation.validUntil ?? null,
        createdAt: quotation.createdAt,
    };
}

function serializeInvoiceSummary(invoice) {
    return {
        id: invoice.id,
        number: invoice.number,
        status: invoice.status,
        approvedAt: invoice.approvedAt ?? null,
        createdAt: invoice.createdAt,
    };
}

function serializeInstallationSummary(installation) {
    return {
        id: installation.id,
        number: installation.number,
        status: installation.status,
        scheduledFor: installation.scheduledFor ?? null,
        completedAt: installation.completedAt ?? null,
        createdAt: installation.createdAt,
    };
}

export function validateCreateCustomerInput(input) {
    assertObject(input, "Customer payload");

    const email = normalizeOptionalString(input.email, "email", MAX_EMAIL_LENGTH);
    assertValidEmail(email);

    return {
        name: normalizeRequiredString(input.name, "name", MAX_NAME_LENGTH),
        email,
        phone: normalizeOptionalString(input.phone, "phone", MAX_PHONE_LENGTH),
        address: normalizeRequiredString(
            input.address,
            "address",
            MAX_ADDRESS_LENGTH,
        ),
    };
}

export function validateUpdateCustomerInput(input) {
    assertObject(input, "Customer payload");

    const data = {};

    if (hasOwn(input, "name")) {
        data.name = normalizeRequiredString(input.name, "name", MAX_NAME_LENGTH);
    }

    if (hasOwn(input, "email")) {
        data.email = normalizeOptionalString(
            input.email,
            "email",
            MAX_EMAIL_LENGTH,
        );
        assertValidEmail(data.email);
    }

    if (hasOwn(input, "phone")) {
        data.phone = normalizeOptionalString(
            input.phone,
            "phone",
            MAX_PHONE_LENGTH,
        );
    }

    if (hasOwn(input, "address")) {
        data.address = normalizeRequiredString(
            input.address,
            "address",
            MAX_ADDRESS_LENGTH,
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
            { email: { contains: search, mode: "insensitive" } },
            { phone: { contains: search, mode: "insensitive" } },
        ],
    };
}

const countSelection = {
    _count: {
        select: { quotations: true, invoices: true, installations: true },
    },
};

export async function listCustomers(query = {}) {
    const { skip, take } = parsePagination(query.page, query.limit);
    const search = normalizeSearch(query.search);
    const where = buildSearchWhere(search);
    const orderBy = [{ name: "asc" }, { id: "asc" }];

    const [total, customers] = await prisma.$transaction([
        prisma.customer.count({ where }),
        prisma.customer.findMany({
            where,
            orderBy,
            skip,
            take,
            include: countSelection,
        }),
    ]);

    return {
        items: customers.map(serializeCustomer),
        total,
    };
}

export async function getCustomer(id) {
    const customerId = normalizeCustomerId(id);

    const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        include: {
            ...countSelection,
            quotations: {
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            },
            invoices: {
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            },
            installations: {
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            },
        },
    });

    if (!customer) {
        throw notFoundError();
    }

    const { quotations, invoices, installations, ...customerFields } = customer;

    return {
        ...serializeCustomer(customerFields),
        quotations: quotations.map(serializeQuotationSummary),
        invoices: invoices.map(serializeInvoiceSummary),
        installations: installations.map(serializeInstallationSummary),
    };
}

export async function createCustomer(input) {
    const data = validateCreateCustomerInput(input);
    const customer = await prisma.customer.create({
        data,
        include: countSelection,
    });

    return serializeCustomer(customer);
}

export async function updateCustomer(id, input) {
    const customerId = normalizeCustomerId(id);
    const data = validateUpdateCustomerInput(input);

    try {
        const customer = await prisma.customer.update({
            where: { id: customerId },
            data,
            include: countSelection,
        });

        return serializeCustomer(customer);
    } catch (error) {
        if (error?.code === "P2025") {
            throw notFoundError();
        }

        throw error;
    }
}

export async function deleteCustomer(id) {
    const customerId = normalizeCustomerId(id);

    const existing = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { id: true },
    });

    if (!existing) {
        throw notFoundError();
    }

    try {
        await prisma.customer.delete({ where: { id: customerId } });
    } catch (error) {
        if (error?.code === "P2003") {
            throw conflictError(
                "Customer is referenced by existing records and cannot be deleted",
            );
        }

        if (error?.code === "P2025") {
            throw notFoundError();
        }

        throw error;
    }

    return { message: "Customer deleted" };
}
