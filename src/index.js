import "dotenv/config";
import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.js";
import productRoutes from "./routes/products.js";
import paymentRoutes from "./routes/payments.js";
import commentRoutes from "./routes/comments.js";

const app = express();
app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

app.get("/", (_, res) => res.json({ status: "ok" }));
app.use("/auth", authRoutes);
app.use("/products", productRoutes);
app.use("/payments", paymentRoutes);
app.use("/", commentRoutes);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || "Something went wrong" });
});

app.listen(process.env.PORT || 5000, () => console.log("API running"));
