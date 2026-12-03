import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    cancelInstallation,
    completeInstallation,
    consumeInstallation,
    createInstallation,
    damageInstallation,
    getInstallation,
    listInstallations,
    releaseInstallation,
    returnInstallation,
    updateInstallation,
} from "./installations.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listInstallations));
router.post("/", asyncHandler(createInstallation));
router.get("/:id", asyncHandler(getInstallation));
router.patch("/:id", asyncHandler(updateInstallation));
router.post("/:id/release", asyncHandler(releaseInstallation));
router.post("/:id/consume", asyncHandler(consumeInstallation));
router.post("/:id/return", asyncHandler(returnInstallation));
router.post("/:id/damage", asyncHandler(damageInstallation));
router.post("/:id/complete", asyncHandler(completeInstallation));
router.post("/:id/cancel", asyncHandler(cancelInstallation));

export default router;
