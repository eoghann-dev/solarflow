import { describe, expect, it } from "vitest";

import {
    normalizeCustomerId,
    serializeCustomer,
    validateCreateCustomerInput,
    validateUpdateCustomerInput,
} from "../src/modules/customers/customers.service.js";

const basePayload = {
    name: "Ada Solar",
    email: "ada@example.com",
    phone: "+63 917 555 0100",
    address: "12 Sunrise Road, Manila",
};

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

describe("customer creation validation", () => {
    it("normalizes a valid payload", () => {
        expect(
            validateCreateCustomerInput({
                ...basePayload,
                name: "  Ada Solar  ",
                email: "  ada@example.com  ",
                phone: "   ",
                address: "  12 Sunrise Road, Manila  ",
            }),
        ).toEqual({
            name: "Ada Solar",
            email: "ada@example.com",
            phone: null,
            address: "12 Sunrise Road, Manila",
        });
    });

    it("defaults optional contact fields to null", () => {
        expect(
            validateCreateCustomerInput({
                name: "Ada Solar",
                address: "12 Sunrise Road, Manila",
            }),
        ).toEqual({
            name: "Ada Solar",
            email: null,
            phone: null,
            address: "12 Sunrise Road, Manila",
        });
    });

    it.each([
        ["missing name", { ...basePayload, name: undefined }, "name"],
        ["blank name", { ...basePayload, name: "   " }, "name"],
        ["missing address", { ...basePayload, address: undefined }, "address"],
        ["blank address", { ...basePayload, address: "   " }, "address"],
        ["invalid email", { ...basePayload, email: "not-an-email" }, "email"],
        ["non-string email", { ...basePayload, email: 42 }, "email"],
        ["non-string phone", { ...basePayload, phone: 42 }, "phone"],
        [
            "overlong phone",
            { ...basePayload, phone: "1".repeat(51) },
            "phone",
        ],
        [
            "overlong name",
            { ...basePayload, name: "N".repeat(201) },
            "name",
        ],
        [
            "overlong address",
            { ...basePayload, address: "A".repeat(501) },
            "address",
        ],
    ])("rejects %s", (_label, payload, field) => {
        const error = captureError(() => validateCreateCustomerInput(payload));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field })],
        });
    });

    it("rejects a non-object payload", () => {
        const error = captureError(() => validateCreateCustomerInput(null));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });
});

describe("customer update validation", () => {
    it("accepts partial updates", () => {
        expect(
            validateUpdateCustomerInput({
                name: "  Ada Solar  ",
                email: null,
                phone: "123",
            }),
        ).toEqual({
            name: "Ada Solar",
            email: null,
            phone: "123",
        });
    });

    it("rejects an empty update", () => {
        const error = captureError(() => validateUpdateCustomerInput({}));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "No updatable fields were provided",
        });
    });

    it("rejects invalid updates", () => {
        expect(
            captureError(() =>
                validateUpdateCustomerInput({ email: "bad" }),
            ),
        ).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field: "email" })],
        });
        expect(
            captureError(() => validateUpdateCustomerInput({ name: "" })),
        ).toMatchObject({ status: 400 });
        expect(
            captureError(() => validateUpdateCustomerInput({ address: " " })),
        ).toMatchObject({ status: 400 });
    });
});

describe("customer serialization", () => {
    it("includes related document counts", () => {
        const serialized = serializeCustomer({
            id: 7,
            name: "Ada Solar",
            email: "ada@example.com",
            phone: null,
            address: "12 Sunrise Road",
            createdAt: new Date("2026-12-01T00:00:00Z"),
            updatedAt: new Date("2026-12-02T00:00:00Z"),
            _count: { quotations: 3, invoices: 2, installations: 1 },
        });

        expect(serialized).toEqual({
            id: 7,
            name: "Ada Solar",
            email: "ada@example.com",
            phone: null,
            address: "12 Sunrise Road",
            quotationCount: 3,
            invoiceCount: 2,
            installationCount: 1,
            createdAt: new Date("2026-12-01T00:00:00Z"),
            updatedAt: new Date("2026-12-02T00:00:00Z"),
        });
    });

    it("defaults counts to zero when they are not loaded", () => {
        const serialized = serializeCustomer({
            id: 1,
            name: "Ada Solar",
            email: null,
            phone: null,
            address: "12 Sunrise Road",
            createdAt: new Date(),
            updatedAt: new Date(),
        });

        expect(serialized).toMatchObject({
            quotationCount: 0,
            invoiceCount: 0,
            installationCount: 0,
        });
    });
});

describe("customer id parsing", () => {
    it("accepts positive integer ids", () => {
        expect(normalizeCustomerId("12")).toBe(12);
        expect(normalizeCustomerId(12)).toBe(12);
    });

    it.each(["0", "-1", "1.5", "abc", undefined])(
        "rejects invalid id %s",
        (id) => {
            const error = captureError(() => normalizeCustomerId(id));

            expect(error).toMatchObject({
                status: 400,
                code: "VALIDATION_ERROR",
            });
        },
    );
});
