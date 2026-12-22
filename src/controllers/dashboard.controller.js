import Request from "../models/Request.js";
import Payment from "../models/Payment.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { usersCol } from "../utils/common.js";

const TZ = "Asia/Dhaka";
const OFFSET = 6 * 60 * 60 * 1000; // Dhaka = UTC+6
const round2 = (n) => Math.round((n || 0) * 100) / 100;
const month = (field) => ({ $dateToString: { format: "%Y-%m", date: field, timezone: TZ } });
const sum = (field) => ({ $sum: { $ifNull: [field, 0] } });

export const getDashboard = asyncHandler(async (req, res) => {
  const now = new Date(Date.now() + OFFSET);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(y, m - 11 + i, 1)).toISOString().slice(0, 7)
  );
  const from = new Date(Date.UTC(y, m - 11, 1) - OFFSET);

  const [
    customers, operators, statusRows, categoryRows, recycleRows,
    requestRows, wasteRows, revenueRows, totalRevenue, areaRows, centerRows,
  ] = await Promise.all([
    usersCol().countDocuments({ role: "customer" }),
    usersCol().countDocuments({ role: "operator" }),
    Request.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Request.aggregate([
      { $unwind: "$items" },
      { $match: { "items.actualWeight": { $gt: 0 } } },
      { $group: { _id: "$items.categoryName", kg: sum("$items.actualWeight") } },
      { $sort: { kg: -1 } },
    ]),
    Request.aggregate([
      { $unwind: "$items" },
      { $match: { "items.processingStatus": "PROCESSED" } },
      {
        $group: {
          _id: null,
          recycled: sum("$items.recyclableWeight"),
          non: sum("$items.nonRecyclableWeight"),
        },
      },
    ]),
    Request.aggregate([
      { $match: { createdAt: { $gte: from } } },
      { $group: { _id: month("$createdAt"), value: { $sum: 1 } } },
    ]),
    Request.aggregate([
      { $match: { "collection.collectedAt": { $gte: from } } },
      { $unwind: "$items" },
      { $group: { _id: month("$collection.collectedAt"), value: sum("$items.actualWeight") } },
    ]),
    Payment.aggregate([
      { $match: { status: "PAID", paidAt: { $gte: from } } },
      { $group: { _id: month("$paidAt"), value: sum("$amount") } },
    ]),
    Payment.aggregate([
      { $match: { status: "PAID" } },
      { $group: { _id: null, value: sum("$amount") } },
    ]),
    Request.aggregate([
      { $unwind: { path: "$items", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: { area: "$pickup.areaName", city: "$pickup.city" },
          requests: { $addToSet: "$_id" },
          kg: sum("$items.actualWeight"),
        },
      },
      { $project: { requests: { $size: "$requests" }, kg: 1 } },
      { $sort: { requests: -1 } },
    ]),
    Request.aggregate([
      { $unwind: "$items" },
      { $match: { "items.processingStatus": "PROCESSED", "items.recyclingCenter": { $ne: null } } },
      {
        $group: {
          _id: "$items.recyclingCenter",
          name: { $last: "$items.recyclingCenterName" },
          processed: sum("$items.actualWeight"),
          recycled: sum("$items.recyclableWeight"),
          non: sum("$items.nonRecyclableWeight"),
        },
      },
      { $sort: { processed: -1 } },
    ]),
  ]);

  const counts = Object.fromEntries(statusRows.map((x) => [x._id, x.count]));
  const series = (rows) => {
    const map = Object.fromEntries(rows.map((x) => [x._id, x.value]));
    return months.map((key) => ({ month: key, value: round2(map[key]) }));
  };
  const recycled = round2(recycleRows[0]?.recycled);
  const non = round2(recycleRows[0]?.non);

  res.json({
    cards: {
      customers,
      operators,
      requests: statusRows.reduce((s, x) => s + x.count, 0),
      pending: counts.REQUESTED || 0,
      scheduled: counts.SCHEDULED || 0,
      completed: counts.COMPLETED || 0,
      collectedKg: round2(categoryRows.reduce((s, x) => s + x.kg, 0)),
      recycledKg: recycled,
      revenue: round2(totalRevenue[0]?.value),
    },
    monthlyRequests: series(requestRows),
    monthlyWaste: series(wasteRows),
    monthlyRevenue: series(revenueRows),
    categories: categoryRows.map((x) => ({ name: x._id, value: round2(x.kg) })),
    recycling: [
      { name: "Recycled", value: recycled },
      { name: "Non-recycled", value: non },
    ],
    statuses: statusRows.map((x) => ({ name: x._id.replaceAll("_", " "), value: x.count })),
    areas: areaRows.map((x) => ({
      name: `${x._id.area}, ${x._id.city}`,
      requests: x.requests,
      kg: round2(x.kg),
    })),
    centers: centerRows.map((x) => ({
      name: x.name,
      processed: round2(x.processed),
      recycled: round2(x.recycled),
      non: round2(x.non),
    })),
  });
});