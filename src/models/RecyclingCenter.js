import mongoose from "mongoose";
const schema = new mongoose.Schema({
  name: { type: String, required: true },
  location: String,
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export default mongoose.model("RecyclingCenter", schema);