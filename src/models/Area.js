import mongoose from "mongoose";
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  city: { type: String, required: true },
  description: String,
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export default mongoose.model("Area", schema);