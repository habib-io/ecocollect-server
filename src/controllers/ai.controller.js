import { GoogleGenerativeAI } from "@google/generative-ai";
import { z } from "zod";
import Category from "../models/Category.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const schema = z.object({
  messages: z
    .array(z.object({
      role: z.string().refine((v) => ["user", "model"].includes(v), "Invalid role"),
      text: z.string().trim().min(1, "Message is empty").max(2000, "Message is too long"),
    }))
    .min(1, "Message is empty")
    .max(20, "Too many messages"),
});

const hits = new Map(); // simple rate limit: 10 messages per minute per IP

export const chat = asyncHandler(async (req, res) => {
  const { messages } = schema.parse(req.body);
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= 10) return res.status(429).json({ message: "Too many messages. Wait a minute." });
  hits.set(req.ip, [...recent, now]);

  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ message: "AI assistant is not configured" });

  const cats = await Category.find({ isActive: true }).select("name examples pricePerKg");
  const list = cats
    .map((c) => `${c.name} (${c.pricePerKg} BDT/kg; e.g. ${c.examples.join(", ")})`)
    .join("\n");

  const systemInstruction = `You are the EcoCollect assistant. Help only with waste sorting, recycling and using this platform.
Accepted categories:
${list}
Request process: register or log in, Request Pickup, admin approves and assigns an operator, operator schedules and collects, customer pays the final fee (actual weight x price per kg), waste is recycled.
Requests can be cancelled before collection.
Never invent platform data, payments, request status or statistics. For personal data, tell the user to check the dashboard. Keep answers short.`;

  let history = messages.slice(-10);
  while (history.length && history[0].role !== "user") history = history.slice(1);
  if (!history.length) return res.status(400).json({ message: "Message is empty" });

  try {
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      systemInstruction,
    });
    const result = await model.generateContent({
      contents: history.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    });
    res.json({ reply: result.response.text() });
  } catch (e) {
    console.error("Gemini error:", e.message);
    res.status(502).json({ message: "AI assistant is unavailable right now" });
  }
});