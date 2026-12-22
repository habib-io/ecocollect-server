import { Router } from "express";
import { verifyJWT } from "../middleware/auth.js";
import * as c from "../controllers/profile.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/", c.getProfile);
router.put("/", c.updateProfile);

export default router;