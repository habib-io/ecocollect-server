import mongoose from "mongoose";

export const usersCol = () => mongoose.connection.db.collection("user");
export const toOid = (id) => new mongoose.Types.ObjectId(id);
export const isOid = (id) => /^[0-9a-fA-F]{24}$/.test(String(id));
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");