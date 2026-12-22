import "dotenv/config";
import express from "express";
import cors from "cors";
import { connectDB } from "./src/config/db.js";
import uploadRoutes from "./src/routes/upload.routes.js";
import categoryRoutes from "./src/routes/category.routes.js";
import areaRoutes from "./src/routes/area.routes.js";
import centerRoutes from "./src/routes/center.routes.js";
import operatorRoutes from "./src/routes/operator.routes.js";
import requestRoutes from "./src/routes/request.routes.js";
import adminRequestRoutes from "./src/routes/adminRequest.routes.js";
import operatorRequestRoutes from "./src/routes/operatorRequest.routes.js";
import paymentRoutes from "./src/routes/payment.routes.js";
import profileRoutes from "./src/routes/profile.routes.js";
import dashboardRoutes from "./src/routes/dashboard.routes.js";
import aiRoutes from "./src/routes/ai.routes.js";
import notificationRoutes from "./src/routes/notification.routes.js";
import { webhook } from "./src/controllers/payment.controller.js";

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use((req, res, next) => connectDB().then(() => next()).catch(next));

// Stripe webhook needs the RAW body, so it must come before express.json()
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), webhook);
app.use(express.json());

app.get("/", (req, res) => res.send("EcoCollect API running"));

app.use("/api/upload", uploadRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/areas", areaRoutes);
app.use("/api/recycling-centers", centerRoutes);
app.use("/api/operators", operatorRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/admin/requests", adminRequestRoutes);
app.use("/api/admin/dashboard", dashboardRoutes);
app.use("/api/operator/requests", operatorRequestRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/notifications", notificationRoutes);

app.use((req, res) => res.status(404).json({ message: "Route not found" }));

app.use((err, req, res, next) => {
  if (err.name === "ZodError") {
    return res.status(400).json({ message: err.issues[0]?.message || "Validation error" });
  }
  if (err.name === "MulterError") {
    const msg = err.code === "LIMIT_FILE_SIZE" ? "Image must be under 5MB" : err.message;
    return res.status(400).json({ message: msg });
  }
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || "Server error" });
});

if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log("Server on " + PORT));
}

export default app;