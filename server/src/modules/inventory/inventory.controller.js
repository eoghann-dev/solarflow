import * as inventoryService from "./inventory.service.js";

export async function stockIn(req, res) {
    const result = await inventoryService.stockIn(req.body);
    return res.status(201).json(result);
}

export async function adjustStock(req, res) {
    const result = await inventoryService.adjustStock(req.body);
    return res.status(201).json(result);
}

export async function listMovements(req, res) {
    const result = await inventoryService.listMovements(req.query);
    return res.status(200).json(result);
}

export async function listAlerts(req, res) {
    const result = await inventoryService.listAlerts();
    return res.status(200).json(result);
}

export async function allocateReservations(req, res) {
    const result = await inventoryService.allocateInventoryReservations(
        req.body ?? {},
    );
    return res.status(200).json(result);
}
