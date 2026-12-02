import PDFDocument from "pdfkit";

import { HttpError } from "../../errors.js";

const PAGE_MARGIN = 50;
const PAGE_WIDTH = 595.28;
const PAGE_RIGHT = PAGE_WIDTH - PAGE_MARGIN;
const CONTENT_WIDTH = PAGE_WIDTH - PAGE_MARGIN * 2;
const FOOTER_RESERVE = 50;

const COLORS = Object.freeze({
    accent: "#15803d",
    ink: "#1f2937",
    muted: "#6b7280",
    line: "#d1d5db",
    surface: "#f0fdf4",
});

const COLUMNS = Object.freeze({
    description: { x: PAGE_MARGIN, width: 230, align: "left" },
    quantity: { x: 300, width: 45, align: "right" },
    unitPrice: { x: 355, width: 85, align: "right" },
    amount: { x: 450, width: PAGE_RIGHT - 450, align: "right" },
});

function formatMoney(value) {
    const numeric = Number(value ?? 0);

    if (!Number.isFinite(numeric)) {
        return "0.00";
    }

    return numeric.toFixed(2);
}

export function formatPdfDate(value) {
    if (!value) return "Not set";

    const date = value instanceof Date ? value : new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Not set";
    }

    return date.toISOString().slice(0, 10);
}

function normalizeDocumentData(quotation) {
    if (!quotation || typeof quotation !== "object" || Array.isArray(quotation)) {
        throw new TypeError("Quotation document data must be an object");
    }

    const items = Array.isArray(quotation.items) ? quotation.items : [];
    const customer = quotation.customer ?? {};

    return {
        number: String(quotation.number ?? "").trim() || "Unnumbered",
        status: String(quotation.status ?? "").trim() || "UNKNOWN",
        createdAt: quotation.createdAt ?? null,
        validUntil: quotation.validUntil ?? null,
        notes: quotation.notes ?? null,
        total: quotation.total ?? "0.00",
        customer: {
            name: String(customer.name ?? "").trim() || "Customer",
            email: customer.email ?? null,
            phone: customer.phone ?? null,
        },
        items: items.map((item) => ({
            name: String(item.nameSnapshot ?? item.name ?? "Item").trim(),
            quantity: Number(item.quantity ?? 0),
            unitPrice: item.unitPrice ?? "0.00",
            lineTotal:
                item.lineTotal ??
                formatMoney(Number(item.unitPrice ?? 0) * Number(item.quantity ?? 0)),
        })),
    };
}

function normalizeInvoiceData(invoice) {
    if (!invoice || typeof invoice !== "object" || Array.isArray(invoice)) {
        throw new TypeError("Invoice document data must be an object");
    }

    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const customer = invoice.customer ?? {};

    return {
        number: String(invoice.number ?? "").trim() || "Unnumbered",
        status: String(invoice.status ?? "").trim() || "UNKNOWN",
        createdAt: invoice.createdAt ?? null,
        approvedAt: invoice.approvedAt ?? null,
        voidedAt: invoice.voidedAt ?? null,
        voidReason: invoice.voidReason ?? null,
        total: invoice.total ?? "0.00",
        customer: {
            name: String(customer.name ?? "").trim() || "Customer",
            email: customer.email ?? null,
            phone: customer.phone ?? null,
        },
        items: items.map((item) => ({
            name: String(item.nameSnapshot ?? item.name ?? "Item").trim(),
            quantity: Number(item.quantity ?? 0),
            unitPrice: item.unitPrice ?? "0.00",
            lineTotal:
                item.lineTotal ??
                formatMoney(Number(item.unitPrice ?? 0) * Number(item.quantity ?? 0)),
        })),
    };
}

function drawFooter(doc, number, { label = "Quotation" } = {}) {
    const range = doc.bufferedPageRange();

    for (let index = range.start; index < range.start + range.count; index += 1) {
        doc.switchToPage(index);

        // Stay inside the page's printable area; PDFKit automatically adds a
        // page when text is positioned below the bottom margin.
        const footerY = doc.page.height - PAGE_MARGIN - 18;

        doc.font("Helvetica")
            .fontSize(8)
            .fillColor(COLORS.muted)
            .text(`${label} ${number}`, PAGE_MARGIN, footerY, {
                width: 250,
                lineBreak: false,
            });

        doc.text(
            `Page ${index - range.start + 1} of ${range.count}`,
            PAGE_RIGHT - 150,
            footerY,
            {
                width: 150,
                align: "right",
                lineBreak: false,
            },
        );
    }
}

function drawPageHeader(doc, data, { title = "QUOTATION" } = {}) {
    doc.font("Helvetica-Bold")
        .fontSize(20)
        .fillColor(COLORS.accent)
        .text("SOLARFLOW", PAGE_MARGIN, PAGE_MARGIN);

    doc.font("Helvetica")
        .fontSize(9)
        .fillColor(COLORS.muted)
        .text("Solar installation management", PAGE_MARGIN, PAGE_MARGIN + 26);

    doc.font("Helvetica-Bold")
        .fontSize(18)
        .fillColor(COLORS.ink)
        .text(title, 350, PAGE_MARGIN, {
            width: PAGE_RIGHT - 350,
            align: "right",
        });

    doc.font("Helvetica")
        .fontSize(10)
        .fillColor(COLORS.muted)
        .text(data.number, 350, PAGE_MARGIN + 26, {
            width: PAGE_RIGHT - 350,
            align: "right",
        });

    doc.moveTo(PAGE_MARGIN, 105)
        .lineTo(PAGE_RIGHT, 105)
        .lineWidth(2)
        .strokeColor(COLORS.accent)
        .stroke();

    doc.y = 125;
}

function drawCustomerAndDetails(
    doc,
    data,
    {
        customerLabel = "PREPARED FOR",
        detailsLabel = "QUOTATION DETAILS",
        details,
    } = {},
) {
    doc.font("Helvetica-Bold")
        .fontSize(9)
        .fillColor(COLORS.muted)
        .text(customerLabel, PAGE_MARGIN, 125);

    doc.font("Helvetica-Bold")
        .fontSize(12)
        .fillColor(COLORS.ink)
        .text(data.customer.name, PAGE_MARGIN, 141, { width: 250 });

    const contactLines = [data.customer.email, data.customer.phone].filter(Boolean);

    if (contactLines.length > 0) {
        doc.font("Helvetica")
            .fontSize(9)
            .fillColor(COLORS.muted)
            .text(contactLines.join("  ·  "), PAGE_MARGIN, doc.y + 3, {
                width: 260,
            });
    }

    doc.font("Helvetica-Bold")
        .fontSize(9)
        .fillColor(COLORS.muted)
        .text(detailsLabel, 350, 125, {
            width: PAGE_RIGHT - 350,
            align: "right",
        });

    const rows = details ?? [
        ["Status", data.status],
        ["Issued", formatPdfDate(data.createdAt)],
        ["Valid until", formatPdfDate(data.validUntil)],
    ];

    let detailY = 141;

    for (const [label, value] of rows) {
        doc.font("Helvetica")
            .fontSize(9)
            .fillColor(COLORS.muted)
            .text(label, 350, detailY, {
                width: 75,
                align: "right",
            });

        doc.font("Helvetica-Bold")
            .fontSize(9)
            .fillColor(COLORS.ink)
            .text(value, 433, detailY, {
                width: PAGE_RIGHT - 433,
                align: "right",
            });

        detailY += 15;
    }

    doc.y = Math.max(doc.y, detailY) + 24;
}

function drawTableHeader(doc) {
    const top = doc.y;

    doc.rect(PAGE_MARGIN, top, CONTENT_WIDTH, 22)
        .fill(COLORS.accent);

    doc.font("Helvetica-Bold")
        .fontSize(8)
        .fillColor("#ffffff");

    for (const [label, column] of [
        ["DESCRIPTION", COLUMNS.description],
        ["QTY", COLUMNS.quantity],
        ["UNIT PRICE", COLUMNS.unitPrice],
        ["AMOUNT", COLUMNS.amount],
    ]) {
        doc.text(label, column.x + 6, top + 7, {
            width: column.width - 12,
            align: column.align,
            lineBreak: false,
        });
    }

    doc.y = top + 22;
}

function ensureTableSpace(doc, height) {
    const bottom = doc.page.height - PAGE_MARGIN - FOOTER_RESERVE;

    if (doc.y + height > bottom) {
        doc.addPage();
        drawTableHeader(doc);
    }
}

function drawItemRow(doc, item) {
    const descriptionHeight = doc
        .font("Helvetica")
        .fontSize(9)
        .heightOfString(item.name, {
            width: COLUMNS.description.width - 12,
        });
    const rowHeight = Math.max(22, descriptionHeight + 12);

    ensureTableSpace(doc, rowHeight);

    const top = doc.y;

    doc.font("Helvetica")
        .fontSize(9)
        .fillColor(COLORS.ink)
        .text(item.name, COLUMNS.description.x + 6, top + 6, {
            width: COLUMNS.description.width - 12,
        });

    for (const [value, column] of [
        [String(item.quantity), COLUMNS.quantity],
        [formatMoney(item.unitPrice), COLUMNS.unitPrice],
        [formatMoney(item.lineTotal), COLUMNS.amount],
    ]) {
        doc.text(value, column.x + 6, top + 6, {
            width: column.width - 12,
            align: column.align,
            lineBreak: false,
        });
    }

    doc.moveTo(PAGE_MARGIN, top + rowHeight)
        .lineTo(PAGE_RIGHT, top + rowHeight)
        .lineWidth(0.5)
        .strokeColor(COLORS.line)
        .stroke();

    doc.y = top + rowHeight;
}

function drawTotals(doc, data) {
    ensureTableSpace(doc, 60);

    const top = doc.y + 10;

    doc.font("Helvetica-Bold")
        .fontSize(10)
        .fillColor(COLORS.muted)
        .text("TOTAL", 350, top, {
            width: 90,
            align: "right",
        });

    doc.font("Helvetica-Bold")
        .fontSize(13)
        .fillColor(COLORS.ink)
        .text(formatMoney(data.total), 450, top - 2, {
            width: PAGE_RIGHT - 450,
            align: "right",
        });

    doc.y = top + 28;
}

function drawNotes(doc, notes) {
    if (!notes) return;

    ensureTableSpace(doc, 45);

    doc.font("Helvetica-Bold")
        .fontSize(9)
        .fillColor(COLORS.muted)
        .text("NOTES", PAGE_MARGIN, doc.y + 6);

    doc.font("Helvetica")
        .fontSize(9)
        .fillColor(COLORS.ink)
        .text(notes, PAGE_MARGIN, doc.y + 6, {
            width: CONTENT_WIDTH,
        });
}

function createDocument(data, options, { title, subject }) {
    const documentFactory = options.documentFactory ?? (() => new PDFDocument({
        size: "A4",
        margin: PAGE_MARGIN,
        bufferPages: true,
        info: {
            Title: `${title} ${data.number}`,
            Author: "SolarFlow",
            Subject: subject(data),
        },
    }));

    return documentFactory(data);
}

function buildInvoiceDetails(data) {
    const details = [
        ["Status", data.status],
        ["Issued", formatPdfDate(data.createdAt)],
        ["Approved", formatPdfDate(data.approvedAt)],
    ];

    if (data.voidedAt) {
        details.push(["Voided", formatPdfDate(data.voidedAt)]);
    }

    return details;
}

function drawQuotation(doc, data) {
    drawPageHeader(doc, data);
    drawCustomerAndDetails(doc, data);
    drawTableHeader(doc);

    for (const item of data.items) {
        drawItemRow(doc, item);
    }

    drawTotals(doc, data);
    drawNotes(doc, data.notes);
    drawFooter(doc, data.number);
}

function drawInvoice(doc, data) {
    drawPageHeader(doc, data, { title: "INVOICE" });
    drawCustomerAndDetails(doc, data, {
        customerLabel: "BILL TO",
        detailsLabel: "INVOICE DETAILS",
        details: buildInvoiceDetails(data),
    });
    drawTableHeader(doc);

    for (const item of data.items) {
        drawItemRow(doc, item);
    }

    drawTotals(doc, data);
    drawFooter(doc, data.number, { label: "Invoice" });
}

/**
 * Render a quotation PDF from already-loaded document data.
 *
 * Callers must pass the stored quotation, including its item snapshots. The
 * service never queries product records, so a PDF always reflects the document
 * as it was issued even after product names or prices change.
 */
export function renderQuotation(quotation, options = {}) {
    return new Promise((resolve, reject) => {
        let doc;

        try {
            const data = normalizeDocumentData(quotation);
            doc = createDocument(data, options, {
                title: "Quotation",
                subject: (document) => `Quotation for ${document.customer.name}`,
            });

            const chunks = [];

            doc.on("data", (chunk) => chunks.push(chunk));
            doc.on("end", () => resolve(Buffer.concat(chunks)));
            doc.on("error", reject);

            drawQuotation(doc, data);
            doc.end();
        } catch (error) {
            reject(error);
        }
    }).catch((error) => {
        if (error instanceof HttpError && error.code === "PDF_ERROR") {
            throw error;
        }

        throw new HttpError(
            500,
            "PDF_ERROR",
            "Unable to generate quotation PDF",
        );
    });
}

/**
 * Render an invoice PDF from already-loaded document data.
 *
 * Callers must pass the stored invoice, including its item snapshots. The
 * service never queries product records, so a PDF always reflects the document
 * as it was issued even after product names or prices change.
 */
export function renderInvoice(invoice, options = {}) {
    return new Promise((resolve, reject) => {
        let doc;

        try {
            const data = normalizeInvoiceData(invoice);
            doc = createDocument(data, options, {
                title: "Invoice",
                subject: (document) => `Invoice for ${document.customer.name}`,
            });

            const chunks = [];

            doc.on("data", (chunk) => chunks.push(chunk));
            doc.on("end", () => resolve(Buffer.concat(chunks)));
            doc.on("error", reject);

            drawInvoice(doc, data);
            doc.end();
        } catch (error) {
            reject(error);
        }
    }).catch((error) => {
        if (error instanceof HttpError && error.code === "PDF_ERROR") {
            throw error;
        }

        throw new HttpError(
            500,
            "PDF_ERROR",
            "Unable to generate invoice PDF",
        );
    });
}
