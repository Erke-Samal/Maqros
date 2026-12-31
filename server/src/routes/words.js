// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as words from "../controllers/wordsController.js";

const router = Router();
router.use(requireAuth);

router.get("/", words.list);
router.get("/anki", words.anki);
router.post("/", words.create);
router.patch("/:id", words.update);
router.delete("/:id", words.remove);

export default router;
