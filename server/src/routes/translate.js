import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { create } from "../controllers/translateController.js";

const router = Router();
router.post("/", requireAuth, create);

export default router;
