import mongoose from "mongoose";
import { z } from "zod";
import Request from "../models/Request.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const users = () => mongoose.connection.db.collection("user");

const toOid = (id) => {
  if (!mongoose.isValidObjectId(id)) {
    const e = new Error("Invalid operator id");
    e.status = 400;
    throw e;
  }
  return new mongoose.Types.ObjectId(id);
};

const shape = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  phone: u.phone || "",
  isActive: u.isActive !== false,
  createdAt: u.createdAt,
});

const updateSchema = z.object({
  name: z.string().trim().min(2, "Full name is required"),
  phone: z.string().regex(/^01\d{9}$/, "Valid BD phone required (01XXXXXXXXX)"),
  isActive: z.boolean(),
});

// Active operators (for assigning requests later)
export const getActive = asyncHandler(async (req, res) => {
  const docs = await users()
    .find({ role: "operator", isActive: { $ne: false } })
    .sort({ name: 1 })
    .toArray();
  res.json(docs.map(shape));
});

// List with search, filter, pagination + request counts
export const getAll = asyncHandler(async (req, res) => {
  const { search = "", status = "", page = 1, limit = 8 } = req.query;
  const q = { role: "operator" };
  if (search) {
    q.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
    ];
  }
  if (status === "active") q.isActive = { $ne: false };
  if (status === "inactive") q.isActive = false;

  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [docs, total] = await Promise.all([
    users().find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l).toArray(),
    users().countDocuments(q),
  ]);

  const ids = docs.map((d) => String(d._id));
  const counts = await Request.aggregate([
    { $match: { operatorId: { $in: ids } } },
    {
      $group: {
        _id: "$operatorId",
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
      },
    },
  ]);
  const map = Object.fromEntries(counts.map((c) => [c._id, c]));

  const items = docs.map((d) => ({
    ...shape(d),
    totalRequests: map[String(d._id)]?.total || 0,
    completedRequests: map[String(d._id)]?.completed || 0,
  }));

  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

// Details + stats + assigned requests
export const getOne = asyncHandler(async (req, res) => {
  const doc = await users().findOne({ _id: toOid(req.params.id), role: "operator" });
  if (!doc) return res.status(404).json({ message: "Operator not found" });

  const id = String(doc._id);
  const [byStatus, requests, weight] = await Promise.all([
    Request.aggregate([
      { $match: { operatorId: id } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Request.find({ operatorId: id })
      .sort({ createdAt: -1 })
      .limit(20)
      .select("requestNumber customerName status paymentStatus estimatedFee finalFee createdAt"),
    Request.aggregate([
      { $match: { operatorId: id } },
      { $unwind: "$items" },
      { $group: { _id: null, kg: { $sum: { $ifNull: ["$items.actualWeight", 0] } } } },
    ]),
  ]);

  res.json({
    operator: shape(doc),
    stats: {
      total: byStatus.reduce((s, x) => s + x.count, 0),
      byStatus: Object.fromEntries(byStatus.map((x) => [x._id, x.count])),
      totalWeightKg: weight[0]?.kg || 0,
    },
    requests,
  });
});

export const update = asyncHandler(async (req, res) => {
  const data = updateSchema.parse(req.body);
  const _id = toOid(req.params.id);
  const r = await users().updateOne({ _id, role: "operator" }, { $set: data });
  if (!r.matchedCount) return res.status(404).json({ message: "Operator not found" });
  res.json(shape(await users().findOne({ _id })));
});

// Has request records => deactivate, else delete
export const remove = asyncHandler(async (req, res) => {
  const _id = toOid(req.params.id);
  const doc = await users().findOne({ _id, role: "operator" });
  if (!doc) return res.status(404).json({ message: "Operator not found" });

  if (await Request.exists({ operatorId: String(_id) })) {
    await users().updateOne({ _id }, { $set: { isActive: false } });
    return res.json({ message: "Operator has collection records, so the account was deactivated" });
  }

  const ids = [_id, String(_id)];
  const db = mongoose.connection.db;
  await db.collection("session").deleteMany({ userId: { $in: ids } });
  await db.collection("account").deleteMany({ userId: { $in: ids } });
  await users().deleteOne({ _id });
  res.json({ message: "Operator deleted" });
});