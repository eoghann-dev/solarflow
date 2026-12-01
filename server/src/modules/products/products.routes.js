import { Router } from "express";

import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { requireAuth } from "../auth/auth.controller.js";
import {
    createProduct,
    deleteProduct,
    getProduct,
    listProducts,
    updateProduct,
} from "./products.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(listProducts));
router.post("/", asyncHandler(createProduct));
router.get("/:id", asyncHandler(getProduct));
router.patch("/:id", asyncHandler(updateProduct));
router.delete("/:id", asyncHandler(deleteProduct));

export default router;
