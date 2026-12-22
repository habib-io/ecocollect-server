import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import c from "../controllers/center.controller.js";

const router = Router();
const admin = [verifyJWT, requireRole("admin")];

router.get("/", verifyJWT, requireRole("admin", "operator"), c.getActive);
router.get("/admin/all", ...admin, c.getAll);
router.post("/", ...admin, c.create);
router.put("/:id", ...admin, c.update);
router.delete("/:id", ...admin, c.remove);

export default router;