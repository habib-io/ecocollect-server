import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/category.controller.js";

const router = Router();
const admin = [verifyJWT, requireRole("admin")];

router.get("/", c.getActive);
router.get("/admin/all", ...admin, c.getAll); // /:id er age thakte hobe
router.get("/:id", c.getOne);
router.post("/", ...admin, c.create);
router.put("/:id", ...admin, c.update);
router.delete("/:id", ...admin, c.remove);

export default router;