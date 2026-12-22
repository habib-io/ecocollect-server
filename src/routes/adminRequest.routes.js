import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/adminRequest.controller.js";

const router = Router();
router.use(verifyJWT, requireRole("admin"));

router.get("/", c.list);
router.patch("/:id/approve", c.approve);
router.patch("/:id/reassign", c.reassign);
router.patch("/:id/reject", c.reject);

export default router;