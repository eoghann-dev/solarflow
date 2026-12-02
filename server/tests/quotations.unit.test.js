import { describe, expect, it, vi } from "vitest";

import {
    buildQuotationItemCreate,
    computeQuotationTotal,
    formatQuotationNumber,
    getQuotationYear,
    nextQuotationNumber,
    normalizeQuotationId,
    serializeQuotation,
    validateCreateQuotationInput,
    validateUpdateQuotationInput,
} from "../src/modules/quotations/quotations.service.js";

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

const basePayload = {
    customerId: 1,
    items: [{ productId: 10, quantity: 2 }],
};

function fakeTransaction(numbersByYear = {}) {
    const findMany = vi.fn(async ({ where }) => {
        const prefix = where.number.startsWith;
        const rows = numbersByYear[prefix] ?? [];
        return rows.map((number) => ({ number }));
    });

    return {
        $queryRaw: vi.fn().mockResolvedValue([{ lock: null }]),
        quotation: { findMany },
    };
}

describe("quotation totals", () => {
    it("sums quantity times unit price across multiple items", () => {
        expect(
            computeQuotationTotal([
                { quantity: 2, unitPrice: "180.00" },
                { quantity: 3, unitPrice: "25.50" },
            ]),
        ).toBe("436.50");
    });

    it("returns a two-decimal zero for an empty list", () => {
        expect(computeQuotationTotal([])).toBe("0.00");
    });

    it("handles decimal prices without floating-point drift", () => {
        expect(
            computeQuotationTotal([
                { quantity: 3, unitPrice: "0.10" },
                { quantity: 3, unitPrice: "0.20" },
            ]),
        ).toBe("0.90");
    });

    it("serializes items and the quotation total", () => {
        const serialized = serializeQuotation({
            id: 5,
            number: "QT-2026-0001",
            status: "DRAFT",
            customerId: 1,
            customer: { id: 1, name: "Ada Solar", email: null, phone: null },
            customerApprovedAt: null,
            approvedAt: null,
            validUntil: null,
            notes: null,
            items: [
                {
                    id: 9,
                    productId: 10,
                    nameSnapshot: "Solar Panel",
                    quantity: 2,
                    unitPrice: "180.00",
                },
            ],
            createdAt: new Date("2026-12-01T00:00:00Z"),
            updatedAt: new Date("2026-12-01T00:00:00Z"),
        });

        expect(serialized).toMatchObject({
            id: 5,
            number: "QT-2026-0001",
            status: "DRAFT",
            itemCount: 1,
            total: "360.00",
        });
        expect(serialized.items[0]).toMatchObject({
            productId: 10,
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "180.00",
            lineTotal: "360.00",
        });
    });
});

describe("quotation item snapshots", () => {
    const product = {
        id: 10,
        name: "Solar Panel",
        unitPrice: "180.00",
    };

    it("snapshots the product name and price when no override is supplied", () => {
        expect(
            buildQuotationItemCreate({ productId: 10, quantity: 2 }, product),
        ).toEqual({
            productId: 10,
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "180.00",
        });
    });

    it("uses a supplied price override", () => {
        expect(
            buildQuotationItemCreate(
                { productId: 10, quantity: 2, unitPrice: "150.00" },
                product,
            ),
        ).toEqual({
            productId: 10,
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "150.00",
        });
    });
});

describe("yearly quotation numbering", () => {
    it("formats numbers as QT-YYYY-0001 with at least four digits", () => {
        expect(formatQuotationNumber(2026, 1)).toBe("QT-2026-0001");
        expect(formatQuotationNumber(2026, 42)).toBe("QT-2026-0042");
        expect(formatQuotationNumber(2026, 12345)).toBe("QT-2026-12345");
    });

    it("uses the UTC calendar year", () => {
        expect(getQuotationYear(new Date("2026-12-31T23:59:59Z"))).toBe(2026);
        expect(getQuotationYear(new Date("2027-01-01T00:00:00Z"))).toBe(2027);
    });

    it("continues the highest sequence for the current year", async () => {
        const tx = fakeTransaction({
            "QT-2026-": ["QT-2026-0001", "QT-2026-0007", "QT-2026-0010"],
        });

        await expect(
            nextQuotationNumber(tx, new Date("2026-06-01T00:00:00Z")),
        ).resolves.toBe("QT-2026-0011");
        expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it("resets the sequence at the year boundary", async () => {
        const tx = fakeTransaction({
            "QT-2026-": ["QT-2026-0007"],
            "QT-2027-": [],
        });

        await expect(
            nextQuotationNumber(tx, new Date("2026-12-31T23:59:59Z")),
        ).resolves.toBe("QT-2026-0008");
        await expect(
            nextQuotationNumber(tx, new Date("2027-01-01T00:00:00Z")),
        ).resolves.toBe("QT-2027-0001");
    });

    it("ignores malformed numbers in the same year", async () => {
        const tx = fakeTransaction({
            "QT-2026-": ["QT-2026-0003", "QT-2026-EXTRA"],
        });

        await expect(
            nextQuotationNumber(tx, new Date("2026-01-01T00:00:00Z")),
        ).resolves.toBe("QT-2026-0004");
    });

    it("requires a transaction client", async () => {
        await expect(nextQuotationNumber(null)).rejects.toThrow(
            "transaction client",
        );
    });
});

describe("quotation creation validation", () => {
    it("normalizes a valid payload", () => {
        expect(
            validateCreateQuotationInput({
                customerId: "1",
                validUntil: "2027-01-31T00:00:00.000Z",
                notes: "  Supply and install  ",
                items: [
                    { productId: "10", quantity: "2", unitPrice: "180" },
                    { productId: 11, quantity: 1 },
                ],
            }),
        ).toEqual({
            customerId: 1,
            validUntil: new Date("2027-01-31T00:00:00.000Z"),
            notes: "Supply and install",
            items: [
                { productId: 10, quantity: 2, unitPrice: "180.00" },
                { productId: 11, quantity: 1, unitPrice: null },
            ],
        });
    });

    it("defaults optional fields to null", () => {
        expect(validateCreateQuotationInput(basePayload)).toEqual({
            customerId: 1,
            validUntil: null,
            notes: null,
            items: [{ productId: 10, quantity: 2, unitPrice: null }],
        });
    });

    it.each([
        ["missing customer", { ...basePayload, customerId: undefined }, "customerId"],
        ["zero customer", { ...basePayload, customerId: 0 }, "customerId"],
        ["fractional customer", { ...basePayload, customerId: 1.5 }, "customerId"],
        ["missing items", { ...basePayload, items: undefined }, "items"],
        ["empty items", { ...basePayload, items: [] }, "items"],
        ["non-array items", { ...basePayload, items: {} }, "items"],
        [
            "duplicate products",
            {
                ...basePayload,
                items: [
                    { productId: 10, quantity: 1 },
                    { productId: 10, quantity: 2 },
                ],
            },
            "items",
        ],
        [
            "zero quantity",
            { ...basePayload, items: [{ productId: 10, quantity: 0 }] },
            "items[0].quantity",
        ],
        [
            "fractional quantity",
            { ...basePayload, items: [{ productId: 10, quantity: 1.5 }] },
            "items[0].quantity",
        ],
        [
            "negative price",
            {
                ...basePayload,
                items: [{ productId: 10, quantity: 1, unitPrice: -1 }],
            },
            "items[0].unitPrice",
        ],
        [
            "too many price decimals",
            {
                ...basePayload,
                items: [{ productId: 10, quantity: 1, unitPrice: "1.234" }],
            },
            "items[0].unitPrice",
        ],
        ["invalid date", { ...basePayload, validUntil: "not-a-date" }, "validUntil"],
        ["non-object body", [], "body"],
    ])("rejects %s with a standard validation error", (_label, payload, field) => {
        const error = captureError(() => validateCreateQuotationInput(payload));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
        expect(error.details).toEqual([
            expect.objectContaining({ field }),
        ]);
    });
});

describe("quotation update validation", () => {
    it("normalizes supplied fields only", () => {
        expect(
            validateUpdateQuotationInput({
                validUntil: null,
                notes: "   ",
                items: [{ productId: 10, quantity: 3, unitPrice: "90.50" }],
            }),
        ).toEqual({
            validUntil: null,
            notes: null,
            items: [{ productId: 10, quantity: 3, unitPrice: "90.50" }],
        });
    });

    it("rejects an empty update", () => {
        const error = captureError(() => validateUpdateQuotationInput({}));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("rejects an empty replacement item list", () => {
        const error = captureError(() =>
            validateUpdateQuotationInput({ items: [] }),
        );

        expect(error.details).toEqual([
            expect.objectContaining({ field: "items" }),
        ]);
    });
});

describe("quotation id normalization", () => {
    it("accepts positive integers and numeric strings", () => {
        expect(normalizeQuotationId(3)).toBe(3);
        expect(normalizeQuotationId("42")).toBe(42);
    });

    it.each([0, -1, 1.5, "abc", null, undefined])(
        "rejects invalid id %s",
        (value) => {
            const error = captureError(() => normalizeQuotationId(value));

            expect(error).toMatchObject({
                status: 400,
                code: "VALIDATION_ERROR",
            });
        },
    );
});
