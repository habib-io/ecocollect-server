import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import { getDashboard } from "../controllers/dashboard.controller.js";

const router = Router();
router.get("/", verifyJWT, requireRole("admin"), getDashboard);

export default router;