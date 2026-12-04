import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import { getDashboardSummary } from "./dashboard.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/summary", asyncHandler(getDashboardSummary));

export default router;
