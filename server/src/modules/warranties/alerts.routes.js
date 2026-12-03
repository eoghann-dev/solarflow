import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import { listWarrantyAlerts } from "./warranties.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/warranties", asyncHandler(listWarrantyAlerts));

export default router;
