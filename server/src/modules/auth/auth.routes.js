import { Router } from "express";

import {
    authenticateLocal,
    changePassword,
    getCurrentUser,
    logoutUser,
    requireAuth,
    validateLogin,
} from "./auth.controller.js";

const router = Router();

router.post("/login", validateLogin, authenticateLocal);
router.post("/logout", requireAuth, logoutUser);
router.get("/me", requireAuth, getCurrentUser);
router.patch("/password", requireAuth, changePassword);

export default router;
