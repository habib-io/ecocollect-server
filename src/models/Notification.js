import mongoose from "mongoose";
const schema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  title: String, message: String, link: String,
  isRead: { type: Boolean, default: false },
}, { timestamps: true });
export default mongoose.model("Notification", schema);