import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: "Request", required: true },
    requestNumber: String,
    customerId: { type: String, required: true, index: true },
    amount: Number, // collection fee in BDT
    currency: { type: String, default: "bdt" }, // currency charged on Stripe
    method: { type: String, default: "card" },
    sessionId: { type: String, unique: true, sparse: true },
    transactionId: { type: String, unique: true, sparse: true }, // blocks duplicate transactions
    status: { type: String, enum: ["PENDING", "PAID", "FAILED"], default: "PENDING" },
    paidAt: Date,
  },
  { timestamps: true }
);

// A request can have only ONE successful payment
schema.index({ request: 1 }, { unique: true, partialFilterExpression: { status: "PAID" } });

export default mongoose.model("Payment", schema);