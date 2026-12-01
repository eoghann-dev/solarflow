import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    adjustStock,
    listMovements,
    stockIn,
} from "./inventory.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/stock-in", asyncHandler(stockIn));
router.post("/adjustments", asyncHandler(adjustStock));
router.get("/movements", asyncHandler(listMovements));

export default router;
