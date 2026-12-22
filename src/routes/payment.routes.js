import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/payment.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/my", requireRole("customer"), c.myPayments);
router.get("/verify", requireRole("customer"), c.verify);
router.post("/checkout", requireRole("customer"), c.checkout);
router.post("/cancel", requireRole("customer"), c.cancelPayment);
router.get("/:id", c.getOne);

export default router;