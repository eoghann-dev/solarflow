import { describe, expect, it, vi } from "vitest";

import {
    computeMovementCounters,
    assertMovementResult,
} from "../src/modules/inventory/inventory.service.js";
import {
    computeOutstandingReleased,
    computeReleasable,
    formatInstallationNumber,
    nextInstallationNumber,
    serializeInstallation,
    serializeInstallationItem,
    validateActionInput,
    validateCancelInput,
    validateCreateInstallationInput,
    validateDamageInput,
    validateStatusTransition,
    validateUpdateInstallationInput,
} from "../src/modules/installations/installations.service.js";
import {
    addCalendarMonths,
    buildWarrantyCreate,
    normalizeDurationMonths,
} from "../src/modules/warranties/warranties.service.js";

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

function fakeTransaction(numbers = []) {
    return {
        $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
        installation: {
            findMany: vi.fn(async () =>
                numbers.map((number) => ({ number })),
            ),
        },
    };
}

describe("installation create validation", () => {
    it("accepts invoice-backed lines and normalizes the payload", () => {
        const validated = validateCreateInstallationInput({
            customerId: "4",
            invoiceId: "9",
            scheduledFor: "2026-12-10T09:00:00.000Z",
            notes: "  Roof access via rear  ",
            items: [{ invoiceItemId: 12, quantity: "2" }],
        });

        expect(validated).toMatchObject({
            customerId: 4,
            invoiceId: 9,
            notes: "Roof access via rear",
        });
        expect(validated.items).toEqual([
            { type: "invoice", invoiceItemId: 12, quantity: 2 },
        ]);
        expect(validated.scheduledFor.toISOString()).toBe(
            "2026-12-10T09:00:00.000Z",
        );
    });

    it("accepts standalone lines without an invoice", () => {
        const validated = validateCreateInstallationInput({
            customerId: 4,
            items: [{ productId: 3, quantity: 1 }],
        });

        expect(validated).toMatchObject({ customerId: 4, invoiceId: null });
        expect(validated.items).toEqual([
            { type: "standalone", productId: 3, quantity: 1 },
        ]);
    });

    it("rejects mixing invoice-backed and standalone lines", () => {
        const error = captureError(() =>
            validateCreateInstallationInput({
                customerId: 4,
                invoiceId: 9,
                items: [
                    { invoiceItemId: 1, quantity: 1 },
                    { productId: 2, quantity: 1 },
                ],
            }),
        );

        expect(error).toMatchObject({ status: 400 });
        expect(error.code).toBe("VALIDATION_ERROR");
    });

    it("requires product lines for a standalone installation", () => {
        const error = captureError(() =>
            validateCreateInstallationInput({
                customerId: 4,
                items: [{ invoiceItemId: 1, quantity: 1 }],
            }),
        );

        expect(error.status).toBe(400);
        expect(error.message).toContain("Standalone installations");
    });

    it("requires invoice lines when an invoice is supplied", () => {
        const error = captureError(() =>
            validateCreateInstallationInput({
                customerId: 4,
                invoiceId: 9,
                items: [{ productId: 1, quantity: 1 }],
            }),
        );

        expect(error.status).toBe(400);
        expect(error.message).toContain("Invoice-backed installations");
    });

    it("rejects duplicate invoice items and duplicate standalone products", () => {
        const invoiceError = captureError(() =>
            validateCreateInstallationInput({
                customerId: 4,
                invoiceId: 9,
                items: [
                    { invoiceItemId: 1, quantity: 1 },
                    { invoiceItemId: 1, quantity: 1 },
                ],
            }),
        );
        expect(invoiceError.status).toBe(400);

        const productError = captureError(() =>
            validateCreateInstallationInput({
                customerId: 4,
                items: [
                    { productId: 1, quantity: 1 },
                    { productId: 1, quantity: 1 },
                ],
            }),
        );
        expect(productError.status).toBe(400);
    });

    it("rejects empty items and non-positive quantities", () => {
        expect(
            captureError(() =>
                validateCreateInstallationInput({ customerId: 4, items: [] }),
            ).status,
        ).toBe(400);
        expect(
            captureError(() =>
                validateCreateInstallationInput({
                    customerId: 4,
                    items: [{ productId: 1, quantity: 0 }],
                }),
            ).status,
        ).toBe(400);
    });
});

describe("installation update validation", () => {
    it("normalizes status and trims notes", () => {
        expect(
            validateUpdateInstallationInput({
                status: "scheduled",
                notes: "  Call ahead  ",
            }),
        ).toEqual({ status: "SCHEDULED", notes: "Call ahead" });
    });

    it("rejects an empty update", () => {
        const error = captureError(() =>
            validateUpdateInstallationInput({}),
        );

        expect(error).toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    });

    it("rejects an invalid schedule date", () => {
        const error = captureError(() =>
            validateUpdateInstallationInput({ scheduledFor: "not-a-date" }),
        );

        expect(error.status).toBe(400);
    });

    it("allows clearing the schedule and notes", () => {
        expect(
            validateUpdateInstallationInput({ scheduledFor: null, notes: "" }),
        ).toEqual({ scheduledFor: null, notes: null });
    });
});

describe("installation action validation", () => {
    it("normalizes action items", () => {
        expect(
            validateActionInput({ items: [{ itemId: "2", quantity: "3" }] }),
        ).toEqual({ items: [{ itemId: 2, quantity: 3, reason: null }] });
    });

    it("rejects duplicate or empty action items", () => {
        expect(
            captureError(() =>
                validateActionInput({
                    items: [
                        { itemId: 1, quantity: 1 },
                        { itemId: 1, quantity: 1 },
                    ],
                }),
            ).status,
        ).toBe(400);
        expect(
            captureError(() => validateActionInput({ items: [] })).status,
        ).toBe(400);
    });

    it("requires a reason for damage", () => {
        const error = captureError(() =>
            validateDamageInput({ items: [{ itemId: 1, quantity: 1 }] }),
        );

        expect(error.status).toBe(400);
        expect(error.message).toContain("reason");

        expect(
            validateDamageInput({
                items: [{ itemId: 1, quantity: 1, reason: "  Cracked  " }],
            }),
        ).toEqual({
            items: [{ itemId: 1, quantity: 1, reason: "Cracked" }],
        });
    });

    it("normalizes cancellation reasons and accepts an empty body", () => {
        expect(validateCancelInput()).toEqual({ reason: null });
        expect(validateCancelInput({ reason: "  Weather  " })).toEqual({
            reason: "Weather",
        });
        expect(
            captureError(() =>
                validateCancelInput({ reason: "x".repeat(501) }),
            ).status,
        ).toBe(400);
    });
});

describe("installation quantities", () => {
    it("computes outstanding released units and never goes negative", () => {
        expect(
            computeOutstandingReleased({
                releasedQty: 5,
                consumedQty: 1,
                returnedQty: 2,
                damagedQty: 1,
            }),
        ).toBe(1);
        expect(
            computeOutstandingReleased({
                releasedQty: 1,
                consumedQty: 2,
                returnedQty: 0,
                damagedQty: 0,
            }),
        ).toBe(0);
    });

    it("caps standalone release by the planned quantity only", () => {
        expect(
            computeReleasable({
                invoiceItemId: null,
                quantity: 5,
                releasedQty: 2,
                consumedQty: 0,
                returnedQty: 0,
                damagedQty: 0,
            }),
        ).toBe(3);
    });

    it("caps invoice-backed release by the reservation and planned quantity", () => {
        expect(
            computeReleasable({
                invoiceItemId: 7,
                quantity: 5,
                releasedQty: 1,
                consumedQty: 0,
                returnedQty: 0,
                damagedQty: 0,
                invoiceItem: { reservedQty: 2 },
            }),
        ).toBe(1);

        expect(
            computeReleasable({
                invoiceItemId: 7,
                quantity: 5,
                releasedQty: 0,
                consumedQty: 0,
                returnedQty: 0,
                damagedQty: 0,
                invoiceItem: { reservedQty: 10 },
            }),
        ).toBe(5);

        expect(
            computeReleasable({
                invoiceItemId: 7,
                quantity: 5,
                releasedQty: 0,
                consumedQty: 0,
                returnedQty: 0,
                damagedQty: 0,
                invoiceItem: null,
            }),
        ).toBe(0);
    });
});

describe("installation status transitions", () => {
    it("allows only the forward PATCH transitions", () => {
        expect(validateStatusTransition("PENDING", "SCHEDULED")).toBe(
            "SCHEDULED",
        );
        expect(validateStatusTransition("SCHEDULED", "IN_PROGRESS")).toBe(
            "IN_PROGRESS",
        );
        expect(validateStatusTransition("PENDING", "PENDING")).toBe("PENDING");
    });

    it("rejects skipping or reversing transitions", () => {
        expect(
            captureError(() =>
                validateStatusTransition("PENDING", "IN_PROGRESS"),
            ).status,
        ).toBe(409);
        expect(
            captureError(() =>
                validateStatusTransition("SCHEDULED", "PENDING"),
            ).status,
        ).toBe(409);
    });

    it("routes terminal states through the complete and cancel endpoints", () => {
        const completed = captureError(() =>
            validateStatusTransition("IN_PROGRESS", "COMPLETED"),
        );
        expect(completed.status).toBe(409);
        expect(completed.message).toContain("complete endpoint");

        const cancelled = captureError(() =>
            validateStatusTransition("SCHEDULED", "CANCELLED"),
        );
        expect(cancelled.status).toBe(409);
        expect(cancelled.message).toContain("cancel endpoint");
    });

    it("rejects any status change after a terminal state", () => {
        expect(
            captureError(() =>
                validateStatusTransition("COMPLETED", "IN_PROGRESS"),
            ).status,
        ).toBe(409);
        expect(
            captureError(() =>
                validateStatusTransition("CANCELLED", "SCHEDULED"),
            ).status,
        ).toBe(409);
    });
});

describe("installation numbering", () => {
    it("formats global INS numbers with four digits", () => {
        expect(formatInstallationNumber(1)).toBe("INS-0001");
        expect(formatInstallationNumber(42)).toBe("INS-0042");
        expect(() => formatInstallationNumber(0)).toThrow();
    });

    it("takes the highest existing suffix and ignores malformed numbers", async () => {
        const tx = fakeTransaction(["INS-0001", "INS-0009", "INS-BAD", "X"]);

        await expect(nextInstallationNumber(tx)).resolves.toBe("INS-0010");
        expect(tx.$queryRaw).toHaveBeenCalled();
    });

    it("starts at INS-0001 when the table is empty", async () => {
        await expect(nextInstallationNumber(fakeTransaction([]))).resolves.toBe(
            "INS-0001",
        );
    });
});

describe("installation serialization", () => {
    function item(overrides = {}) {
        return {
            id: 1,
            installationId: 2,
            productId: 3,
            product: {
                id: 3,
                name: "Panel",
                sku: "PANEL",
                onHand: 10,
                reserved: 4,
                defaultWarrantyMonths: 12,
            },
            invoiceItemId: null,
            quantity: 5,
            releasedQty: 2,
            consumedQty: 0,
            returnedQty: 0,
            damagedQty: 0,
            ...overrides,
        };
    }

    it("exposes standalone flags and computed quantities", () => {
        const serialized = serializeInstallationItem(item());

        expect(serialized).toMatchObject({
            isStandalone: true,
            quantity: 5,
            releasedQty: 2,
            outstandingReleased: 2,
            releasable: 3,
            product: { available: 6 },
        });
    });

    it("marks invoice-backed lines and totals the installation", () => {
        const serialized = serializeInstallation({
            id: 2,
            number: "INS-0001",
            status: "IN_PROGRESS",
            customerId: 1,
            customer: { id: 1, name: "Ada" },
            invoiceId: 4,
            invoice: { id: 4, number: "INV-2026-0001", status: "APPROVED" },
            items: [
                item({
                    id: 1,
                    invoiceItemId: 9,
                    invoiceItem: { reservedQty: 5 },
                    releasedQty: 3,
                    consumedQty: 1,
                }),
                item({ id: 2, releasedQty: 1 }),
            ],
            warranties: [],
        });

        expect(serialized.items[0].isStandalone).toBe(false);
        expect(serialized).toMatchObject({
            quantity: 10,
            releasedQty: 4,
            consumedQty: 1,
            outstandingReleased: 3,
            itemCount: 2,
        });
    });
});

describe("standalone movement effects", () => {
    const product = { onHand: 10, reserved: 4 };

    it("deducts on-hand stock on standalone release", () => {
        expect(
            computeMovementCounters(product, "RELEASE", 3, {
                standalone: true,
            }),
        ).toEqual({ onHand: 7, reserved: 4, available: 3 });
    });

    it("leaves counters untouched on invoice-backed release", () => {
        expect(
            computeMovementCounters(product, "RELEASE", 3, {
                standalone: false,
            }),
        ).toEqual({ onHand: 10, reserved: 4, available: 6 });
    });

    it("restores on-hand stock on standalone return", () => {
        expect(
            computeMovementCounters(product, "RETURN", 2, {
                standalone: true,
            }),
        ).toEqual({ onHand: 12, reserved: 4, available: 8 });
    });

    it("releases the reservation on invoice-backed return", () => {
        expect(
            computeMovementCounters(product, "RETURN", 2, {
                standalone: false,
            }),
        ).toEqual({ onHand: 10, reserved: 2, available: 8 });
    });

    it("does not double-deduct standalone damage", () => {
        expect(
            computeMovementCounters(product, "DAMAGE", 2, {
                standalone: true,
            }),
        ).toEqual({ onHand: 10, reserved: 4, available: 6 });
    });

    it("deducts both buckets on invoice-backed damage", () => {
        expect(
            computeMovementCounters(product, "DAMAGE", 2, {
                standalone: false,
            }),
        ).toEqual({ onHand: 8, reserved: 2, available: 6 });
    });

    it("deducts both buckets on consume for either line type", () => {
        expect(
            computeMovementCounters(product, "CONSUME", 2, {
                standalone: true,
            }),
        ).toEqual({ onHand: 8, reserved: 2, available: 6 });
        expect(
            computeMovementCounters(product, "CONSUME", 2, {
                standalone: false,
            }),
        ).toEqual({ onHand: 8, reserved: 2, available: 6 });
    });

    it("rejects a standalone release that exceeds availability", () => {
        expect(
            captureError(() =>
                assertMovementResult(
                    "RELEASE",
                    computeMovementCounters(product, "RELEASE", 7, {
                        standalone: true,
                    }),
                ),
            ).status,
        ).toBe(409);
    });
});

describe("warranty date math", () => {
    it("clamps to the last day of the target month", () => {
        expect(
            addCalendarMonths(new Date("2026-01-31T00:00:00.000Z"), 1).toISOString(),
        ).toBe("2026-02-28T00:00:00.000Z");
        expect(
            addCalendarMonths(new Date("2028-01-31T00:00:00.000Z"), 1).toISOString(),
        ).toBe("2028-02-29T00:00:00.000Z");
        expect(
            addCalendarMonths(new Date("2026-12-15T00:00:00.000Z"), 12).toISOString(),
        ).toBe("2027-12-15T00:00:00.000Z");
    });

    it("validates duration months", () => {
        expect(normalizeDurationMonths(12)).toBe(12);
        expect(normalizeDurationMonths("24")).toBe(24);
        expect(() => normalizeDurationMonths(-1)).toThrow();
        expect(() => normalizeDurationMonths(1.5)).toThrow();
        expect(() => normalizeDurationMonths(1_201)).toThrow();
    });

    it("builds the completion warranty payload from product defaults", () => {
        const startDate = new Date("2026-06-30T00:00:00.000Z");
        const payload = buildWarrantyCreate({
            installationId: 2,
            installationItemId: 3,
            product: { id: 4, defaultWarrantyMonths: 12 },
            quantity: 2,
            startDate,
        });

        expect(payload).toMatchObject({
            installationId: 2,
            installationItemId: 3,
            productId: 4,
            quantity: 2,
            durationMonths: 12,
            startDate,
        });
        expect(payload.expiresAt.toISOString()).toBe(
            "2027-06-30T00:00:00.000Z",
        );
    });
});
