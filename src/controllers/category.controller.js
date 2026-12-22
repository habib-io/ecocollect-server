import { z } from "zod";
import Category from "../models/Category.js";
import Request from "../models/Request.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const schema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  description: z.string().trim().min(5, "Description is too short"),
  examples: z.array(z.string().trim()).default([]),
  image: z.string().url("Category image is required"),
  pricePerKg: z.coerce.number().min(0, "Price cannot be negative"),
  isActive: z.boolean().default(true),
});

// Public: only active categories
export const getActive = asyncHandler(async (req, res) => {
  const items = await Category.find({ isActive: true }).sort({ name: 1 });
  res.json(items);
});

// Public: single category
export const getOne = asyncHandler(async (req, res) => {
  const item = await Category.findById(req.params.id);
  if (!item) return res.status(404).json({ message: "Category not found" });
  res.json(item);
});

// Admin: all with search + filter + pagination
export const getAll = asyncHandler(async (req, res) => {
  const { search = "", status = "", page = 1, limit = 8 } = req.query;
  const q = {};
  if (search) q.name = { $regex: search, $options: "i" };
  if (status === "active") q.isActive = true;
  if (status === "inactive") q.isActive = false;

  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [items, total] = await Promise.all([
    Category.find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l),
    Category.countDocuments(q),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

export const create = asyncHandler(async (req, res) => {
  const data = schema.parse(req.body);
  const exists = await Category.findOne({ name: new RegExp(`^${data.name}$`, "i") });
  if (exists) return res.status(409).json({ message: "Category name already exists" });
  const item = await Category.create(data);
  res.status(201).json(item);
});

export const update = asyncHandler(async (req, res) => {
  const data = schema.parse(req.body);
  const dup = await Category.findOne({
    name: new RegExp(`^${data.name}$`, "i"),
    _id: { $ne: req.params.id },
  });
  if (dup) return res.status(409).json({ message: "Category name already exists" });
  const item = await Category.findByIdAndUpdate(req.params.id, data, { new: true });
  if (!item) return res.status(404).json({ message: "Category not found" });
  res.json(item);
});

// Used in requests => deactivate, else delete
export const remove = asyncHandler(async (req, res) => {
  const item = await Category.findById(req.params.id);
  if (!item) return res.status(404).json({ message: "Category not found" });

  const used = await Request.exists({ "items.category": item._id });
  if (used) {
    item.isActive = false;
    await item.save();
    return res.json({ message: "Category is used in requests, so it was deactivated", deactivated: true });
  }
  await item.deleteOne();
  res.json({ message: "Category deleted", deleted: true });
});