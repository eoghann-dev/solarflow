import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    approveInvoice,
    getInvoice,
    getInvoicePdf,
    listInvoices,
    voidInvoice,
} from "./invoices.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listInvoices));
router.get("/:id", asyncHandler(getInvoice));
router.get("/:id/pdf", asyncHandler(getInvoicePdf));
router.post("/:id/approve", asyncHandler(approveInvoice));
router.post("/:id/void", asyncHandler(voidInvoice));

// Invoices are immutable: no PATCH or DELETE routes exist.

export default router;
