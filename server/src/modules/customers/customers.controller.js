import * as customerService from "./customers.service.js";

export async function listCustomers(req, res) {
    const result = await customerService.listCustomers(req.query);
    return res.status(200).json(result);
}

export async function createCustomer(req, res) {
    const customer = await customerService.createCustomer(req.body);
    return res.status(201).json(customer);
}

export async function getCustomer(req, res) {
    const customer = await customerService.getCustomer(req.params.id);
    return res.status(200).json(customer);
}

export async function updateCustomer(req, res) {
    const customer = await customerService.updateCustomer(
        req.params.id,
        req.body,
    );
    return res.status(200).json(customer);
}

export async function deleteCustomer(req, res) {
    const result = await customerService.deleteCustomer(req.params.id);
    return res.status(200).json(result);
}
