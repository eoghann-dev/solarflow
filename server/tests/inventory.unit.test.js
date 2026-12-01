import { describe, expect, it, vi } from "vitest";

import * as inventoryService from "../src/modules/inventory/inventory.service.js";

const {
    MOVEMENT_TYPES,
    applyMovement,
    assertMovementResult,
    buildStockInReason,
    computeMovementCounters,
    isLowStock,
    normalizeMovementInput,
    normalizeMovementQuantity,
    parseMovementFilters,
    serializeMovement,
    validateAdjustmentInput,
    validateAllocationInput,
    validateStockInInput,
} = inventoryService;

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

function fakeTransaction({ product, updateCount = 1 } = {}) {
    return {
        product: {
            findUnique: vi.fn(async () => product),
            updateMany: vi.fn(async () => ({ count: updateCount })),
        },
        inventoryMovement: {
            create: vi.fn(async ({ data }) => ({
                id: 42,
                createdAt: new Date("2026-12-01T12:00:00Z"),
                ...data,
            })),
        },
    };
}

describe("movement effects", () => {
    it("applies every documented movement effect", () => {
        const product = { onHand: 10, reserved: 3 };

        expect(computeMovementCounters(product, "STOCK_IN", 5)).toEqual({
            onHand: 15,
            reserved: 3,
            available: 12,
        });
        expect(computeMovementCounters(product, "ADJUSTMENT", -2)).toEqual({
            onHand: 8,
            reserved: 3,
            available: 5,
        });
        expect(computeMovementCounters(product, "RESERVE", 4)).toEqual({
            onHand: 10,
            reserved: 7,
            available: 3,
        });
        expect(computeMovementCounters(product, "RELEASE", 2)).toEqual({
            onHand: 10,
            reserved: 3,
            available: 7,
        });
        expect(computeMovementCounters(product, "CONSUME", 2)).toEqual({
            onHand: 8,
            reserved: 1,
            available: 7,
        });
        expect(computeMovementCounters(product, "RETURN", 2)).toEqual({
            onHand: 10,
            reserved: 1,
            available: 9,
        });
        expect(computeMovementCounters(product, "DAMAGE", 2)).toEqual({
            onHand: 8,
            reserved: 1,
            available: 7,
        });
    });

    it("treats missing counters as zero", () => {
        expect(computeMovementCounters({}, "STOCK_IN", 3)).toEqual({
            onHand: 3,
            reserved: 0,
            available: 3,
        });
    });

    it("rejects an unknown movement type", () => {
        const error = captureError(() =>
            computeMovementCounters({ onHand: 1, reserved: 0 }, "TRANSFER", 1),
        );

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });
});

describe("movement invariants", () => {
    it("accepts a result that keeps on-hand at or above reserved", () => {
        expect(
            assertMovementResult("ADJUSTMENT", {
                onHand: 5,
                reserved: 5,
                available: 0,
            }),
        ).toEqual({ onHand: 5, reserved: 5, available: 0 });
    });

    it("rejects an adjustment that would make on-hand lower than reserved", () => {
        const error = captureError(() =>
            assertMovementResult("ADJUSTMENT", {
                onHand: 3,
                reserved: 4,
                available: -1,
            }),
        );

        expect(error).toMatchObject({
            status: 409,
            code: "INVALID_STATE",
            message:
                "Adjustment would make on-hand stock lower than reserved stock",
        });
    });

    it("rejects negative on-hand stock", () => {
        const error = captureError(() =>
            assertMovementResult("CONSUME", {
                onHand: -1,
                reserved: 0,
                available: -1,
            }),
        );

        expect(error).toMatchObject({
            status: 409,
            code: "INVALID_STATE",
            message: "CONSUME movement would make on-hand stock negative",
        });
    });

    it("rejects negative reserved stock", () => {
        const error = captureError(() =>
            assertMovementResult("RETURN", {
                onHand: 10,
                reserved: -1,
                available: 11,
            }),
        );

        expect(error).toMatchObject({
            status: 409,
            code: "INVALID_STATE",
            message: "RETURN movement would make reserved stock negative",
        });
    });
});

describe("movement quantity validation", () => {
    it("accepts a signed non-zero adjustment quantity", () => {
        expect(normalizeMovementQuantity("ADJUSTMENT", -5)).toBe(-5);
        expect(normalizeMovementQuantity("ADJUSTMENT", "4")).toBe(4);
    });

    it("rejects a zero adjustment", () => {
        const error = captureError(() =>
            normalizeMovementQuantity("ADJUSTMENT", 0, "delta"),
        );

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field: "delta" })],
        });
    });

    it.each(MOVEMENT_TYPES.filter((type) => type !== "ADJUSTMENT"))(
        "requires a positive quantity for %s",
        (type) => {
            for (const quantity of [0, -1]) {
                const error = captureError(() =>
                    normalizeMovementQuantity(type, quantity),
                );

                expect(error).toMatchObject({
                    status: 400,
                    code: "VALIDATION_ERROR",
                    details: [expect.objectContaining({ field: "quantity" })],
                });
            }
        },
    );

    it("rejects fractional and missing quantities", () => {
        expect(
            captureError(() => normalizeMovementQuantity("STOCK_IN", 1.5)),
        ).toMatchObject({ status: 400 });
        expect(
            captureError(() => normalizeMovementQuantity("STOCK_IN")),
        ).toMatchObject({ status: 400 });
    });
});

describe("stock-in validation", () => {
    it("normalizes the documented payload", () => {
        expect(
            validateStockInInput({
                productId: "7",
                quantity: "5",
                reference: "  PO-100  ",
                notes: "  Delivered to warehouse  ",
            }),
        ).toEqual({
            productId: 7,
            quantity: 5,
            reference: "PO-100",
            notes: "Delivered to warehouse",
        });
    });

    it("treats optional text as null when absent or blank", () => {
        expect(
            validateStockInInput({ productId: 1, quantity: 2 }),
        ).toEqual({
            productId: 1,
            quantity: 2,
            reference: null,
            notes: null,
        });

        expect(
            validateStockInInput({
                productId: 1,
                quantity: 2,
                reference: "   ",
                notes: "",
            }),
        ).toMatchObject({ reference: null, notes: null });
    });

    it.each([
        ["missing product", { quantity: 1 }, "productId"],
        ["invalid product", { productId: 0, quantity: 1 }, "productId"],
        ["missing quantity", { productId: 1 }, "quantity"],
        ["zero quantity", { productId: 1, quantity: 0 }, "quantity"],
        ["negative quantity", { productId: 1, quantity: -2 }, "quantity"],
    ])("rejects %s", (_label, payload, field) => {
        const error = captureError(() => validateStockInInput(payload));

        expect(error).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            details: [expect.objectContaining({ field })],
        });
    });

    it("rejects a non-object payload", () => {
        expect(captureError(() => validateStockInInput(null))).toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("combines the reference and notes into one ledger reason", () => {
        expect(buildStockInReason("PO-100", "Delivered")).toBe(
            "PO-100 — Delivered",
        );
        expect(buildStockInReason("PO-100", null)).toBe("PO-100");
        expect(buildStockInReason(null, null)).toBeNull();
    });
});

describe("adjustment validation", () => {
    it("normalizes a signed delta with a required reason", () => {
        expect(
            validateAdjustmentInput({
                productId: 3,
                delta: "-2",
                reason: "  Damaged in storage  ",
            }),
        ).toEqual({
            productId: 3,
            delta: -2,
            reason: "Damaged in storage",
        });
    });

    it.each([undefined, null, "", "   "])(
        "requires a reason (%s)",
        (reason) => {
            const error = captureError(() =>
                validateAdjustmentInput({ productId: 1, delta: -1, reason }),
            );

            expect(error).toMatchObject({
                status: 400,
                code: "VALIDATION_ERROR",
                details: [expect.objectContaining({ field: "reason" })],
            });
        },
    );

    it("rejects a zero or fractional delta", () => {
        expect(
            captureError(() =>
                validateAdjustmentInput({
                    productId: 1,
                    delta: 0,
                    reason: "Recount",
                }),
            ),
        ).toMatchObject({
            status: 400,
            details: [expect.objectContaining({ field: "delta" })],
        });

        expect(
            captureError(() =>
                validateAdjustmentInput({
                    productId: 1,
                    delta: 1.5,
                    reason: "Recount",
                }),
            ),
        ).toMatchObject({ status: 400 });
    });
});

describe("low-level movement input", () => {
    it("accepts each documented type with the required fields", () => {
        for (const type of MOVEMENT_TYPES) {
            const input = {
                productId: 1,
                type,
                quantity: type === "ADJUSTMENT" ? -1 : 1,
            };

            if (type === "ADJUSTMENT" || type === "DAMAGE") {
                input.reason = "Required reason";
            }

            expect(normalizeMovementInput(input)).toMatchObject({
                productId: 1,
                type,
                quantity: input.quantity,
            });
        }
    });

    it.each(["ADJUSTMENT", "DAMAGE"])(
        "requires a reason for %s movements",
        (type) => {
            const error = captureError(() =>
                normalizeMovementInput({
                    productId: 1,
                    type,
                    quantity: type === "ADJUSTMENT" ? -1 : 1,
                }),
            );

            expect(error).toMatchObject({
                status: 400,
                details: [expect.objectContaining({ field: "reason" })],
            });
        },
    );

    it("rejects unknown types and reference types", () => {
        expect(
            captureError(() =>
                normalizeMovementInput({
                    productId: 1,
                    type: "TRANSFER",
                    quantity: 1,
                }),
            ),
        ).toMatchObject({
            status: 400,
            details: [expect.objectContaining({ field: "type" })],
        });

        expect(
            captureError(() =>
                normalizeMovementInput({
                    productId: 1,
                    type: "STOCK_IN",
                    quantity: 1,
                    referenceType: "SUPPLIER",
                }),
            ),
        ).toMatchObject({
            status: 400,
            details: [expect.objectContaining({ field: "referenceType" })],
        });
    });

    it("requires a reference type when a reference id is provided", () => {
        const error = captureError(() =>
            normalizeMovementInput({
                productId: 1,
                type: "RELEASE",
                quantity: 1,
                referenceId: 9,
            }),
        );

        expect(error).toMatchObject({
            status: 400,
            details: [expect.objectContaining({ field: "referenceType" })],
        });
    });

    it("normalizes a documented reference", () => {
        expect(
            normalizeMovementInput({
                productId: 1,
                type: "RELEASE",
                quantity: 2,
                referenceType: "installation",
                referenceId: "15",
            }),
        ).toMatchObject({
            referenceType: "INSTALLATION",
            referenceId: 15,
        });
    });
});

describe("movement filters", () => {
    it("defaults to no filters", () => {
        expect(parseMovementFilters({})).toEqual({
            productId: null,
            type: null,
            from: null,
            to: null,
        });
    });

    it("parses product, type, and ISO timestamps", () => {
        const filters = parseMovementFilters({
            productId: "3",
            type: "stock_in",
            from: "2026-12-01T08:00:00.000Z",
            to: "2026-12-01T18:00:00.000Z",
        });

        expect(filters).toMatchObject({
            productId: 3,
            type: "STOCK_IN",
            from: new Date("2026-12-01T08:00:00.000Z"),
            to: new Date("2026-12-01T18:00:00.000Z"),
        });
    });

    it("expands date-only bounds to cover the whole day", () => {
        const filters = parseMovementFilters({
            from: "2026-12-01",
            to: "2026-12-01",
        });

        expect(filters.from).toEqual(new Date("2026-12-01T00:00:00.000Z"));
        expect(filters.to).toEqual(new Date("2026-12-01T23:59:59.999Z"));
    });

    it("rejects invalid filters", () => {
        expect(
            captureError(() => parseMovementFilters({ productId: "0" })),
        ).toMatchObject({ status: 400 });
        expect(
            captureError(() => parseMovementFilters({ type: "TRANSFER" })),
        ).toMatchObject({ status: 400 });
        expect(
            captureError(() => parseMovementFilters({ from: "not-a-date" })),
        ).toMatchObject({ status: 400 });
        expect(
            captureError(() =>
                parseMovementFilters({
                    from: "2026-12-02",
                    to: "2026-12-01",
                }),
            ),
        ).toMatchObject({
            status: 400,
            details: [expect.objectContaining({ field: "from" })],
        });
    });
});

describe("applyMovement", () => {
    const storedProduct = {
        id: 1,
        name: "Solar Panel",
        sku: "PANEL-001",
        onHand: 10,
        reserved: 3,
    };

    it("updates the product counters and appends one movement", async () => {
        const tx = fakeTransaction({ product: storedProduct });

        const result = await applyMovement(tx, {
            productId: 1,
            type: "STOCK_IN",
            quantity: 5,
            referenceType: "MANUAL",
        });

        expect(tx.product.updateMany).toHaveBeenCalledWith({
            where: { id: 1, onHand: 10, reserved: 3 },
            data: { onHand: 15, reserved: 3 },
        });
        expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
            data: {
                productId: 1,
                type: "STOCK_IN",
                quantity: 5,
                reason: null,
                referenceType: "MANUAL",
                referenceId: null,
            },
        });
        expect(result).toMatchObject({
            movement: {
                id: 42,
                productId: 1,
                type: "STOCK_IN",
                quantity: 5,
            },
            product: {
                id: 1,
                onHand: 15,
                reserved: 3,
                available: 12,
            },
        });
    });

    it("leaves counters untouched for an audit-only release", async () => {
        const tx = fakeTransaction({ product: storedProduct });

        const result = await applyMovement(tx, {
            productId: 1,
            type: "RELEASE",
            quantity: 2,
            referenceType: "INSTALLATION",
            referenceId: 5,
        });

        expect(tx.product.updateMany).not.toHaveBeenCalled();
        expect(tx.inventoryMovement.create).toHaveBeenCalledTimes(1);
        expect(result.product).toMatchObject({
            onHand: 10,
            reserved: 3,
            available: 7,
        });
    });

    it("returns 404 when the product does not exist", async () => {
        const tx = fakeTransaction({ product: null });

        await expect(
            applyMovement(tx, {
                productId: 99,
                type: "STOCK_IN",
                quantity: 1,
            }),
        ).rejects.toMatchObject({
            status: 404,
            code: "NOT_FOUND",
        });
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it("rejects an invalid adjustment before writing anything", async () => {
        const tx = fakeTransaction({
            product: { ...storedProduct, onHand: 5, reserved: 4 },
        });

        await expect(
            applyMovement(tx, {
                productId: 1,
                type: "ADJUSTMENT",
                quantity: -2,
                reason: "Recount",
            }),
        ).rejects.toMatchObject({
            status: 409,
            code: "INVALID_STATE",
        });
        expect(tx.product.updateMany).not.toHaveBeenCalled();
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it("fails safely when counters changed concurrently", async () => {
        const tx = fakeTransaction({ product: storedProduct, updateCount: 0 });

        await expect(
            applyMovement(tx, {
                productId: 1,
                type: "STOCK_IN",
                quantity: 1,
            }),
        ).rejects.toMatchObject({
            status: 409,
            code: "CONFLICT",
        });
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    });

    it("requires a transaction client", async () => {
        await expect(
            applyMovement({}, { productId: 1, type: "STOCK_IN", quantity: 1 }),
        ).rejects.toThrow(/transaction client/);
    });
});

describe("append-only surface and serialization", () => {
    it("does not expose movement update or delete operations", () => {
        const mutatingExports = Object.keys(inventoryService).filter((name) =>
            /^(update|delete|remove)/i.test(name),
        );

        expect(mutatingExports).toEqual([]);
    });

    it("serializes ledger rows with optional product context", () => {
        const movement = {
            id: 1,
            productId: 2,
            type: "STOCK_IN",
            quantity: 5,
            reason: "PO-1",
            referenceType: "MANUAL",
            referenceId: null,
            createdAt: new Date("2026-12-01T00:00:00Z"),
            product: { id: 2, name: "Panel", sku: "PANEL-001" },
        };

        expect(serializeMovement(movement)).toEqual({
            id: 1,
            productId: 2,
            type: "STOCK_IN",
            quantity: 5,
            reason: "PO-1",
            referenceType: "MANUAL",
            referenceId: null,
            createdAt: movement.createdAt,
            product: { id: 2, name: "Panel", sku: "PANEL-001" },
        });

        expect(
            serializeMovement({ ...movement, product: undefined }),
        ).not.toHaveProperty("product");
    });
});

describe("low-stock alerts", () => {
    it("alerts only when the threshold is non-zero and availability is at or below it", () => {
        expect(
            isLowStock({ onHand: 4, reserved: 0, lowStockThreshold: 5 }),
        ).toBe(true);
        expect(
            isLowStock({ onHand: 5, reserved: 0, lowStockThreshold: 5 }),
        ).toBe(true);
        expect(
            isLowStock({ onHand: 6, reserved: 0, lowStockThreshold: 5 }),
        ).toBe(false);
        expect(
            isLowStock({ onHand: 0, reserved: 0, lowStockThreshold: 0 }),
        ).toBe(false);
        expect(
            isLowStock({ onHand: 8, reserved: 5, lowStockThreshold: 3 }),
        ).toBe(true);
        expect(
            isLowStock({ onHand: 8, reserved: 4, lowStockThreshold: 3 }),
        ).toBe(false);
    });
});

describe("allocation payload validation", () => {
    it("treats an omitted filter as every product", () => {
        expect(validateAllocationInput(undefined)).toEqual({
            productIds: null,
        });
        expect(validateAllocationInput({})).toEqual({ productIds: null });
    });

    it("accepts a single id, a string id, or an array and removes duplicates", () => {
        expect(validateAllocationInput({ productIds: 3 })).toEqual({
            productIds: [3],
        });
        expect(validateAllocationInput({ productIds: "3" })).toEqual({
            productIds: [3],
        });
        expect(
            validateAllocationInput({ productIds: [1, "2", 2, 1] }),
        ).toEqual({ productIds: [1, 2] });
        expect(validateAllocationInput({ productIds: [] })).toEqual({
            productIds: [],
        });
    });

    it("rejects invalid ids and non-object payloads", () => {
        for (const value of [0, -1, 1.5, "abc", [1, 0], true]) {
            expect(() =>
                validateAllocationInput({ productIds: value }),
            ).toThrow(/positive integer/);
        }

        for (const payload of [[], "body"]) {
            expect(() => validateAllocationInput(payload)).toThrow(
                /must be an object/,
            );
        }
    });
});
