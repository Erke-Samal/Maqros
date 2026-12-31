// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as stats from "../controllers/statsController.js";

const router = Router();
router.use(requireAuth);

router.get("/", stats.show);
router.post("/time", stats.addTime);

export default router;
