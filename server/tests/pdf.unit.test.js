import { PDFParse } from "pdf-parse";
import { describe, expect, it } from "vitest";

import {
    formatPdfDate,
    renderInvoice,
    renderQuotation,
} from "../src/modules/pdf/pdfService.js";

const quotation = {
    number: "QT-2026-0042",
    status: "APPROVED",
    customer: {
        name: "Ada Solar",
        email: "ada@example.com",
        phone: "+63 917 555 0100",
    },
    createdAt: "2026-12-02T00:00:00.000Z",
    validUntil: "2027-01-31T00:00:00.000Z",
    notes: "Supply and install.",
    items: [
        {
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "180.00",
            lineTotal: "360.00",
        },
    ],
    total: "360.00",
};

async function extractText(buffer) {
    const parser = new PDFParse({ data: buffer });

    try {
        const result = await parser.getText();
        return result.text;
    } finally {
        await parser.destroy();
    }
}

describe("quotation PDF rendering", () => {
    it("renders document metadata, customer, snapshots, and totals", async () => {
        const buffer = await renderQuotation(quotation);
        const text = await extractText(buffer);

        expect(Buffer.isBuffer(buffer)).toBe(true);
        expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
        expect(text).toContain("QUOTATION");
        expect(text).toContain("QT-2026-0042");
        expect(text).toContain("Ada Solar");
        expect(text).toContain("Solar Panel");
        expect(text).toContain("180.00");
        expect(text).toContain("360.00");
        expect(text).toContain("APPROVED");
    });

    it("maps generation failures to PDF_ERROR", async () => {
        await expect(
            renderQuotation(quotation, {
                documentFactory: () => {
                    throw new Error("simulated generator failure");
                },
            }),
        ).rejects.toMatchObject({
            status: 500,
            code: "PDF_ERROR",
            message: "Unable to generate quotation PDF",
        });
    });

    it("formats dates in UTC and falls back for missing values", () => {
        expect(formatPdfDate("2026-12-02T23:30:00.000Z")).toBe("2026-12-02");
        expect(formatPdfDate(null)).toBe("Not set");
        expect(formatPdfDate("not-a-date")).toBe("Not set");
    });
});

const invoice = {
    number: "INV-2026-0042",
    status: "APPROVED",
    customer: {
        name: "Ada Solar",
        email: "ada@example.com",
        phone: "+63 917 555 0100",
    },
    createdAt: "2026-12-03T00:00:00.000Z",
    approvedAt: "2026-12-03T09:30:00.000Z",
    voidedAt: null,
    voidReason: null,
    items: [
        {
            nameSnapshot: "Solar Panel",
            quantity: 2,
            unitPrice: "180.00",
            lineTotal: "360.00",
        },
        {
            nameSnapshot: "Inverter",
            quantity: 3,
            unitPrice: "20.00",
            lineTotal: "60.00",
        },
    ],
    total: "420.00",
};

describe("invoice PDF rendering", () => {
    it("renders document metadata, customer, snapshots, totals, and status", async () => {
        const buffer = await renderInvoice(invoice);
        const text = await extractText(buffer);

        expect(Buffer.isBuffer(buffer)).toBe(true);
        expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
        expect(text).toContain("INVOICE");
        expect(text).toContain("INV-2026-0042");
        expect(text).toContain("Ada Solar");
        expect(text).toContain("Solar Panel");
        expect(text).toContain("Inverter");
        expect(text).toContain("180.00");
        expect(text).toContain("360.00");
        expect(text).toContain("20.00");
        expect(text).toContain("60.00");
        expect(text).toContain("420.00");
        expect(text).toContain("APPROVED");
    });

    it("includes void metadata when the invoice is void", async () => {
        const buffer = await renderInvoice({
            ...invoice,
            status: "VOID",
            voidedAt: "2026-12-04T00:00:00.000Z",
            voidReason: "Customer cancelled",
        });
        const text = await extractText(buffer);

        expect(text).toContain("VOID");
        expect(text).toContain("2026-12-04");
    });

    it("maps generation failures to PDF_ERROR", async () => {
        await expect(
            renderInvoice(invoice, {
                documentFactory: () => {
                    throw new Error("simulated generator failure");
                },
            }),
        ).rejects.toMatchObject({
            status: 500,
            code: "PDF_ERROR",
            message: "Unable to generate invoice PDF",
        });
    });
});
