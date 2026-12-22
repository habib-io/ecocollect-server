import { z } from "zod";
import Request from "../models/Request.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { usersCol, toOid, isOid, escapeRegex } from "../utils/common.js";
import { notify } from "../utils/notify.js";

const operatorSchema = z.object({
  operatorId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Select an operator"),
});
const rejectSchema = z.object({
  reason: z.string().trim().min(5, "Enter a rejection reason (min 5 characters)"),
});

const BEFORE_COLLECTION = ["REQUESTED", "APPROVED", "SCHEDULED"];

// Active operator or null
async function findOperator(id) {
  return usersCol().findOne({ _id: toOid(id), role: "operator", isActive: { $ne: false } });
}

async function findRequest(id, res) {
  if (!isOid(id)) {
    res.status(404).json({ message: "Request not found" });
    return null;
  }
  const r = await Request.findById(id);
  if (!r) res.status(404).json({ message: "Request not found" });
  return r;
}

// ---------- List: search, filter, pagination ----------
export const list = asyncHandler(async (req, res) => {
  const { search = "", status = "", paymentStatus = "", sort = "newest", page = 1, limit = 10 } = req.query;
  const q = {};
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    q.$or = [{ requestNumber: rx }, { customerName: rx }];
  }
  if (status) q.status = status;
  if (paymentStatus) q.paymentStatus = paymentStatus;

  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [items, total] = await Promise.all([
    Request.find(q)
      .sort({ createdAt: sort === "oldest" ? 1 : -1 })
      .skip((p - 1) * l)
      .limit(l)
      .select(
        "requestNumber customerName status paymentStatus estimatedFee finalFee operatorName pickup.areaName pickup.city createdAt items.categoryName"
      ),
    Request.countDocuments(q),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

// ---------- Approve + assign operator ----------
export const approve = asyncHandler(async (req, res) => {
  const { operatorId } = operatorSchema.parse(req.body);
  const r = await findRequest(req.params.id, res);
  if (!r) return;

  if (r.status !== "REQUESTED") {
    return res.status(400).json({ message: "Only requests with status REQUESTED can be approved" });
  }
  const op = await findOperator(operatorId);
  if (!op) return res.status(400).json({ message: "Selected operator is not active" });

  r.operatorId = String(op._id);
  r.operatorName = op.name;
  r.status = "APPROVED";
  r.timeline.push({ status: "APPROVED", note: `Approved and assigned to ${op.name}` });
  await r.save();

  await notify(r.customerId, {
    title: "Request approved",
    message: `Your request ${r.requestNumber} was approved and assigned to ${op.name}`,
    link: `/dashboard/requests/${r._id}`,
  });
  await notify(op._id, {
    title: "New request assigned",
    message: `Request ${r.requestNumber} was assigned to you`,
    link: `/operator/requests/${r._id}`,
  });

  res.json({ message: "Request approved", request: r });
});

// ---------- Reassign operator (before collection) ----------
export const reassign = asyncHandler(async (req, res) => {
  const { operatorId } = operatorSchema.parse(req.body);
  const r = await findRequest(req.params.id, res);
  if (!r) return;

  if (!["APPROVED", "SCHEDULED"].includes(r.status)) {
    return res.status(400).json({ message: "Operator can be reassigned only before collection starts" });
  }
  if (r.operatorId === operatorId) {
    return res.status(400).json({ message: "This operator is already assigned" });
  }
  const op = await findOperator(operatorId);
  if (!op) return res.status(400).json({ message: "Selected operator is not active" });

  const oldOperatorId = r.operatorId;
  r.operatorId = String(op._id);
  r.operatorName = op.name;
  r.status = "APPROVED"; // new operator must confirm the schedule again
  r.schedule = undefined;
  r.timeline.push({ status: "APPROVED", note: `Reassigned to ${op.name}` });
  await r.save();

  if (oldOperatorId) {
    await notify(oldOperatorId, {
      title: "Request reassigned",
      message: `Request ${r.requestNumber} was reassigned to another operator`,
      link: "/operator/requests",
    });
  }
  await notify(op._id, {
    title: "New request assigned",
    message: `Request ${r.requestNumber} was assigned to you`,
    link: `/operator/requests/${r._id}`,
  });
  await notify(r.customerId, {
    title: "Operator changed",
    message: `Request ${r.requestNumber} is now assigned to ${op.name}`,
    link: `/dashboard/requests/${r._id}`,
  });

  res.json({ message: "Operator reassigned", request: r });
});

// ---------- Reject (before collection) ----------
export const reject = asyncHandler(async (req, res) => {
  const { reason } = rejectSchema.parse(req.body);
  const r = await findRequest(req.params.id, res);
  if (!r) return;

  if (!BEFORE_COLLECTION.includes(r.status)) {
    return res.status(400).json({ message: "A request cannot be rejected after collection starts" });
  }

  r.status = "REJECTED";
  r.rejectionReason = reason;
  r.timeline.push({ status: "REJECTED", note: reason });
  await r.save();

  await notify(r.customerId, {
    title: "Request rejected",
    message: `Your request ${r.requestNumber} was rejected: ${reason}`,
    link: `/dashboard/requests/${r._id}`,
  });
  if (r.operatorId) {
    await notify(r.operatorId, {
      title: "Request rejected",
      message: `Request ${r.requestNumber} was rejected by admin`,
      link: "/operator/requests",
    });
  }

  res.json({ message: "Request rejected", request: r });
});