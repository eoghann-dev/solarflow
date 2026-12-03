import * as warrantyService from "./warranties.service.js";

export async function listWarranties(req, res) {
    const result = await warrantyService.listWarranties(req.query);
    return res.status(200).json(result);
}

export async function listWarrantyAlerts(req, res) {
    const result = await warrantyService.listWarrantyAlerts(req.query);
    return res.status(200).json(result);
}

export async function getWarranty(req, res) {
    const warranty = await warrantyService.getWarranty(req.params.id);
    return res.status(200).json(warranty);
}

export async function updateWarranty(req, res) {
    const warranty = await warrantyService.updateWarranty(
        req.params.id,
        req.body,
    );
    return res.status(200).json(warranty);
}
