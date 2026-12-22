import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/operatorRequest.controller.js";
import * as rc from "../controllers/recycling.controller.js";

const router = Router();
router.use(verifyJWT, requireRole("operator"));

router.get("/", c.list);
router.get("/stats", c.stats);
router.get("/recycling", rc.list);
router.patch("/:id/schedule", c.schedule);
router.patch("/:id/collect", c.collect);
router.patch("/:id/recycling/:itemId", rc.record);
router.patch("/:id/complete", rc.complete);

export default router;