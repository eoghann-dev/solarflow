import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import { getInvoice, listInvoices } from "./invoices.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listInvoices));
router.get("/:id", asyncHandler(getInvoice));

// Invoices are immutable: no PATCH or DELETE routes exist.

export default router;
