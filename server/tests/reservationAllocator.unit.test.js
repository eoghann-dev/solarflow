import { describe, expect, it, vi } from "vitest";

import {
    allocateReservations,
    computeDemand,
    normalizeProductIds,
    planAllocations,
} from "../src/modules/inventory/reservationAllocator.js";

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

function makeItem(overrides = {}) {
    const invoiceId = overrides.invoiceId ?? 1;
    const itemId = overrides.id ?? 1;

    return {
        id: itemId,
        invoiceId,
        productId: 1,
        quantity: 5,
        reservedQty: 0,
        consumedQty: 0,
        invoice: {
            id: invoiceId,
            number: `INV-2026-${String(invoiceId).padStart(4, "0")}`,
            approvedAt: new Date("2026-12-01T08:00:00Z"),
        },
        product: {
            id: 1,
            name: "Solar Panel",
            sku: "PANEL-001",
            onHand: 10,
            reserved: 0,
        },
        ...overrides,
    };
}

function fakeTransaction({
    items = [],
    products = [],
    productUpdateCount = 1,
    invoiceItemUpdateCount = 1,
} = {}) {
    const productState = new Map(
        products.map((product) => [product.id, { ...product }]),
    );
    let movementId = 0;
    let activityId = 0;

    return {
        invoiceItem: {
            findMany: vi.fn(async () => items),
            updateMany: vi.fn(async () => ({
                count: invoiceItemUpdateCount,
            })),
        },
        product: {
            findUnique: vi.fn(async ({ where }) => {
                return productState.get(where.id) ?? null;
            }),
            updateMany: vi.fn(async ({ where, data }) => {
                if (productUpdateCount === 0) return { count: 0 };

                const product = productState.get(where.id);
                if (!product) return { count: 0 };

                Object.assign(product, data);
                return { count: 1 };
            }),
        },
        inventoryMovement: {
            create: vi.fn(async ({ data }) => ({
                id: ++movementId,
                createdAt: new Date("2026-12-01T12:00:00Z"),
                ...data,
            })),
        },
        activity: {
            create: vi.fn(async ({ data }) => ({
                id: ++activityId,
                createdAt: new Date("2026-12-01T12:00:00Z"),
                ...data,
            })),
        },
    };
}

describe("computeDemand", () => {
    it("subtracts existing reservations and finalized consumption", () => {
        expect(
            computeDemand({ quantity: 10, consumedQty: 2, reservedQty: 3 }),
        ).toBe(5);
        expect(computeDemand({ quantity: 5 })).toBe(5);
    });

    it("never returns a negative demand", () => {
        expect(
            computeDemand({ quantity: 5, consumedQty: 3, reservedQty: 4 }),
        ).toBe(0);
        expect(
            computeDemand({ quantity: 0, consumedQty: 0, reservedQty: 0 }),
        ).toBe(0);
    });
});

describe("normalizeProductIds", () => {
    it("treats an absent filter as every product", () => {
        expect(normalizeProductIds()).toBeNull();
        expect(normalizeProductIds(null)).toBeNull();
    });

    it("accepts a single id or an array and removes duplicates", () => {
        expect(normalizeProductIds(3)).toEqual([3]);
        expect(normalizeProductIds("4")).toEqual([4]);
        expect(normalizeProductIds([2, "2", 3])).toEqual([2, 3]);
        expect(normalizeProductIds([])).toEqual([]);
    });

    it.each([0, -1, 1.5, "abc", {}])(
        "rejects an invalid product id (%s)",
        (value) => {
            const error = captureError(() => normalizeProductIds(value));

            expect(error).toMatchObject({
                status: 400,
                code: "VALIDATION_ERROR",
                details: [
                    expect.objectContaining({ field: "productIds" }),
                ],
            });
        },
    );
});

describe("planAllocations", () => {
    it("reserves older demand first and reports the partial shortage", () => {
        const first = makeItem({
            id: 11,
            invoiceId: 1,
            quantity: 4,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 5,
                reserved: 0,
            },
        });
        const second = makeItem({
            id: 12,
            invoiceId: 2,
            quantity: 4,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 5,
                reserved: 0,
            },
        });

        const { planned, shortages } = planAllocations([first, second]);

        expect(planned).toHaveLength(2);
        expect(planned[0]).toMatchObject({
            quantity: 4,
            reservedQty: 4,
            remainingDemand: 0,
        });
        expect(planned[0].item.id).toBe(11);
        expect(planned[1]).toMatchObject({
            quantity: 1,
            reservedQty: 1,
            remainingDemand: 3,
        });
        expect(planned[1].item.id).toBe(12);

        expect(shortages).toHaveLength(1);
        expect(shortages[0]).toMatchObject({
            quantity: 3,
            reservedQty: 1,
            remainingDemand: 3,
        });
        expect(shortages[0].item.id).toBe(12);
    });

    it("allocates each product from its own available stock", () => {
        const panel = makeItem({
            id: 21,
            invoiceId: 1,
            productId: 1,
            quantity: 4,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 2,
                reserved: 0,
            },
        });
        const inverter = makeItem({
            id: 22,
            invoiceId: 2,
            productId: 2,
            quantity: 4,
            product: {
                id: 2,
                name: "Inverter",
                sku: "INV-001",
                onHand: 10,
                reserved: 0,
            },
        });

        const { planned, shortages } = planAllocations([panel, inverter]);

        expect(planned).toHaveLength(2);
        expect(planned[0]).toMatchObject({ quantity: 2, remainingDemand: 2 });
        expect(planned[1]).toMatchObject({ quantity: 4, remainingDemand: 0 });

        expect(shortages).toHaveLength(1);
        expect(shortages[0].item.productId).toBe(1);
        expect(shortages[0].quantity).toBe(2);
    });

    it("respects an existing partial reservation", () => {
        const item = makeItem({
            quantity: 5,
            reservedQty: 2,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 5,
                reserved: 2,
            },
        });

        const { planned, shortages } = planAllocations([item]);

        expect(planned).toHaveLength(1);
        expect(planned[0]).toMatchObject({
            quantity: 3,
            reservedQty: 5,
            remainingDemand: 0,
        });
        expect(shortages).toEqual([]);
    });

    it("returns a full shortage when no stock is available", () => {
        const item = makeItem({
            quantity: 5,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 0,
                reserved: 0,
            },
        });

        const { planned, shortages } = planAllocations([item]);

        expect(planned).toEqual([]);
        expect(shortages).toHaveLength(1);
        expect(shortages[0]).toMatchObject({
            quantity: 5,
            reservedQty: 0,
        });
    });

    it("returns nothing for a fully reserved line", () => {
        const item = makeItem({
            quantity: 5,
            reservedQty: 5,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 5,
                reserved: 5,
            },
        });

        expect(planAllocations([item])).toEqual({
            planned: [],
            shortages: [],
        });
    });
});

describe("allocateReservations", () => {
    it("requires a transaction client", async () => {
        await expect(allocateReservations({})).rejects.toThrow(
            /transaction client/,
        );
    });

    it("reserves stock, updates the line, and appends the ledger and activity", async () => {
        const item = makeItem({ id: 7, invoiceId: 3, quantity: 5 });
        const tx = fakeTransaction({
            items: [item],
            products: [
                {
                    id: 1,
                    name: "Solar Panel",
                    sku: "PANEL-001",
                    onHand: 10,
                    reserved: 0,
                },
            ],
        });

        const result = await allocateReservations(tx);

        expect(result).toEqual({
            allocated: [
                {
                    invoiceId: 3,
                    invoiceNumber: "INV-2026-0003",
                    invoiceItemId: 7,
                    productId: 1,
                    sku: "PANEL-001",
                    productName: "Solar Panel",
                    quantity: 5,
                    reservedQty: 5,
                },
            ],
            remainingShortages: [],
        });

        expect(tx.product.updateMany).toHaveBeenCalledWith({
            where: { id: 1, onHand: 10, reserved: 0 },
            data: { onHand: 10, reserved: 5 },
        });
        expect(tx.invoiceItem.updateMany).toHaveBeenCalledWith({
            where: { id: 7, reservedQty: 0 },
            data: { reservedQty: 5 },
        });
        expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
            data: {
                productId: 1,
                type: "RESERVE",
                quantity: 5,
                reason: "Reserved for invoice INV-2026-0003",
                referenceType: "INVOICE",
                referenceId: 3,
            },
        });
        expect(tx.activity.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                type: "INVENTORY_RESERVATION",
                entityType: "Invoice",
                entityId: 3,
                summary:
                    "Reserved 5 × Solar Panel for INV-2026-0003",
                metadata: expect.objectContaining({
                    invoiceId: 3,
                    invoiceNumber: "INV-2026-0003",
                    invoiceItemId: 7,
                    productId: 1,
                    sku: "PANEL-001",
                    quantity: 5,
                    reservedQty: 5,
                    remainingDemand: 0,
                    onHand: 10,
                    productReserved: 5,
                    available: 5,
                }),
            }),
        });
    });

    it("is idempotent when the line is already reserved", async () => {
        const item = makeItem({ id: 8, quantity: 5, reservedQty: 5 });
        const tx = fakeTransaction({
            items: [item],
            products: [
                {
                    id: 1,
                    name: "Solar Panel",
                    sku: "PANEL-001",
                    onHand: 5,
                    reserved: 5,
                },
            ],
        });

        const result = await allocateReservations(tx);

        expect(result).toEqual({
            allocated: [],
            remainingShortages: [],
        });
        expect(tx.product.updateMany).not.toHaveBeenCalled();
        expect(tx.invoiceItem.updateMany).not.toHaveBeenCalled();
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
        expect(tx.activity.create).not.toHaveBeenCalled();
    });

    it("reports a shortage without writing when stock is unavailable", async () => {
        const item = makeItem({
            id: 9,
            quantity: 4,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 0,
                reserved: 0,
            },
        });
        const tx = fakeTransaction({
            items: [item],
            products: [
                {
                    id: 1,
                    name: "Solar Panel",
                    sku: "PANEL-001",
                    onHand: 0,
                    reserved: 0,
                },
            ],
        });

        const result = await allocateReservations(tx);

        expect(result.allocated).toEqual([]);
        expect(result.remainingShortages).toEqual([
            {
                invoiceId: 1,
                invoiceNumber: "INV-2026-0001",
                invoiceItemId: 9,
                productId: 1,
                sku: "PANEL-001",
                productName: "Solar Panel",
                quantity: 4,
                reservedQty: 0,
                orderedQuantity: 4,
                consumedQty: 0,
            },
        ]);
        expect(tx.product.updateMany).not.toHaveBeenCalled();
        expect(tx.invoiceItem.updateMany).not.toHaveBeenCalled();
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
        expect(tx.activity.create).not.toHaveBeenCalled();
    });

    it("filters the query by product ids", async () => {
        const tx = fakeTransaction({ items: [] });

        await allocateReservations(tx, [4, "4", 7]);

        expect(tx.invoiceItem.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    productId: { in: [4, 7] },
                }),
            }),
        );
    });

    it("returns a no-op for an empty product filter", async () => {
        const tx = fakeTransaction({ items: [] });

        const result = await allocateReservations(tx, []);

        expect(result).toEqual({
            allocated: [],
            remainingShortages: [],
        });
        expect(tx.invoiceItem.findMany).not.toHaveBeenCalled();
    });

    it("fails safely when the product counters changed concurrently", async () => {
        const item = makeItem({ id: 10, quantity: 5 });
        const tx = fakeTransaction({
            items: [item],
            products: [
                {
                    id: 1,
                    name: "Solar Panel",
                    sku: "PANEL-001",
                    onHand: 10,
                    reserved: 0,
                },
            ],
            productUpdateCount: 0,
        });

        await expect(allocateReservations(tx)).rejects.toMatchObject({
            status: 409,
            code: "CONFLICT",
        });
        expect(tx.invoiceItem.updateMany).not.toHaveBeenCalled();
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
        expect(tx.activity.create).not.toHaveBeenCalled();
    });

    it("treats stale availability as a retryable conflict", async () => {
        const item = makeItem({
            id: 12,
            quantity: 4,
            product: {
                id: 1,
                name: "Solar Panel",
                sku: "PANEL-001",
                onHand: 5,
                reserved: 0,
            },
        });
        const tx = fakeTransaction({
            items: [item],
            products: [
                {
                    id: 1,
                    name: "Solar Panel",
                    sku: "PANEL-001",
                    onHand: 5,
                    reserved: 4,
                },
            ],
        });

        await expect(allocateReservations(tx)).rejects.toMatchObject({
            status: 409,
            code: "CONFLICT",
        });
        expect(tx.invoiceItem.updateMany).not.toHaveBeenCalled();
        expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
        expect(tx.activity.create).not.toHaveBeenCalled();
    });

    it("fails safely when the invoice line changed concurrently", async () => {
        const item = makeItem({ id: 11, quantity: 5 });
        const tx = fakeTransaction({
            items: [item],
            products: [
                {
                    id: 1,
                    name: "Solar Panel",
                    sku: "PANEL-001",
                    onHand: 10,
                    reserved: 0,
                },
            ],
            invoiceItemUpdateCount: 0,
        });

        await expect(allocateReservations(tx)).rejects.toMatchObject({
            status: 409,
            code: "CONFLICT",
        });
        expect(tx.activity.create).not.toHaveBeenCalled();
    });
});
