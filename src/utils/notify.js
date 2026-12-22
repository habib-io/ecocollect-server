import Notification from "../models/Notification.js";
import { usersCol } from "./common.js";

export async function notify(userId, { title, message, link = "" }) {
  try {
    if (userId) await Notification.create({ userId: String(userId), title, message, link });
  } catch (e) {
    console.error("notify failed:", e.message);
  }
}

export async function notifyAdmins(data) {
  try {
    const admins = await usersCol().find({ role: "admin" }).project({ _id: 1 }).toArray();
    await Promise.all(admins.map((a) => notify(a._id, data)));
  } catch (e) {
    console.error("notifyAdmins failed:", e.message);
  }
}