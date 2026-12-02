import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    createQuotation,
    getQuotation,
    listQuotations,
    updateQuotation,
} from "./quotations.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listQuotations));
router.post("/", asyncHandler(createQuotation));
router.get("/:id", asyncHandler(getQuotation));
router.patch("/:id", asyncHandler(updateQuotation));

export default router;
