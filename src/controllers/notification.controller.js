import Notification from "../models/Notification.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isOid } from "../utils/common.js";

export const list = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const [items, unread] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).limit(20),
    Notification.countDocuments({ userId, isRead: false }),
  ]);
  res.json({ items, unread });
});

export const readOne = asyncHandler(async (req, res) => {
  if (!isOid(req.params.id)) return res.status(404).json({ message: "Notification not found" });
  await Notification.updateOne({ _id: req.params.id, userId: req.user.id }, { $set: { isRead: true } });
  res.json({ ok: true });
});

export const readAll = asyncHandler(async (req, res) => {
  await Notification.updateMany({ userId: req.user.id, isRead: false }, { $set: { isRead: true } });
  res.json({ ok: true });
});