import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    createCustomer,
    deleteCustomer,
    getCustomer,
    listCustomers,
    updateCustomer,
} from "./customers.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listCustomers));
router.post("/", asyncHandler(createCustomer));
router.get("/:id", asyncHandler(getCustomer));
router.patch("/:id", asyncHandler(updateCustomer));
router.delete("/:id", asyncHandler(deleteCustomer));

export default router;
