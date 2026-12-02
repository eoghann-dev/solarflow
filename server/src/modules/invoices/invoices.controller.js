import * as invoiceService from "./invoices.service.js";

export async function listInvoices(req, res) {
    const result = await invoiceService.listInvoices(req.query);
    return res.status(200).json(result);
}

export async function getInvoice(req, res) {
    const invoice = await invoiceService.getInvoice(req.params.id);
    return res.status(200).json(invoice);
}

export async function approveInvoice(req, res) {
    const result = await invoiceService.approveInvoice(req.params.id);
    return res.status(200).json(result);
}

export async function voidInvoice(req, res) {
    const result = await invoiceService.voidInvoice(
        req.params.id,
        req.body,
    );
    return res.status(200).json(result);
}

export async function convertQuotation(req, res) {
    const invoice = await invoiceService.convertQuotation(req.params.id);
    return res.status(201).json(invoice);
}
