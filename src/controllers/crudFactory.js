import { asyncHandler } from "../utils/asyncHandler.js";

export const makeCrud = ({ Model, schema, searchFields, usedCheck, label }) => ({
  getActive: asyncHandler(async (req, res) => {
    res.json(await Model.find({ isActive: true }).sort({ name: 1 }));
  }),

  getAll: asyncHandler(async (req, res) => {
    const { search = "", status = "", page = 1, limit = 8 } = req.query;
    const q = {};
    if (search) q.$or = searchFields.map((f) => ({ [f]: { $regex: search, $options: "i" } }));
    if (status === "active") q.isActive = true;
    if (status === "inactive") q.isActive = false;

    const p = Math.max(1, Number(page));
    const l = Math.min(50, Math.max(1, Number(limit)));
    const [items, total] = await Promise.all([
      Model.find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l),
      Model.countDocuments(q),
    ]);
    res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
  }),

  create: asyncHandler(async (req, res) => {
    const data = schema.parse(req.body);
    res.status(201).json(await Model.create(data));
  }),

  update: asyncHandler(async (req, res) => {
    const data = schema.parse(req.body);
    const item = await Model.findByIdAndUpdate(req.params.id, data, { new: true });
    if (!item) return res.status(404).json({ message: `${label} not found` });
    res.json(item);
  }),

  remove: asyncHandler(async (req, res) => {
    const item = await Model.findById(req.params.id);
    if (!item) return res.status(404).json({ message: `${label} not found` });
    if (await usedCheck(item._id)) {
      item.isActive = false;
      await item.save();
      return res.json({ message: `${label} is used in requests, so it was deactivated` });
    }
    await item.deleteOne();
    res.json({ message: `${label} deleted` });
  }),
});