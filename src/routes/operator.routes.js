import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/operator.controller.js";

const router = Router();
router.use(verifyJWT, requireRole("admin"));

router.get("/active", c.getActive);
router.get("/admin/all", c.getAll);
router.get("/:id", c.getOne);
router.put("/:id", c.update);
router.delete("/:id", c.remove);

export default router;