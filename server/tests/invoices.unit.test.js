import { describe, expect, it, vi } from "vitest";

import {
    buildInvoiceItemCreate,
    buildReservationReleasePlan,
    computeInvoiceHasShortage,
    computeInvoiceTotal,
    computeItemRemainingDemand,
    computeOutstandingReleased,
    computeVoidBlockers,
    findVoidBlocker,
    formatInvoiceNumber,
    getInvoiceYear,
    nextInvoiceNumber,
    normalizeInvoiceId,
    normalizeShortageFilter,
    serializeInvoice,
    validateVoidInput,
} from "../src/modules/invoices/invoices.service.js";

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

function fakeTransaction(numbersByYear = {}) {
    const findMany = vi.fn(async ({ where }) => {
        const prefix = where.number.startsWith;
        const rows = numbersByYear[prefix] ?? [];
        return rows.map((number) => ({ number }));
    });

    return {
        $queryRaw: vi.fn().mockResolvedValue([{ lock: null }]),
        invoice: { findMany },
    };
}

function baseInvoice(overrides = {}) {
    return {
        id: 5,
        number: "INV-2026-0001",
        status: "PENDING",
        customerId: 1,
        customer: { id: 1, name: "Ada Solar", email: null, phone: null },
        quotationId: 3,
        quotation: { id: 3, number: "QT-2026-0001" },
        approvedAt: null,
        voidedAt: null,
        voidReason: null,
        items: [
            {
                id: 9,
                productId: 10,
                nameSnapshot: "Solar Panel",
                quantity: 2,
                unitPrice: "180.00",
                reservedQty: 0,
                consumedQty: 0,
                returnedQty: 0,
                damagedQty: 0,
            },
        ],
        createdAt: new Date("2026-12-01T00:00:00Z"),
        updatedAt: new Date("2026-12-01T00:00:00Z"),
        ...overrides,
    };
}

describe("invoice item snapshots", () => {
    it("copies the stored quotation snapshot verbatim", () => {
        expect(
            buildInvoiceItemCreate({
                productId: 10,
                nameSnapshot: "Solar Panel (old name)",
                quantity: 3,
                unitPrice: "150.50",
            }),
        ).toEqual({
            productId: 10,
            nameSnapshot: "Solar Panel (old name)",
            quantity: 3,
            unitPrice: "150.50",
        });
    });

    it("normalizes decimal prices to two places", () => {
        expect(
            buildInvoiceItemCreate({
                productId: 10,
                nameSnapshot: "Panel",
                quantity: 1,
                unitPrice: 180,
            }).unitPrice,
        ).toBe("180.00");
    });
});

describe("invoice totals", () => {
    it("sums quantity times unit price", () => {
        expect(
            computeInvoiceTotal([
                { quantity: 2, unitPrice: "180.00" },
                { quantity: 3, unitPrice: "25.50" },
            ]),
        ).toBe("436.50");
    });

    it("returns a two-decimal zero for an empty list", () => {
        expect(computeInvoiceTotal([])).toBe("0.00");
    });
});

describe("invoice shortage computation", () => {
    it("computes remaining demand after reservations and consumption", () => {
        expect(
            computeItemRemainingDemand({
                quantity: 10,
                reservedQty: 4,
                consumedQty: 2,
            }),
        ).toBe(4);
    });

    it("never returns a negative remaining demand", () => {
        expect(
            computeItemRemainingDemand({
                quantity: 2,
                reservedQty: 2,
                consumedQty: 1,
            }),
        ).toBe(0);
    });

    it("does not flag a pending invoice as short", () => {
        expect(computeInvoiceHasShortage(baseInvoice())).toBe(false);
    });

    it("flags an approved invoice with outstanding demand", () => {
        expect(
            computeInvoiceHasShortage(
                baseInvoice({
                    status: "APPROVED",
                    items: [{ quantity: 5, reservedQty: 3, consumedQty: 0 }],
                }),
            ),
        ).toBe(true);
    });

    it("does not flag an approved invoice that is fully reserved", () => {
        expect(
            computeInvoiceHasShortage(
                baseInvoice({
                    status: "APPROVED",
                    items: [{ quantity: 5, reservedQty: 5, consumedQty: 0 }],
                }),
            ),
        ).toBe(false);
    });

    it("does not flag a void invoice", () => {
        expect(
            computeInvoiceHasShortage(
                baseInvoice({
                    status: "VOID",
                    items: [{ quantity: 5, reservedQty: 0, consumedQty: 0 }],
                }),
            ),
        ).toBe(false);
    });
});

describe("invoice serialization", () => {
    it("serializes items, aggregates, totals, and shortage state", () => {
        const serialized = serializeInvoice(
            baseInvoice({
                status: "APPROVED",
                items: [
                    {
                        id: 9,
                        productId: 10,
                        nameSnapshot: "Solar Panel",
                        quantity: 5,
                        unitPrice: "180.00",
                        reservedQty: 3,
                        consumedQty: 1,
                        returnedQty: 0,
                        damagedQty: 0,
                    },
                ],
            }),
        );

        expect(serialized).toMatchObject({
            id: 5,
            number: "INV-2026-0001",
            status: "APPROVED",
            quotationId: 3,
            quotationNumber: "QT-2026-0001",
            itemCount: 1,
            total: "900.00",
            reservedQty: 3,
            consumedQty: 1,
            returnedQty: 0,
            damagedQty: 0,
            hasShortage: true,
        });
        expect(serialized.items[0]).toMatchObject({
            productId: 10,
            nameSnapshot: "Solar Panel",
            quantity: 5,
            unitPrice: "180.00",
            lineTotal: "900.00",
            reservedQty: 3,
            consumedQty: 1,
            remainingDemand: 1,
            hasShortage: true,
        });
    });

    it("includes voidability only for detail responses", () => {
        const withoutVoidability = serializeInvoice(baseInvoice());

        expect(withoutVoidability).not.toHaveProperty("canVoid");
        expect(withoutVoidability).not.toHaveProperty("voidBlockers");

        const detail = serializeInvoice(
            baseInvoice({
                installations: [
                    {
                        id: 7,
                        number: "INS-0007",
                        status: "COMPLETED",
                        items: [
                            {
                                id: 11,
                                releasedQty: 4,
                                consumedQty: 1,
                                returnedQty: 1,
                                damagedQty: 0,
                            },
                        ],
                    },
                ],
            }),
            { includeVoidability: true },
        );

        expect(detail.canVoid).toBe(false);
        expect(detail.voidBlockers).toEqual([
            expect.objectContaining({
                type: "OUTSTANDING_RELEASED",
                installationId: 7,
                outstandingReleased: 2,
            }),
        ]);
    });

    it("reports every void blocker, not only the first", () => {
        const blockers = computeVoidBlockers([
            { id: 4, number: "INS-0004", status: "SCHEDULED", items: [] },
            {
                id: 7,
                number: "INS-0007",
                status: "COMPLETED",
                items: [
                    {
                        id: 11,
                        releasedQty: 2,
                        consumedQty: 0,
                        returnedQty: 0,
                        damagedQty: 0,
                    },
                ],
            },
        ]);

        expect(blockers).toHaveLength(2);
        expect(blockers.map((blocker) => blocker.type)).toEqual([
            "ACTIVE_INSTALLATION",
            "OUTSTANDING_RELEASED",
        ]);
    });

    it("allows void for a pending or approved invoice with no blockers", () => {
        for (const status of ["PENDING", "APPROVED"]) {
            const detail = serializeInvoice(baseInvoice({ status }), {
                includeVoidability: true,
            });

            expect(detail.canVoid).toBe(true);
            expect(detail.voidBlockers).toEqual([]);
        }

        const voided = serializeInvoice(baseInvoice({ status: "VOID" }), {
            includeVoidability: true,
        });

        expect(voided.canVoid).toBe(false);
    });
});

describe("yearly invoice numbering", () => {
    it("formats numbers as INV-YYYY-0001 with at least four digits", () => {
        expect(formatInvoiceNumber(2026, 1)).toBe("INV-2026-0001");
        expect(formatInvoiceNumber(2026, 42)).toBe("INV-2026-0042");
        expect(formatInvoiceNumber(2026, 12345)).toBe("INV-2026-12345");
    });

    it("uses the UTC calendar year", () => {
        expect(getInvoiceYear(new Date("2026-12-31T23:59:59Z"))).toBe(2026);
        expect(getInvoiceYear(new Date("2027-01-01T00:00:00Z"))).toBe(2027);
    });

    it("continues the highest sequence for the current year", async () => {
        const tx = fakeTransaction({
            "INV-2026-": ["INV-2026-0001", "INV-2026-0007", "INV-2026-0010"],
        });

        await expect(
            nextInvoiceNumber(tx, new Date("2026-06-01T00:00:00Z")),
        ).resolves.toBe("INV-2026-0011");
        expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it("resets the sequence at the year boundary", async () => {
        const tx = fakeTransaction({
            "INV-2026-": ["INV-2026-0007"],
            "INV-2027-": [],
        });

        await expect(
            nextInvoiceNumber(tx, new Date("2026-12-31T23:59:59Z")),
        ).resolves.toBe("INV-2026-0008");
        await expect(
            nextInvoiceNumber(tx, new Date("2027-01-01T00:00:00Z")),
        ).resolves.toBe("INV-2027-0001");
    });

    it("requires a transaction client with an invoice model", async () => {
        await expect(nextInvoiceNumber({})).rejects.toThrow(
            "nextInvoiceNumber requires a Prisma transaction client",
        );
    });
});

describe("invoice id validation", () => {
    it("accepts positive integer ids and numeric strings", () => {
        expect(normalizeInvoiceId(3)).toBe(3);
        expect(normalizeInvoiceId("12")).toBe(12);
    });

    it("rejects malformed and non-positive ids", () => {
        expect(captureError(() => normalizeInvoiceId("abc")).code).toBe(
            "VALIDATION_ERROR",
        );
        expect(captureError(() => normalizeInvoiceId(0)).code).toBe(
            "VALIDATION_ERROR",
        );
        expect(captureError(() => normalizeInvoiceId(1.5)).code).toBe(
            "VALIDATION_ERROR",
        );
        expect(captureError(() => normalizeInvoiceId(undefined)).code).toBe(
            "VALIDATION_ERROR",
        );
    });
});

describe("shortage filter validation", () => {
    it("normalizes true, false, and empty values", () => {
        expect(normalizeShortageFilter("true")).toBe(true);
        expect(normalizeShortageFilter(true)).toBe(true);
        expect(normalizeShortageFilter("false")).toBe(false);
        expect(normalizeShortageFilter(false)).toBe(false);
        expect(normalizeShortageFilter(undefined)).toBeNull();
        expect(normalizeShortageFilter("")).toBeNull();
    });

    it("rejects unsupported values", () => {
        expect(captureError(() => normalizeShortageFilter("yes")).code).toBe(
            "VALIDATION_ERROR",
        );
        expect(captureError(() => normalizeShortageFilter(1)).code).toBe(
            "VALIDATION_ERROR",
        );
    });
});

describe("void payload validation", () => {
    it("requires a non-empty reason and trims it", () => {
        expect(validateVoidInput({ reason: "  Duplicate invoice  " })).toEqual({
            reason: "Duplicate invoice",
        });
    });

    it("rejects missing, blank, non-string, and over-long reasons", () => {
        for (const payload of [
            undefined,
            {},
            { reason: "" },
            { reason: "   " },
            { reason: 42 },
            { reason: "x".repeat(501) },
        ]) {
            expect(captureError(() => validateVoidInput(payload)).code).toBe(
                "VALIDATION_ERROR",
            );
        }
    });
});

describe("void release planning", () => {
    it("computes outstanding released stock", () => {
        expect(
            computeOutstandingReleased({
                releasedQty: 5,
                consumedQty: 2,
                returnedQty: 1,
                damagedQty: 0,
            }),
        ).toBe(2);
        expect(
            computeOutstandingReleased({
                releasedQty: 3,
                consumedQty: 1,
                returnedQty: 1,
                damagedQty: 1,
            }),
        ).toBe(0);
    });

    it("blocks void while an installation is active", () => {
        for (const status of ["PENDING", "SCHEDULED", "IN_PROGRESS"]) {
            const blocker = findVoidBlocker([
                { id: 4, number: "INS-0004", status, items: [] },
            ]);

            expect(blocker).toMatchObject({
                type: "ACTIVE_INSTALLATION",
                installationId: 4,
                status,
            });
        }
    });

    it("blocks void while released stock is unreconciled", () => {
        const blocker = findVoidBlocker([
            {
                id: 7,
                number: "INS-0007",
                status: "COMPLETED",
                items: [
                    {
                        id: 11,
                        releasedQty: 4,
                        consumedQty: 1,
                        returnedQty: 1,
                        damagedQty: 0,
                    },
                ],
            },
        ]);

        expect(blocker).toMatchObject({
            type: "OUTSTANDING_RELEASED",
            installationId: 7,
            installationItemId: 11,
            outstandingReleased: 2,
        });
    });

    it("allows void when installations are finished and reconciled", () => {
        expect(
            findVoidBlocker([
                {
                    id: 8,
                    number: "INS-0008",
                    status: "COMPLETED",
                    items: [
                        {
                            id: 12,
                            releasedQty: 3,
                            consumedQty: 2,
                            returnedQty: 1,
                            damagedQty: 0,
                        },
                    ],
                },
                { id: 9, number: "INS-0009", status: "CANCELLED", items: [] },
            ]),
        ).toBeNull();
    });

    it("releases only remaining reservations and keeps item history", () => {
        const items = [
            {
                id: 1,
                reservedQty: 3,
                consumedQty: 1,
                returnedQty: 1,
                damagedQty: 1,
            },
            {
                id: 2,
                reservedQty: 0,
                consumedQty: 2,
                returnedQty: 0,
                damagedQty: 0,
            },
        ];

        const plan = buildReservationReleasePlan(items);

        expect(plan).toHaveLength(1);
        expect(plan[0]).toMatchObject({
            item: { id: 1 },
            quantity: 3,
        });
        expect(items[0]).toMatchObject({
            reservedQty: 3,
            consumedQty: 1,
            returnedQty: 1,
            damagedQty: 1,
        });
    });
});
