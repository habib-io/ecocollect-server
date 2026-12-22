import { z } from "zod";
import Request from "../models/Request.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isOid, toOid, escapeRegex } from "../utils/common.js";
import { notify, notifyAdmins } from "../utils/notify.js";

const schema = z.object({
  recyclableWeight: z.coerce.number().min(0, "Recyclable weight cannot be negative"),
  nonRecyclableWeight: z.coerce.number().min(0, "Non-recyclable weight cannot be negative"),
  recyclingCenter: z
    .string()
    .optional()
    .default("")
    .refine((v) => v === "" || /^[0-9a-fA-F]{24}$/.test(v), "Invalid recycling center"),
  processingNotes: z.string().trim().max(500, "Notes are too long").optional().default(""),
});

async function findOwn(req, res) {
  if (!isOid(req.params.id)) {
    res.status(404).json({ message: "Request not found" });
    return null;
  }
  const r = await Request.findOne({ _id: req.params.id, operatorId: req.user.id });
  if (!r) res.status(404).json({ message: "Request not found" });
  return r;
}

// ---------- Paid requests waiting for recycling (or completed ones) ----------
export const list = asyncHandler(async (req, res) => {
  const { status = "PAID", search = "", page = 1, limit = 5 } = req.query;
  const q = {
    operatorId: req.user.id,
    status: status === "COMPLETED" ? "COMPLETED" : "PAID",
  };
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    q.$or = [{ requestNumber: rx }, { customerName: rx }];
  }

  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [items, total] = await Promise.all([
    Request.find(q)
      .sort({ updatedAt: -1 })
      .skip((p - 1) * l)
      .limit(l)
      .select("requestNumber customerName status items updatedAt"),
    Request.countDocuments(q),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

// ---------- Record recycling for ONE waste category ----------
export const record = asyncHandler(async (req, res) => {
  const data = schema.parse(req.body);
  if (!isOid(req.params.itemId)) return res.status(404).json({ message: "Waste item not found" });

  const r = await findOwn(req, res);
  if (!r) return;

  if (r.status !== "PAID") {
    return res.status(400).json({ message: "Recycling can only be recorded after payment is verified" });
  }
  const item = r.items.id(req.params.itemId);
  if (!item) return res.status(404).json({ message: "Waste item not found" });
  if (item.actualWeight == null) {
    return res.status(400).json({ message: "Actual weight has not been recorded for this item" });
  }
  if (item.processingStatus === "PROCESSED") {
    return res.status(409).json({ message: "This category is already processed" });
  }

  // Recyclable + non-recyclable must equal the collected weight
  const sum = data.recyclableWeight + data.nonRecyclableWeight;
  if (Math.abs(sum - item.actualWeight) > 0.001) {
    return res.status(400).json({
      message: `Recyclable + non-recyclable must equal the collected weight (${item.actualWeight} kg)`,
    });
  }

  // Optional active recycling center
  let center = null;
  if (data.recyclingCenter) {
    center = await RecyclingCenter.findOne({ _id: data.recyclingCenter, isActive: true });
    if (!center) return res.status(400).json({ message: "Selected recycling center is not active" });
  }

  // Filter on PENDING makes this atomic: an item can be processed only once
  const updated = await Request.findOneAndUpdate(
    {
      _id: r._id,
      operatorId: req.user.id,
      status: "PAID",
      items: { $elemMatch: { _id: toOid(req.params.itemId), processingStatus: "PENDING" } },
    },
    {
      $set: {
        "items.$.recyclableWeight": data.recyclableWeight,
        "items.$.nonRecyclableWeight": data.nonRecyclableWeight,
        "items.$.recyclingCenter": center ? center._id : null,
        "items.$.recyclingCenterName": center ? center.name : "",
        "items.$.processingNotes": data.processingNotes,
        "items.$.processingStatus": "PROCESSED",
      },
    },
    { new: true }
  );
  if (!updated) return res.status(409).json({ message: "This category is already processed" });

  res.json({
    message: "Recycling saved",
    allProcessed: updated.items.every((i) => i.processingStatus === "PROCESSED"),
  });
});

// ---------- Mark whole request COMPLETED ----------
export const complete = asyncHandler(async (req, res) => {
  const r = await findOwn(req, res);
  if (!r) return;

  if (r.status !== "PAID") {
    return res.status(400).json({ message: "Only paid requests can be completed" });
  }
  if (!r.items.every((i) => i.processingStatus === "PROCESSED")) {
    return res.status(400).json({ message: "Process all waste categories before completing the request" });
  }

  const updated = await Request.findOneAndUpdate(
    {
      _id: r._id,
      operatorId: req.user.id,
      status: "PAID",
      items: { $not: { $elemMatch: { processingStatus: { $ne: "PROCESSED" } } } },
    },
    {
      $set: { status: "COMPLETED" },
      $push: {
        timeline: {
          status: "COMPLETED",
          note: "Waste sorting and recycling completed",
          at: new Date(),
        },
      },
    },
    { new: true }
  );
  if (!updated) return res.status(409).json({ message: "Request could not be completed" });

  await notify(r.customerId, {
    title: "Recycling completed",
    message: `Your waste from ${r.requestNumber} has been sorted and recycled`,
    link: `/dashboard/requests/${r._id}`,
  });
  await notifyAdmins({
    title: "Request completed",
    message: `Request ${r.requestNumber} is completed`,
    link: `/admin/requests/${r._id}`,
  });

  res.json({ message: "Request completed", request: updated });
});