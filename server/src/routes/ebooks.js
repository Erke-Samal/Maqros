// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import express, { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { MAX_FILE_BYTES } from "../models/ebooks.js";
import * as ebooks from "../controllers/ebooksController.js";

const router = Router();
router.use(requireAuth); // somebody else's library doesn't exist for you

// a file comes as raw bytes, not json -> req.body is a Buffer
const rawFile = express.raw({ type: "application/octet-stream", limit: MAX_FILE_BYTES });
const rawCover = express.raw({ type: "image/jpeg", limit: "500kb" });

router.get("/", ebooks.list);
router.post("/", rawFile, ebooks.upload);
router.get("/:id", ebooks.getOne);
router.patch("/:id", ebooks.update);
router.delete("/:id", ebooks.remove);
router.get("/:id/file", ebooks.file);
router.get("/:id/cover", ebooks.cover);
router.put("/:id/cover", rawCover, ebooks.setCover);

export default router;
