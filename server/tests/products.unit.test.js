import { describe, expect, it } from "vitest";

import {
    computeAvailable,
    formatMoney,
    normalizeProductId,
    parseLowStockFilter,
    parsePagination,
    serializeProduct,
    validateCreateProductInput,
    validateUpdateProductInput,
} from "../src/modules/products/products.service.js";

const baseProduct = {
    id: 1,
    name: "Solar Panel",
    sku: "PANEL-001",
    onHand: 10,
    reserved: 4,
    lowStockThreshold: 5,
    unitCost: "120.50",
    unitPrice: "180.00",
    defaultWarrantyMonths: 12,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
};

const basePayload = {
    name: "Solar Panel",
    sku: "PANEL-001",
    onHand: 10,
    lowStockThreshold: 5,
    unitCost: "120.50",
    unitPrice: "180.00",
    defaultWarrantyMonths: 12,
};

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

describe("product availability", () => {
    it("computes available as onHand minus reserved", () => {
        expect(computeAvailable({ onHand: 10, reserved: 4 })).toBe(6);
        expect(computeAvailable({ onHand: 0, reserved: 0 })).toBe(0);
        expect(computeAvailable({ onHand: 3, reserved: 5 })).toBe(-2);
    });

    it("treats missing counters as zero", () => {
        expect(computeAvailable({})).toBe(0);
        expect(computeAvailable(null)).toBe(0);
    });

    it("serializes availability and low-stock state", () => {
        const serialized = serializeProduct(baseProduct);

        expect(serialized).toMatchObject({
            id: 1,
            sku: "PANEL-001",
            onHand: 10,
            reserved: 4,
            available: 6,
            lowStockThreshold: 5,
            isLowStock: false,
            unitCost: "120.50",
            unitPrice: "180.00",
        });
    });

    it("marks a product as low stock when available is at the threshold", () => {
        const serialized = serializeProduct({
            ...baseProduct,
            onHand: 5,
            reserved: 0,
        });

        expect(serialized.available).toBe(5);
        expect(serialized.isLowStock).toBe(true);
    });

    it("disables low-stock state when the threshold is zero", () => {
        const serialized = serializeProduct({
            ...baseProduct,
            onHand: 0,
            reserved: 0,
            lowStockThreshold: 0,
        });

        expect(serialized.available).toBe(0);
        expect(serialized.isLowStock).toBe(false);
    });

    it("formats money values as two-decimal strings", () => {
        expect(formatMoney("12.5")).toBe("12.50");
        expect(formatMoney(20)).toBe("20.00");
        expect(formatMoney(null)).toBeNull();
    });
});

describe("product creation validation", () => {
    it("normalizes a valid payload and applies defaults", () => {
        const data = validateCreateProductInput({
            name: "  Solar Panel  ",
            sku: "  PANEL-001  ",
            unitCost: 120.5,
            unitPrice: "180",
        });

        expect(data).toEqual({
            name: "Solar Panel",
            sku: "PANEL-001",
            onHand: 0,
            lowStockThreshold: 0,
            unitCost: "120.50",
            unitPrice: "180.00",
            defaultWarrantyMonths: 12,
        });
    });

    it("accepts all documented fields", () => {
        expect(validateCreateProductInput(basePayload)).toEqual(basePayload);
    });

    it.each([
        ["missing name", { ...basePayload, name: undefined }, "name"],
        ["blank name", { ...basePayload, name: "   " }, "name"],
        ["missing sku", { ...basePayload, sku: undefined }, "sku"],
        ["blank sku", { ...basePayload, sku: "   " }, "sku"],
        ["negative onHand", { ...basePayload, onHand: -1 }, "onHand"],
        ["fractional onHand", { ...basePayload, onHand: 1.5 }, "onHand"],
        [
            "negative lowStockThreshold",
            { ...basePayload, lowStockThreshold: -1 },
            "lowStockThreshold",
        ],
        [
            "missing unitCost",
            { ...basePayload, unitCost: undefined },
            "unitCost",
        ],
        ["negative unitCost", { ...basePayload, unitCost: "-1" }, "unitCost"],
        [
            "too many unitCost decimals",
            { ...basePayload, unitCost: "10.123" },
            "unitCost",
        ],
        [
            "non-numeric unitPrice",
            { ...basePayload, unitPrice: "abc" },
            "unitPrice",
        ],
        [
            "negative unitPrice",
            { ...basePayload, unitPrice: -0.01 },
            "unitPrice",
        ],
        [
            "negative warranty months",
            { ...basePayload, defaultWarrantyMonths: -1 },
            "defaultWarrantyMonths",
        ],
        ["direct reserved", { ...basePayload, reserved: 2 }, "reserved"],
    ])("rejects %s", (_label, payload, field) => {
        const error = captureError(() => validateCreateProductInput(payload));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field })],
        });
    });

    it("rejects a non-object payload", () => {
        const error = captureError(() => validateCreateProductInput(null));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });
});

describe("product update validation", () => {
    it("accepts editable fields only", () => {
        expect(
            validateUpdateProductInput({
                name: "Updated Panel",
                sku: "PANEL-002",
                lowStockThreshold: 2,
                unitCost: "99.9",
                unitPrice: 140,
                defaultWarrantyMonths: 24,
            }),
        ).toEqual({
            name: "Updated Panel",
            sku: "PANEL-002",
            lowStockThreshold: 2,
            unitCost: "99.90",
            unitPrice: "140.00",
            defaultWarrantyMonths: 24,
        });
    });

    it("rejects direct stock counter edits", () => {
        for (const field of ["onHand", "reserved"]) {
            const error = captureError(() =>
                validateUpdateProductInput({ [field]: 5 }),
            );

            expect(error).toMatchObject({
                status: 400,
                code: "VALIDATION_ERROR",
                details: [expect.objectContaining({ field })],
            });
        }
    });

    it("rejects an empty update", () => {
        const error = captureError(() => validateUpdateProductInput({}));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "No updatable fields were provided",
        });
    });

    it("rejects invalid editable values", () => {
        expect(
            captureError(() => validateUpdateProductInput({ name: "" })),
        ).toMatchObject({ status: 400 });

        expect(
            captureError(() =>
                validateUpdateProductInput({ unitPrice: "-1" }),
            ),
        ).toMatchObject({ status: 400 });
    });
});

describe("product list query parsing", () => {
    it("defaults to page 1 with 20 records", () => {
        expect(parsePagination()).toEqual({
            page: 1,
            limit: 20,
            skip: 0,
            take: 20,
        });
    });

    it("parses page and limit", () => {
        expect(parsePagination("3", "10")).toEqual({
            page: 3,
            limit: 10,
            skip: 20,
            take: 10,
        });
    });

    it("rejects limits above 100", () => {
        const error = captureError(() => parsePagination("1", "101"));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "limit must not exceed 100",
        });
    });

    it.each(["0", "-1", "1.5", "abc"])("rejects invalid page %s", (page) => {
        const error = captureError(() => parsePagination(page, "20"));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("parses the low-stock filter", () => {
        expect(parseLowStockFilter("true")).toBe(true);
        expect(parseLowStockFilter("1")).toBe(true);
        expect(parseLowStockFilter("false")).toBe(false);
        expect(parseLowStockFilter("0")).toBe(false);
        expect(parseLowStockFilter()).toBe(false);
        expect(
            captureError(() => parseLowStockFilter("maybe")),
        ).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });
});

describe("product id parsing", () => {
    it("accepts positive integer ids", () => {
        expect(normalizeProductId("12")).toBe(12);
        expect(normalizeProductId(12)).toBe(12);
    });

    it.each(["0", "-1", "1.5", "abc", undefined])(
        "rejects invalid id %s",
        (id) => {
            const error = captureError(() => normalizeProductId(id));

            expect(error).toMatchObject({
                status: 400,
                code: "VALIDATION_ERROR",
            });
        },
    );
});
