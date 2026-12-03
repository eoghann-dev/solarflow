import * as installationService from "./installations.service.js";

export async function listInstallations(req, res) {
    const result = await installationService.listInstallations(req.query);
    return res.status(200).json(result);
}

export async function getInstallation(req, res) {
    const installation = await installationService.getInstallation(
        req.params.id,
    );
    return res.status(200).json(installation);
}

export async function createInstallation(req, res) {
    const installation = await installationService.createInstallation(
        req.body,
    );
    return res.status(201).json(installation);
}

export async function updateInstallation(req, res) {
    const installation = await installationService.updateInstallation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(installation);
}

export async function releaseInstallation(req, res) {
    const installation = await installationService.releaseInstallation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(installation);
}

export async function consumeInstallation(req, res) {
    const installation = await installationService.consumeInstallation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(installation);
}

export async function returnInstallation(req, res) {
    const installation = await installationService.returnInstallation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(installation);
}

export async function damageInstallation(req, res) {
    const installation = await installationService.damageInstallation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(installation);
}

export async function completeInstallation(req, res) {
    const installation = await installationService.completeInstallation(
        req.params.id,
    );
    return res.status(200).json(installation);
}

export async function cancelInstallation(req, res) {
    const installation = await installationService.cancelInstallation(
        req.params.id,
        req.body,
    );
    return res.status(200).json(installation);
}
