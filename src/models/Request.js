import mongoose from "mongoose";

const itemSchema = new mongoose.Schema(
  {
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
    categoryName: String, // snapshot
    unitPrice: { type: Number, required: true }, // saved price snapshot
    estimatedWeight: { type: Number, required: true, min: 0.1 },
    description: String,
    image: String,
    actualWeight: { type: Number, default: null },
    recyclableWeight: { type: Number, default: 0 },
    nonRecyclableWeight: { type: Number, default: 0 },
    recyclingCenter: { type: mongoose.Schema.Types.ObjectId, ref: "RecyclingCenter", default: null },
    recyclingCenterName: { type: String, default: "" }, // snapshot
    processingNotes: String,
    processingStatus: { type: String, enum: ["PENDING", "PROCESSED"], default: "PENDING" },
  },
  { _id: true }
);

const timelineSchema = new mongoose.Schema(
  {
    status: String,
    note: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    requestNumber: { type: String, unique: true },
    customerId: { type: String, required: true, index: true }, // Better Auth user id (string)
    customerName: String,
    customerEmail: String,
    customerPhone: String,
    items: [itemSchema],
    pickup: {
      address: String,
      area: { type: mongoose.Schema.Types.ObjectId, ref: "Area" },
      areaName: String,
      city: String,
      preferredDate: Date,
      preferredSlot: String,
      instructions: String,
    },
    operatorId: { type: String, default: null, index: true },
    operatorName: String,
    schedule: { date: Date, slot: String },
    collection: { collectedAt: Date, proofImage: String, notes: String },
    estimatedFee: Number,
    finalFee: { type: Number, default: null },
    rejectionReason: String,
    status: {
      type: String,
      enum: [
        "REQUESTED",
        "APPROVED",
        "REJECTED",
        "SCHEDULED",
        "COLLECTED",
        "AWAITING_PAYMENT",
        "PAID",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "REQUESTED",
      index: true,
    },
    paymentStatus: { type: String, enum: ["UNPAID", "PENDING", "PAID", "FAILED"], default: "UNPAID" },
    timeline: [timelineSchema],
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

// Unique request number (no "next" callback: new Mongoose versions don't need it)
schema.pre("save", function () {
  if (!this.requestNumber) {
    this.requestNumber =
      "WR-" + Date.now().toString().slice(-8) + Math.floor(100 + Math.random() * 900);
  }
});

export default mongoose.model("Request", schema);