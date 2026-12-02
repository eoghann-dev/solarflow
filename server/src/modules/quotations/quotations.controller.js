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
