import { Router } from "express";
import { verifyJWT } from "../middleware/auth.js";
import upload from "../middleware/upload.js";
import { uploadBuffer } from "../utils/uploadToCloudinary.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.post(
  "/",
  verifyJWT,
  upload.single("image"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ message: "No image provided" });
    const result = await uploadBuffer(req.file.buffer);
    res.json({ url: result.secure_url });
  })
);

export default router;