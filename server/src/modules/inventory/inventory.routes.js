import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    adjustStock,
    allocateReservations,
    listAlerts,
    listMovements,
    stockIn,
} from "./inventory.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/stock-in", asyncHandler(stockIn));
router.post("/adjustments", asyncHandler(adjustStock));
router.get("/movements", asyncHandler(listMovements));
router.get("/alerts", asyncHandler(listAlerts));
router.post("/reservations/allocate", asyncHandler(allocateReservations));

export default router;
