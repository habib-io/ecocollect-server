import { Router } from "express";
import { verifyJWT } from "../middleware/auth.js";
import * as c from "../controllers/notification.controller.js";

const router = Router();
router.use(verifyJWT);
router.get("/", c.list);
router.patch("/read-all", c.readAll);
router.patch("/:id/read", c.readOne);

export default router;