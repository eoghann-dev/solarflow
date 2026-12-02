import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import { convertQuotation } from "../invoices/invoices.controller.js";
import {
    approveQuotation,
    createQuotation,
    getQuotation,
    getQuotationPdf,
    listQuotations,
    rejectQuotation,
    updateQuotation,
    updateQuotationValidity,
} from "./quotations.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listQuotations));
router.post("/", asyncHandler(createQuotation));
router.get("/:id", asyncHandler(getQuotation));
router.get("/:id/pdf", asyncHandler(getQuotationPdf));
router.patch("/:id", asyncHandler(updateQuotation));
router.post("/:id/approve", asyncHandler(approveQuotation));
router.post("/:id/reject", asyncHandler(rejectQuotation));
router.post("/:id/convert", asyncHandler(convertQuotation));
router.patch("/:id/validity", asyncHandler(updateQuotationValidity));

export default router;
