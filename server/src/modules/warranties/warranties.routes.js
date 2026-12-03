import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    getWarranty,
    listWarranties,
    updateWarranty,
} from "./warranties.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listWarranties));
router.get("/:id", asyncHandler(getWarranty));
router.patch("/:id", asyncHandler(updateWarranty));

export default router;
