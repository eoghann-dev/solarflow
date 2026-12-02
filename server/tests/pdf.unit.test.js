import { PDFParse } from "pdf-parse";
import { describe, expect, it } from "vitest";

import {
    formatPdfDate,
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
