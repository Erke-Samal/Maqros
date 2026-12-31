// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { download } from "../controllers/ankiController.js";
import * as notes from "../controllers/notesController.js";

const router = Router();
router.use(requireAuth);

router.get("/", notes.list);
router.get("/anki", download);
router.post("/", notes.create);
router.patch("/:id", notes.update);
router.delete("/:id", notes.remove);

export default router;
