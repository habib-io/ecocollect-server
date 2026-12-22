import { z } from "zod";
import Payment from "../models/Payment.js";
import Request from "../models/Request.js";
import { stripe } from "../config/stripe.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isOid, escapeRegex } from "../utils/common.js";
import { CURRENCY, toMinor, finalizePayment, markFailed } from "../services/payment.service.js";

const bodySchema = z.object({
  requestId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid request"),
});

// ---------- History ----------
export const myPayments = asyncHandler(async (req, res) => {
  const { search = "", status = "", page = 1, limit = 8 } = req.query;
  const q = { customerId: req.user.id };
  if (status) q.status = status;
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    q.$or = [{ requestNumber: rx }, { transactionId: rx }];
  }
  const p = Math.max(1, Number(page));
  const l = Math.min(50, Math.max(1, Number(limit)));
  const [items, total] = await Promise.all([
    Payment.find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l),
    Payment.countDocuments(q),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / l) || 1 });
});

export const getOne = asyncHandler(async (req, res) => {
  if (!isOid(req.params.id)) return res.status(404).json({ message: "Payment not found" });
  const p = await Payment.findById(req.params.id);
  if (!p) return res.status(404).json({ message: "Payment not found" });
  if (req.user.role !== "admin" && p.customerId !== req.user.id) {
    return res.status(404).json({ message: "Payment not found" });
  }
  res.json(p);
});

// ---------- Create Stripe Checkout session ----------
export const checkout = asyncHandler(async (req, res) => {
  const { requestId } = bodySchema.parse(req.body);

  const r = await Request.findOne({ _id: requestId, customerId: req.user.id });
  if (!r) return res.status(404).json({ message: "Request not found" });

  if (r.paymentStatus === "PAID" || (await Payment.exists({ request: r._id, status: "PAID" }))) {
    return res.status(409).json({ message: "This request is already paid" });
  }
  if (r.status !== "AWAITING_PAYMENT" || !r.finalFee) {
    return res.status(400).json({ message: "This request is not ready for payment" });
  }

  // Close older unfinished sessions first (retry flow)
  const pending = await Payment.find({ request: r._id, status: "PENDING" });
  for (const p of pending) {
    const result = await finalizePayment(p.sessionId);
    if (result.status === "PAID") {
      return res.status(409).json({ message: "This request is already paid" });
    }
    try {
      await stripe.checkout.sessions.expire(p.sessionId);
    } catch {
      /* already expired */
    }
    await markFailed(p.sessionId, "superseded");
  }

  const client = process.env.CLIENT_URL;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: r.customerEmail,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: CURRENCY,
          unit_amount: toMinor(r.finalFee), // always from the database
          product_data: {
            name: `Waste collection ${r.requestNumber}`,
            description: `Final collection fee: ${r.finalFee} BDT`,
          },
        },
      },
    ],
    metadata: { requestId: String(r._id), requestNumber: r.requestNumber },
    success_url: `${client}/dashboard/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${client}/dashboard/payment/cancel?request=${r._id}`,
  });

  await Payment.create({
    request: r._id,
    requestNumber: r.requestNumber,
    customerId: req.user.id,
    amount: r.finalFee,
    currency: CURRENCY,
    method: "card",
    sessionId: session.id,
    status: "PENDING",
  });
  await Request.updateOne({ _id: r._id }, { $set: { paymentStatus: "PENDING" } });

  res.json({ url: session.url });
});

// ---------- Success page calls this (server-side verification) ----------
export const verify = asyncHandler(async (req, res) => {
  const sessionId = String(req.query.session_id || "");
  const payment = await Payment.findOne({ sessionId, customerId: req.user.id });
  if (!payment) return res.status(404).json({ message: "Payment not found" });

  const result = await finalizePayment(sessionId);
  res.json({
    status: result.status,
    requestId: payment.request,
    requestNumber: payment.requestNumber,
    amount: payment.amount,
    transactionId: result.payment?.transactionId || null,
  });
});

// ---------- Customer cancelled on the Stripe page ----------
export const cancelPayment = asyncHandler(async (req, res) => {
  const { requestId } = bodySchema.parse(req.body);
  const payment = await Payment.findOne({
    request: requestId,
    customerId: req.user.id,
    status: "PENDING",
  }).sort({ createdAt: -1 });
  if (!payment) return res.json({ status: "NONE" });

  // If it was actually paid, finalize instead of cancelling
  const result = await finalizePayment(payment.sessionId);
  if (result.status === "PAID") return res.json({ status: "PAID" });

  try {
    await stripe.checkout.sessions.expire(payment.sessionId);
  } catch {
    /* already expired */
  }
  await markFailed(payment.sessionId, "cancelled");
  res.json({ status: "CANCELLED" });
});

// ---------- Stripe webhook (raw body, no JWT) ----------
export const webhook = async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(400).send("Webhook secret is not configured");

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);
  } catch (e) {
    return res.status(400).send(`Webhook Error: ${e.message}`);
  }

  try {
    const id = event.data.object.id;
    if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
      await finalizePayment(id);
    } else if (["checkout.session.expired", "checkout.session.async_payment_failed"].includes(event.type)) {
      await markFailed(id, "expired");
    }
  } catch (e) {
    console.error("Webhook processing error:", e.message);
    return res.status(500).send("Webhook processing error");
  }
  res.json({ received: true });
};