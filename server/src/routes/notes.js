import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as notes from "../controllers/notesController.js";

const router = Router();
router.use(requireAuth);

router.get("/", notes.list);
router.post("/", notes.create);
router.patch("/:id", notes.update);
router.delete("/:id", notes.remove);

export default router;
