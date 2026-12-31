// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as auth from "../controllers/authController.js";

const router = Router();

router.post("/register", auth.register);
router.post("/login", auth.login);
router.post("/logout", auth.logout);
router.get("/me", requireAuth, auth.me);

export default router;
