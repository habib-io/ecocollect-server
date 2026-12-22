import { z } from "zod";
import Request from "../models/Request.js";
import Category from "../models/Category.js";
import Area from "../models/Area.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { usersCol, toOid, isOid, escapeRegex } from "../utils/common.js";
import { notify, notifyAdmins } from "../utils/notify.js";

export const SLOTS = ["09:00 AM - 12:00 PM", "12:00 PM - 03:00 PM", "03:00 PM - 06:00 PM"];
const CANCELLABLE = ["REQUESTED", "APPROVED", "SCHEDULED"];

const oid = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid id");
const imageField = z
  .string()
  .optional()
  .default("")
  .refine((v) => v === "" || /^https?:\/\//.test(v), "Invalid image URL");

const createSchema = z.object({
  items: z
    .array(
      z.object({
        category: oid,
        estimatedWeight: z.coerce.number().min(0.1, "Minimum estimated weight is 0.1 kg"),
        description: z.string().trim().max(300, "Description is too long").optional().default(""),
        image: imageField,
      })
    )
    .min(1, "Select at least one waste category"),
  pickup: z.object({
    address: z.string().trim().min(5, "Pickup address is required"),
    area: oid,
    preferredDate: z.string().min(1, "Preferred date is required"),
    preferredSlot: z.string().refine((v) => SLOTS.includes(v), "Select a time slot"),
    instructions: z.string().trim().max(300).optional().default(""),
  }),
});

const round2 = (n) => Math.round(n * 100) / 100;

// ---------- Customer: create ----------
export const create = asyncHandler(async (req, res) => {
  const data = createSchema.parse(req.body);

  const ids = data.items.map((i) => i.category);
  if (new Set(ids).size !== ids.length) {
    return res.status(400).json({ message: "Each category can be selected only once" });
  }

  const cats = await Category.find({ _id: { $in: ids }, isActive: true });
  if (cats.length !== ids.length) {
    return res.status(400).json({ message: "One or more categories are not available" });
  }

  const area = await Area.findOne({ _id: data.pickup.area, isActive: true });
  if (!area) return res.status(400).json({ message: "Selected area is not available" });

  const date = new Date(data.pickup.preferredDate);
  if (isNaN(date) || date < new Date(Date.now() - 24 * 60 * 60 * 1000)) {
    return res.status(400).json({ message: "Preferred date cannot be in the past" });
  }

  // Prices come from the database, never from the client
  const map = Object.fromEntries(cats.map((c) => [String(c._id), c]));
  const items = data.items.map((i) => {
    const c = map[i.category];
    return {
      category: c._id,
      categoryName: c.name,
      unitPrice: c.pricePerKg,
      estimatedWeight: i.estimatedWeight,
      description: i.description,
      image: i.image,
    };
  });
  const estimatedFee = round2(items.reduce((s, i) => s + i.estimatedWeight * i.unitPrice, 0));

  const user = await usersCol().findOne({ _id: toOid(req.user.id) });

  const doc = await Request.create({
    customerId: req.user.id,
    customerName: user?.name || req.user.name,
    customerEmail: user?.email || req.user.email,
    customerPhone: user?.phone || "",
    items,
    pickup: {
      address: data.pickup.address,
      area: area._id,
      areaName: area.name,
      city: area.city,
      preferredDate: date,
      preferredSlot: data.pickup.preferredSlot,
      instructions: data.pickup.instructions,
    },
    estimatedFee,
    status: "REQUESTED",
    paymentStatus: "UNPAID",
    timeline: [{ status: "REQUESTED", note: "Request submitted by customer" }],
  });

  await notifyAdmins({
    title: "New collection request",
    message: `${doc.customerName} submitted request ${doc.requestNumber}`,
    link: `/admin/requests/${doc._id}`,
  });

  res.status(201).json(doc);
});

// ---------- Customer: my requests ----------
export const myList = asyncHandler(async (req, res) => {
  const { search = "", status = "", sort = "newest", page = 1, limit = 8 } = req.query;
  const q = { customerId: req.user.id };
  if (search) q.requestNumber = { $regex: escapeRegex(search), $options: "i" };
  if (status) q.status = status;

  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [items, total] = await Promise.all([
    Request.find(q)
      .sort({ createdAt: sort === "oldest" ? 1 : -1 })
      .skip((p - 1) * l)
      .limit(l),
    Request.countDocuments(q),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

// ---------- Customer: dashboard stats (own records only) ----------
export const myStats = asyncHandler(async (req, res) => {
  const id = req.user.id;
  const [byStatus, waste, paid, recent] = await Promise.all([
    Request.aggregate([
      { $match: { customerId: id } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Request.aggregate([
      { $match: { customerId: id } },
      { $unwind: "$items" },
      { $group: { _id: null, kg: { $sum: { $ifNull: ["$items.actualWeight", 0] } } } },
    ]),
    Request.aggregate([
      { $match: { customerId: id, paymentStatus: "PAID" } },
      { $group: { _id: null, total: { $sum: { $ifNull: ["$finalFee", 0] } } } },
    ]),
    Request.find({ customerId: id })
      .sort({ createdAt: -1 })
      .limit(5)
      .select("requestNumber status paymentStatus estimatedFee finalFee createdAt"),
  ]);

  const counts = Object.fromEntries(byStatus.map((x) => [x._id, x.count]));
  res.json({
    total: byStatus.reduce((s, x) => s + x.count, 0),
    pending: counts.REQUESTED || 0,
    scheduled: counts.SCHEDULED || 0,
    completed: counts.COMPLETED || 0,
    totalWasteKg: round2(waste[0]?.kg || 0),
    totalPaid: round2(paid[0]?.total || 0),
    byStatus: counts,
    recent,
  });
});

// ---------- Details (ownership enforced by role) ----------
export const getOne = asyncHandler(async (req, res) => {
  if (!isOid(req.params.id)) return res.status(404).json({ message: "Request not found" });
  const r = await Request.findById(req.params.id);
  if (!r) return res.status(404).json({ message: "Request not found" });

  const u = req.user;
  const allowed =
    u.role === "admin" ||
    (u.role === "customer" && r.customerId === u.id) ||
    (u.role === "operator" && r.operatorId === u.id);
  if (!allowed) return res.status(404).json({ message: "Request not found" });

  let operator = null;
  if (r.operatorId && isOid(r.operatorId)) {
    const op = await usersCol().findOne({ _id: toOid(r.operatorId) });
    if (op) operator = { name: op.name, email: op.email, phone: op.phone || "" };
  }
  res.json({ ...r.toObject(), operator });
});

// ---------- Cancel (customer own, or admin) ----------
export const cancel = asyncHandler(async (req, res) => {
  if (!isOid(req.params.id)) return res.status(404).json({ message: "Request not found" });
  const r = await Request.findById(req.params.id);
  if (!r) return res.status(404).json({ message: "Request not found" });

  const isAdmin = req.user.role === "admin";
  if (!isAdmin && r.customerId !== req.user.id) {
    return res.status(404).json({ message: "Request not found" });
  }
  if (!CANCELLABLE.includes(r.status)) {
    return res.status(400).json({ message: "This request can no longer be cancelled" });
  }

  r.status = "CANCELLED";
  r.timeline.push({
    status: "CANCELLED",
    note: isAdmin ? "Cancelled by admin" : "Cancelled by customer",
  });
  await r.save();

  if (isAdmin) {
    await notify(r.customerId, {
      title: "Request cancelled",
      message: `Your request ${r.requestNumber} was cancelled by admin`,
      link: `/dashboard/requests/${r._id}`,
    });
  } else {
    await notifyAdmins({
      title: "Request cancelled",
      message: `${r.customerName} cancelled request ${r.requestNumber}`,
      link: `/admin/requests/${r._id}`,
    });
  }
  if (r.operatorId) {
    await notify(r.operatorId, {
      title: "Request cancelled",
      message: `Request ${r.requestNumber} was cancelled`,
      link: `/operator/requests/${r._id}`,
    });
  }
  res.json({ message: "Request cancelled", request: r });
});