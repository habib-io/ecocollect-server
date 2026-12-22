import Payment from "../models/Payment.js";
import Request from "../models/Request.js";
import { stripe } from "../config/stripe.js";
import { notify, notifyAdmins } from "../utils/notify.js";

export const CURRENCY = (process.env.PAYMENT_CURRENCY || "bdt").toLowerCase();
const RATE = Number(process.env.BDT_PER_USD || 120);

// Amount in the smallest currency unit
export const toMinor = (bdt) =>
  CURRENCY === "bdt" ? Math.round(bdt * 100) : Math.round((bdt / RATE) * 100);

/**
 * Verifies a Checkout Session with Stripe (server side) and marks the
 * payment + request as PAID. Safe to call many times (idempotent).
 */
export async function finalizePayment(sessionId) {
  const payment = await Payment.findOne({ sessionId });
  if (!payment) return { status: "NOT_FOUND" };
  if (payment.status === "PAID") return { status: "PAID", payment };

  const session = await stripe.checkout.sessions.retrieve(sessionId);

  if (session.payment_status !== "paid") {
    return { status: session.status === "expired" ? "FAILED" : "PENDING", payment };
  }

  // Verify the transaction details with Stripe's data
  const request = await Request.findById(payment.request);
  const ok =
    request &&
    session.amount_total === toMinor(request.finalFee) &&
    session.currency === payment.currency &&
    session.metadata?.requestId === String(payment.request);
  if (!ok) {
    console.error("Payment verification mismatch for session", sessionId);
    return { status: "MISMATCH", payment };
  }

  const transactionId =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;

  let updated;
  try {
    // Only one caller can flip PENDING/FAILED to PAID
    updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: "PAID" } },
      {
        $set: {
          status: "PAID",
          transactionId,
          paidAt: new Date(),
          method: session.payment_method_types?.[0] || "card",
        },
      },
      { new: true }
    );
  } catch (e) {
    if (e.code === 11000) {
      return { status: "PAID", payment: await Payment.findById(payment._id) };
    }
    throw e;
  }
  if (!updated) return { status: "PAID", payment: await Payment.findById(payment._id) };

  const req = await Request.findOneAndUpdate(
    { _id: payment.request, status: "AWAITING_PAYMENT", paymentStatus: { $ne: "PAID" } },
    {
      $set: { status: "PAID", paymentStatus: "PAID" },
      $push: {
        timeline: { status: "PAID", note: `Payment verified. Transaction ${transactionId}`, at: new Date() },
      },
    },
    { new: true }
  );

  if (req) {
    await notify(req.customerId, {
      title: "Payment completed",
      message: `Payment for ${req.requestNumber} was successful`,
      link: `/dashboard/requests/${req._id}`,
    });
    if (req.operatorId) {
      await notify(req.operatorId, {
        title: "Payment received",
        message: `Request ${req.requestNumber} is paid. You can record recycling now.`,
        link: `/operator/requests/${req._id}`,
      });
    }
    await notifyAdmins({
      title: "Payment received",
      message: `${req.customerName} paid for ${req.requestNumber}`,
      link: `/admin/requests/${req._id}`,
    });
  }

  return { status: "PAID", payment: updated };
}

/** Marks a PENDING payment as failed. A cancelled payment can be retried. */
export async function markFailed(sessionId, reason = "failed") {
  const p = await Payment.findOneAndUpdate(
    { sessionId, status: "PENDING" },
    { $set: { status: "FAILED" } },
    { new: true }
  );
  if (!p) return null;
  await Request.updateOne(
    { _id: p.request, paymentStatus: "PENDING" },
    { $set: { paymentStatus: reason === "cancelled" ? "UNPAID" : "FAILED" } }
  );
  return p;
}