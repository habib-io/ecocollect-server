import { z } from "zod";
import { asyncHandler } from "../utils/asyncHandler.js";
import { usersCol, toOid } from "../utils/common.js";

const schema = z.object({
  name: z.string().trim().min(2, "Full name is required"),
  phone: z.string().regex(/^01\d{9}$/, "Valid BD phone required (01XXXXXXXXX)"),
  image: z
    .string()
    .optional()
    .default("")
    .refine((v) => v === "" || /^https?:\/\//.test(v), "Invalid image URL"),
});

const shape = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  phone: u.phone || "",
  image: u.image || "",
  role: u.role,
});

export const getProfile = asyncHandler(async (req, res) => {
  const u = await usersCol().findOne({ _id: toOid(req.user.id) });
  if (!u) return res.status(404).json({ message: "User not found" });
  res.json(shape(u));
});

// Role and email can never be changed here
export const updateProfile = asyncHandler(async (req, res) => {
  const data = schema.parse(req.body);
  await usersCol().updateOne(
    { _id: toOid(req.user.id) },
    { $set: { name: data.name, phone: data.phone, image: data.image } }
  );
  const u = await usersCol().findOne({ _id: toOid(req.user.id) });
  res.json(shape(u));
});