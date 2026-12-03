import { describe, expect, it } from "vitest";

import {
    DEFAULT_WARRANTY_ALERT_DAYS,
    getConfig,
} from "../src/config/env.js";
import {
    WARRANTY_STATUSES,
    computeWarrantyExpiry,
    computeWarrantyStatus,
    normalizeWarrantyId,
    normalizeWarrantyIdFilter,
    normalizeWarrantyStatusFilter,
    serializeWarranty,
    validateUpdateWarrantyInput,
} from "../src/modules/warranties/warranties.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-06-01T00:00:00.000Z");

function atDaysFromNow(days, base = NOW) {
    return new Date(base.getTime() + days * DAY_MS);
}

function captureError(callback) {
    try {
        callback();
    } catch (error) {
        return error;
    }

    throw new Error("Expected callback to throw");
}

describe("warranty status boundaries", () => {
    it("marks an expiry strictly before now as expired", () => {
        expect(
            computeWarrantyStatus(new Date(NOW.getTime() - 1), { now: NOW }),
        ).toBe("EXPIRED");
    });

    it("marks an expiry exactly at now as expiring soon", () => {
        expect(computeWarrantyStatus(NOW, { now: NOW })).toBe("EXPIRING_SOON");
    });

    it("marks an expiry inside the default alert window as expiring soon", () => {
        expect(
            computeWarrantyStatus(atDaysFromNow(29), { now: NOW }),
        ).toBe("EXPIRING_SOON");
        expect(
            computeWarrantyStatus(atDaysFromNow(30), { now: NOW }),
        ).toBe("EXPIRING_SOON");
    });

    it("marks an expiry beyond the alert window as active", () => {
        expect(
            computeWarrantyStatus(
                new Date(atDaysFromNow(30).getTime() + 1),
                { now: NOW },
            ),
        ).toBe("ACTIVE");
    });

    it("honours a custom alert window", () => {
        expect(
            computeWarrantyStatus(atDaysFromNow(7), {
                now: NOW,
                alertDays: 7,
            }),
        ).toBe("EXPIRING_SOON");
        expect(
            computeWarrantyStatus(new Date(atDaysFromNow(7).getTime() + 1), {
                now: NOW,
                alertDays: 7,
            }),
        ).toBe("ACTIVE");
    });

    it("treats a zero-day window as expiring only at the exact instant", () => {
        expect(
            computeWarrantyStatus(NOW, { now: NOW, alertDays: 0 }),
        ).toBe("EXPIRING_SOON");
        expect(
            computeWarrantyStatus(new Date(NOW.getTime() + 1), {
                now: NOW,
                alertDays: 0,
            }),
        ).toBe("ACTIVE");
        expect(
            computeWarrantyStatus(new Date(NOW.getTime() - 1), {
                now: NOW,
                alertDays: 0,
            }),
        ).toBe("EXPIRED");
    });

    it("accepts ISO strings and validates its inputs", () => {
        expect(
            computeWarrantyStatus("2026-06-10T00:00:00.000Z", { now: NOW }),
        ).toBe("EXPIRING_SOON");

        const invalidExpiry = captureError(() =>
            computeWarrantyStatus("not-a-date", { now: NOW }),
        );
        expect(invalidExpiry.status).toBe(400);
        expect(invalidExpiry.code).toBe("VALIDATION_ERROR");

        const invalidNow = captureError(() =>
            computeWarrantyStatus(NOW, { now: "not-a-date" }),
        );
        expect(invalidNow.status).toBe(400);

        for (const alertDays of [-1, 1.5, "abc"]) {
            const error = captureError(() =>
                computeWarrantyStatus(NOW, { now: NOW, alertDays }),
            );
            expect(error.status).toBe(400);
            expect(error.code).toBe("VALIDATION_ERROR");
        }
    });

    it("exposes the documented statuses", () => {
        expect(WARRANTY_STATUSES).toEqual([
            "ACTIVE",
            "EXPIRING_SOON",
            "EXPIRED",
        ]);
    });
});

describe("warranty expiry math", () => {
    it("clamps to the last day of a shorter month", () => {
        expect(
            computeWarrantyExpiry("2027-01-31T00:00:00.000Z", 1).toISOString(),
        ).toBe("2027-02-28T00:00:00.000Z");
        expect(
            computeWarrantyExpiry("2027-03-31T00:00:00.000Z", 1).toISOString(),
        ).toBe("2027-04-30T00:00:00.000Z");
    });

    it("keeps the leap day when the target month has one", () => {
        expect(
            computeWarrantyExpiry("2028-01-31T00:00:00.000Z", 1).toISOString(),
        ).toBe("2028-02-29T00:00:00.000Z");
    });

    it("adds calendar months across years", () => {
        expect(
            computeWarrantyExpiry("2027-01-15T00:00:00.000Z", 12).toISOString(),
        ).toBe("2028-01-15T00:00:00.000Z");
    });

    it("returns the same date for a zero-month duration", () => {
        expect(
            computeWarrantyExpiry("2027-05-20T10:30:00.000Z", 0).toISOString(),
        ).toBe("2027-05-20T10:30:00.000Z");
    });
});

describe("warranty update validation", () => {
    it("normalizes a full override payload", () => {
        expect(
            validateUpdateWarrantyInput({
                startDate: "2027-01-31T00:00:00.000Z",
                durationMonths: "24",
                serialNumber: "  SN-123  ",
                notes: "  Installed on the east roof  ",
            }),
        ).toEqual({
            startDate: new Date("2027-01-31T00:00:00.000Z"),
            durationMonths: 24,
            serialNumber: "SN-123",
            notes: "Installed on the east roof",
        });
    });

    it("accepts a Date instance for the start date", () => {
        const start = new Date("2027-02-01T00:00:00.000Z");
        expect(validateUpdateWarrantyInput({ startDate: start })).toEqual({
            startDate: start,
        });
    });

    it("allows clearing optional fields", () => {
        expect(
            validateUpdateWarrantyInput({ serialNumber: "", notes: null }),
        ).toEqual({ serialNumber: null, notes: null });
    });

    it("rejects an empty or malformed payload", () => {
        for (const payload of [{}, null, [], "text"]) {
            const error = captureError(() =>
                validateUpdateWarrantyInput(payload),
            );
            expect(error.status).toBe(400);
            expect(error.code).toBe("VALIDATION_ERROR");
        }
    });

    it("rejects an invalid start date", () => {
        for (const startDate of ["", "not-a-date", 123, null]) {
            const error = captureError(() =>
                validateUpdateWarrantyInput({ startDate }),
            );
            expect(error.status).toBe(400);
            expect(error.details[0].field).toBe("startDate");
        }
    });

    it("rejects an invalid duration", () => {
        for (const durationMonths of [-1, 1.5, "abc", 1_201, null]) {
            const error = captureError(() =>
                validateUpdateWarrantyInput({ durationMonths }),
            );
            expect(error.status).toBe(400);
            expect(error.details[0].field).toBe("durationMonths");
        }
    });

    it("rejects over-length text fields", () => {
        const serial = captureError(() =>
            validateUpdateWarrantyInput({ serialNumber: "x".repeat(201) }),
        );
        expect(serial.status).toBe(400);
        expect(serial.details[0].field).toBe("serialNumber");

        const notes = captureError(() =>
            validateUpdateWarrantyInput({ notes: "x".repeat(2_001) }),
        );
        expect(notes.status).toBe(400);
        expect(notes.details[0].field).toBe("notes");
    });
});

describe("warranty filters and ids", () => {
    it("normalizes warranty ids", () => {
        expect(normalizeWarrantyId("12")).toBe(12);
        expect(normalizeWarrantyId(7)).toBe(7);

        for (const id of [0, -1, 1.5, "abc", null, undefined]) {
            const error = captureError(() => normalizeWarrantyId(id));
            expect(error.status).toBe(400);
        }
    });

    it("normalizes the computed status filter", () => {
        expect(normalizeWarrantyStatusFilter(undefined)).toBeNull();
        expect(normalizeWarrantyStatusFilter("")).toBeNull();
        expect(normalizeWarrantyStatusFilter("expired")).toBe("EXPIRED");
        expect(normalizeWarrantyStatusFilter("Expiring_Soon")).toBe(
            "EXPIRING_SOON",
        );

        const error = captureError(() =>
            normalizeWarrantyStatusFilter("PENDING"),
        );
        expect(error.status).toBe(400);
        expect(error.details[0].field).toBe("status");
    });

    it("normalizes product and customer id filters", () => {
        expect(normalizeWarrantyIdFilter(undefined, "productId")).toBeNull();
        expect(normalizeWarrantyIdFilter("", "productId")).toBeNull();
        expect(normalizeWarrantyIdFilter("5", "productId")).toBe(5);

        const error = captureError(() =>
            normalizeWarrantyIdFilter("abc", "customerId"),
        );
        expect(error.status).toBe(400);
        expect(error.details[0].field).toBe("customerId");
    });
});

describe("warranty serialization", () => {
    const baseWarranty = {
        id: 1,
        installationId: 2,
        installationItemId: 3,
        productId: 4,
        quantity: 2,
        serialNumber: "SN-1",
        startDate: new Date("2027-01-15T00:00:00.000Z"),
        durationMonths: 12,
        expiresAt: new Date("2028-01-15T00:00:00.000Z"),
        notes: null,
        createdAt: new Date("2027-01-15T00:00:00.000Z"),
        updatedAt: new Date("2027-01-15T00:00:00.000Z"),
        product: { id: 4, name: "Solar Panel", sku: "PANEL-1" },
    };

    it("adds the computed status and product context", () => {
        const serialized = serializeWarranty(baseWarranty, {
            now: NOW,
            alertDays: 30,
        });

        expect(serialized).toMatchObject({
            id: 1,
            productId: 4,
            quantity: 2,
            serialNumber: "SN-1",
            durationMonths: 12,
            status: "ACTIVE",
            product: { id: 4, name: "Solar Panel", sku: "PANEL-1" },
        });
        expect(serialized).not.toHaveProperty("installation");
        expect(serialized).not.toHaveProperty("customerId");
    });

    it("includes installation and customer context when loaded", () => {
        const serialized = serializeWarranty(
            {
                ...baseWarranty,
                installation: {
                    id: 2,
                    number: "INS-0001",
                    status: "COMPLETED",
                    customerId: 9,
                    completedAt: new Date("2027-01-15T00:00:00.000Z"),
                    customer: {
                        id: 9,
                        name: "Ada Solar",
                        email: "ada@example.com",
                        phone: null,
                    },
                },
            },
            { now: NOW, alertDays: 30 },
        );

        expect(serialized.customerId).toBe(9);
        expect(serialized.installation).toEqual({
            id: 2,
            number: "INS-0001",
            status: "COMPLETED",
            customerId: 9,
            completedAt: new Date("2027-01-15T00:00:00.000Z"),
            customer: {
                id: 9,
                name: "Ada Solar",
                email: "ada@example.com",
                phone: null,
            },
        });
    });

    it("computes expired and expiring statuses", () => {
        expect(
            serializeWarranty(
                { ...baseWarranty, expiresAt: atDaysFromNow(-1) },
                { now: NOW, alertDays: 30 },
            ).status,
        ).toBe("EXPIRED");
        expect(
            serializeWarranty(
                { ...baseWarranty, expiresAt: atDaysFromNow(10) },
                { now: NOW, alertDays: 30 },
            ).status,
        ).toBe("EXPIRING_SOON");
    });
});

describe("warranty alert configuration", () => {
    it("defaults WARRANTY_ALERT_DAYS to 30", () => {
        expect(DEFAULT_WARRANTY_ALERT_DAYS).toBe(30);
        expect(getConfig({}).warrantyAlertDays).toBe(30);
        expect(getConfig({ WARRANTY_ALERT_DAYS: "" }).warrantyAlertDays).toBe(
            30,
        );
    });

    it("parses a configured alert window", () => {
        expect(
            getConfig({ WARRANTY_ALERT_DAYS: "45" }).warrantyAlertDays,
        ).toBe(45);
        expect(
            getConfig({ WARRANTY_ALERT_DAYS: "0" }).warrantyAlertDays,
        ).toBe(0);
    });

    it("falls back for invalid values", () => {
        for (const value of ["abc", "-5", "1.5"]) {
            expect(
                getConfig({ WARRANTY_ALERT_DAYS: value }).warrantyAlertDays,
            ).toBe(30);
        }
    });
});
