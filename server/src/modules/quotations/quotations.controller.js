import * as quotationService from "./quotations.service.js";

export async function listQuotations(req, res) {
    const result = await quotationService.listQuotations(req.query);
    return res.status(200).json(result);
}

export async function createQuotation(req, res) {
    const quotation = await quotationService.createQuotation(req.body);
    return res.status(201).json(quotation);
}

export async function getQuotation(req, res) {
    const quotation = await quotationService.getQuotation(req.params.id);
    return res.status(200).json(quotation);
}

export async function updateQuotation(req, res) {
    const quotation = await quotationService.updateQuotation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(quotation);
}

export async function approveQuotation(req, res) {
    const quotation = await quotationService.approveQuotation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(quotation);
}

export async function rejectQuotation(req, res) {
    const quotation = await quotationService.rejectQuotation(req.params.id);
    return res.status(200).json(quotation);
}

export async function updateQuotationValidity(req, res) {
    const quotation = await quotationService.updateQuotationValidity(
        req.params.id,
        req.body,
    );
    return res.status(200).json(quotation);
}
