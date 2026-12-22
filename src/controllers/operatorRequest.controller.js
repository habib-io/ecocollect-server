import { z } from "zod";
import Request from "../models/Request.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isOid, escapeRegex } from "../utils/common.js";
import { notify } from "../utils/notify.js";
import { SLOTS } from "./request.controller.js";

const round2 = (n) => Math.round(n * 100) / 100;

const scheduleSchema = z.object({
  date: z.string().min(1, "Select a pickup date"),
  slot: z.string().refine((v) => SLOTS.includes(v), "Select a time slot"),
});

const collectSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid item"),
        actualWeight: z.coerce
          .number()
          .gt(0, "Actual weight must be greater than 0")
          .max(10000, "Actual weight is too large"),
      })
    )
    .min(1, "Record the actual weight"),
  notes: z.string().trim().max(500, "Notes are too long").optional().default(""),
  proofImage: z
    .string()
    .optional()
    .default("")
    .refine((v) => v === "" || /^https?:\/\//.test(v), "Invalid image URL"),
});

// Only requests assigned to the logged-in operator
async function findOwn(req, res) {
  if (!isOid(req.params.id)) {
    res.status(404).json({ message: "Request not found" });
    return null;
  }
  const r = await Request.findOne({ _id: req.params.id, operatorId: req.user.id });
  if (!r) res.status(404).json({ message: "Request not found" });
  return r;
}

// ---------- List (own requests) ----------
export const list = asyncHandler(async (req, res) => {
  const { search = "", status = "", sort = "newest", page = 1, limit = 8 } = req.query;
  const q = { operatorId: req.user.id };
  if (status) q.status = status;
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    q.$or = [{ requestNumber: rx }, { customerName: rx }];
  }

  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [items, total] = await Promise.all([
    Request.find(q)
      .sort({ createdAt: sort === "oldest" ? 1 : -1 })
      .skip((p - 1) * l)
      .limit(l)
      .select(
        "requestNumber customerName status pickup.address pickup.areaName pickup.preferredDate pickup.preferredSlot items.categoryName items.estimatedWeight"
      ),
    Request.countDocuments(q),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

// ---------- Dashboard stats (aggregation) ----------
export const stats = asyncHandler(async (req, res) => {
  const match = { operatorId: req.user.id };

  const [byStatus, byCategory, monthly] = await Promise.all([
    Request.aggregate([
      { $match: match },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Request.aggregate([
      { $match: match },
      { $unwind: "$items" },
      { $match: { "items.actualWeight": { $ne: null } } },
      { $group: { _id: "$items.categoryName", kg: { $sum: "$items.actualWeight" } } },
      { $sort: { kg: -1 } },
    ]),
    Request.aggregate([
      { $match: { ...match, "collection.collectedAt": { $ne: null } } },
      { $unwind: "$items" },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$collection.collectedAt" } },
          kg: { $sum: { $ifNull: ["$items.actualWeight", 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const c = Object.fromEntries(byStatus.map((x) => [x._id, x.count]));
  res.json({
    total: byStatus.reduce((s, x) => s + x.count, 0),
    newAssigned: c.APPROVED || 0,
    scheduled: c.SCHEDULED || 0,
    collected: (c.COLLECTED || 0) + (c.AWAITING_PAYMENT || 0) + (c.PAID || 0),
    completed: c.COMPLETED || 0,
    totalWeightKg: round2(byCategory.reduce((s, x) => s + x.kg, 0)),
    statusChart: byStatus.map((x) => ({ name: x._id.replaceAll("_", " "), count: x.count })),
    categoryChart: byCategory.map((x) => ({ name: x._id, kg: round2(x.kg) })),
    monthlyChart: monthly.map((x) => ({ month: x._id, kg: round2(x.kg) })),
  });
});

// ---------- Confirm pickup schedule ----------
export const schedule = asyncHandler(async (req, res) => {
  const data = scheduleSchema.parse(req.body);
  const r = await findOwn(req, res);
  if (!r) return;

  if (!["APPROVED", "SCHEDULED"].includes(r.status)) {
    return res.status(400).json({ message: "Schedule can only be set for approved requests" });
  }
  const date = new Date(data.date);
  if (isNaN(date) || date < new Date(Date.now() - 24 * 60 * 60 * 1000)) {
    return res.status(400).json({ message: "Pickup date cannot be in the past" });
  }

  r.schedule = { date, slot: data.slot };
  r.status = "SCHEDULED";
  r.timeline.push({
    status: "SCHEDULED",
    note: `Pickup confirmed for ${data.date}, ${data.slot}`,
  });
  await r.save();

  await notify(r.customerId, {
    title: "Pickup scheduled",
    message: `Pickup for ${r.requestNumber} is scheduled on ${data.date}, ${data.slot}`,
    link: `/dashboard/requests/${r._id}`,
  });

  res.json({ message: "Pickup schedule confirmed", request: r });
});

// ---------- Record collection + calculate final fee ----------
export const collect = asyncHandler(async (req, res) => {
  const data = collectSchema.parse(req.body);
  const r = await findOwn(req, res);
  if (!r) return;

  if (r.status !== "SCHEDULED") {
    return res.status(400).json({ message: "Collection can only be recorded for scheduled requests" });
  }

  // Every selected category needs exactly one actual weight
  const ids = data.items.map((i) => i.itemId);
  const valid =
    new Set(ids).size === ids.length &&
    ids.length === r.items.length &&
    r.items.every((i) => ids.includes(String(i._id)));
  if (!valid) {
    return res.status(400).json({ message: "Record the actual weight for every selected category" });
  }

  // Final fee: saved unit price x actual weight (never taken from the client)
  const wmap = Object.fromEntries(data.items.map((i) => [i.itemId, i.actualWeight]));
  const newItems = r.items.map((i) => ({ ...i.toObject(), actualWeight: wmap[String(i._id)] }));
  const finalFee = round2(newItems.reduce((s, i) => s + i.actualWeight * i.unitPrice, 0));

  const now = new Date();
  // Status filter makes this atomic: a request can be collected only once
  const updated = await Request.findOneAndUpdate(
    { _id: r._id, operatorId: req.user.id, status: "SCHEDULED" },
    {
      $set: {
        items: newItems,
        collection: { collectedAt: now, proofImage: data.proofImage, notes: data.notes },
        finalFee,
        status: "AWAITING_PAYMENT",
        paymentStatus: "UNPAID",
      },
      $push: {
        timeline: {
          $each: [
            { status: "COLLECTED", note: "Waste collected, actual weights recorded", at: now },
            { status: "AWAITING_PAYMENT", note: `Final fee: ${finalFee} BDT`, at: now },
          ],
        },
      },
    },
    { new: true }
  );
  if (!updated) {
    return res.status(409).json({ message: "Collection was already recorded for this request" });
  }

  await notify(r.customerId, {
    title: "Waste collected",
    message: `Your waste for ${r.requestNumber} was collected`,
    link: `/dashboard/requests/${r._id}`,
  });
  await notify(r.customerId, {
    title: "Payment due",
    message: `Final fee for ${r.requestNumber} is ${finalFee} BDT. Please pay to continue.`,
    link: `/dashboard/requests/${r._id}`,
  });

  res.json({ message: "Collection recorded", finalFee, request: updated });
});