import * as productService from "./products.service.js";

export async function listProducts(req, res) {
    const result = await productService.listProducts(req.query);
    return res.status(200).json(result);
}

export async function createProduct(req, res) {
    const product = await productService.createProduct(req.body);
    return res.status(201).json(product);
}

export async function getProduct(req, res) {
    const product = await productService.getProduct(req.params.id);
    return res.status(200).json(product);
}

export async function updateProduct(req, res) {
    const product = await productService.updateProduct(
        req.params.id,
        req.body,
    );
    return res.status(200).json(product);
}

export async function deleteProduct(req, res) {
    const result = await productService.deleteProduct(req.params.id);
    return res.status(200).json(result);
}
