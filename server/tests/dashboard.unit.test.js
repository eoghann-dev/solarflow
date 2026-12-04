import { describe, expect, it } from "vitest";

import { HttpError } from "../src/errors.js";
import {
    DEFAULT_DASHBOARD_ACTIVITY_LIMIT,
    MAX_DASHBOARD_ACTIVITY_LIMIT,
    PENDING_QUOTATION_STATUSES,
    computeDashboardAvailability,
    computeInventoryValue,
    countInvoiceShortages,
    countLowStockProducts,
    filterDashboardActivity,
    getWarrantyAlertHorizon,
    isDashboardLowStockProduct,
    normalizeDashboardActivityLimit,
} from "../src/modules/dashboard/dashboard.service.js";

describe("dashboard activity limit", () => {
    it("defaults to ten rows", () => {
        expect(normalizeDashboardActivityLimit(undefined)).toBe(
            DEFAULT_DASHBOARD_ACTIVITY_LIMIT,
        );
        expect(normalizeDashboardActivityLimit("")).toBe(
            DEFAULT_DASHBOARD_ACTIVITY_LIMIT,
        );
        expect(normalizeDashboardActivityLimit(null)).toBe(
            DEFAULT_DASHBOARD_ACTIVITY_LIMIT,
        );
    });

    it("accepts a numeric string within the maximum", () => {
        expect(normalizeDashboardActivityLimit("5")).toBe(5);
        expect(normalizeDashboardActivityLimit(MAX_DASHBOARD_ACTIVITY_LIMIT)).toBe(
            MAX_DASHBOARD_ACTIVITY_LIMIT,
        );
    });

    it.each([0, -1, 1.5, "abc", "0", "101", 101])(
        "rejects invalid limit %s",
        (value) => {
            expect(() => normalizeDashboardActivityLimit(value)).toThrow(
                HttpError,
            );
        },
    );
});

describe("dashboard inventory helpers", () => {
    it("derives availability from on-hand minus reserved", () => {
        expect(
            computeDashboardAvailability({ onHand: 10, reserved: 3 }),
        ).toBe(7);
        expect(computeDashboardAvailability({})).toBe(0);
    });

    it("treats a non-zero threshold at or below availability as low stock", () => {
        expect(
            isDashboardLowStockProduct({
                onHand: 10,
                reserved: 3,
                lowStockThreshold: 7,
            }),
        ).toBe(true);
        expect(
            isDashboardLowStockProduct({
                onHand: 10,
                reserved: 3,
                lowStockThreshold: 6,
            }),
        ).toBe(false);
        expect(
            isDashboardLowStockProduct({
                onHand: 1,
                reserved: 0,
                lowStockThreshold: 5,
            }),
        ).toBe(true);
    });

    it("disables low-stock alerts when the threshold is zero", () => {
        expect(
            isDashboardLowStockProduct({
                onHand: 0,
                reserved: 0,
                lowStockThreshold: 0,
            }),
        ).toBe(false);
    });

    it("counts only products with an enabled low-stock threshold", () => {
        const products = [
            { onHand: 2, reserved: 0, lowStockThreshold: 5 },
            { onHand: 10, reserved: 8, lowStockThreshold: 2 },
            { onHand: 0, reserved: 0, lowStockThreshold: 0 },
            { onHand: 20, reserved: 1, lowStockThreshold: 5 },
        ];

        expect(countLowStockProducts(products)).toBe(2);
        expect(countLowStockProducts([])).toBe(0);
    });

    it("values inventory at unit cost times on-hand", () => {
        expect(
            computeInventoryValue([
                { unitCost: "100.00", onHand: 10 },
                { unitCost: "50.50", onHand: 3 },
                { unitCost: "25.25", onHand: 4 },
            ]),
        ).toBe("1252.50");
        expect(computeInventoryValue([])).toBe("0.00");
    });
});

describe("dashboard invoice shortages", () => {
    it("counts approved invoices with remaining demand only", () => {
        const invoices = [
            {
                status: "APPROVED",
                items: [
                    { quantity: 5, consumedQty: 1, reservedQty: 2 },
                ],
            },
            {
                status: "APPROVED",
                items: [
                    { quantity: 2, consumedQty: 0, reservedQty: 2 },
                ],
            },
            {
                status: "PENDING",
                items: [
                    { quantity: 4, consumedQty: 0, reservedQty: 0 },
                ],
            },
            {
                status: "VOID",
                items: [
                    { quantity: 3, consumedQty: 0, reservedQty: 1 },
                ],
            },
        ];

        expect(countInvoiceShortages(invoices)).toBe(1);
        expect(countInvoiceShortages([])).toBe(0);
    });
});

describe("dashboard pending quotations", () => {
    it("treats drafts and approved quotations as pending", () => {
        expect([...PENDING_QUOTATION_STATUSES]).toEqual([
            "DRAFT",
            "APPROVED",
        ]);
    });
});

describe("dashboard warranty alert horizon", () => {
    it("adds the configured alert window to the current instant", () => {
        const now = new Date("2026-01-01T00:00:00.000Z");

        expect(
            getWarrantyAlertHorizon({ now, alertDays: 30 }).toISOString(),
        ).toBe("2026-01-31T00:00:00.000Z");
        expect(
            getWarrantyAlertHorizon({ now, alertDays: 0 }).toISOString(),
        ).toBe("2026-01-01T00:00:00.000Z");
    });
});

describe("dashboard activity filtering", () => {
    it("excludes reserved payment events and keeps the rest", () => {
        const rows = [
            { id: 3, type: "INVOICE_ISSUED" },
            { id: 2, type: "PAYMENT_RECORDED" },
            { id: 1, type: "QUOTATION_CREATED" },
        ];

        expect(filterDashboardActivity(rows).map((row) => row.id)).toEqual([
            3, 1,
        ]);
        expect(filterDashboardActivity([])).toEqual([]);
    });
});
