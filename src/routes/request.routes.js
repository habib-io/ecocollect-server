import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/request.controller.js";

const router = Router();
router.use(verifyJWT);

router.post("/", requireRole("customer"), c.create);
router.get("/my", requireRole("customer"), c.myList);
router.get("/my/stats", requireRole("customer"), c.myStats);
router.get("/:id", c.getOne);
router.patch("/:id/cancel", requireRole("customer", "admin"), c.cancel);

export default router;