import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import c from "../controllers/area.controller.js";

const router = Router();
const admin = [verifyJWT, requireRole("admin")];

router.get("/", c.getActive); // public, active areas
router.get("/admin/all", ...admin, c.getAll);
router.post("/", ...admin, c.create);
router.put("/:id", ...admin, c.update);
router.delete("/:id", ...admin, c.remove);

export default router;