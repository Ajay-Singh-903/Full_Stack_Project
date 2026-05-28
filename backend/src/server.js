import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import session from "express-session";
import MongoStore from "connect-mongo";
import { connectDb } from "./config/db.js";
import authRoutes from "./routes/auth.routes.js";
import productRoutes from "./routes/product.routes.js";
import orderRoutes from "./routes/order.routes.js";
import recommendationRoutes from "./routes/recommendation.routes.js";
import feedbackRoutes from "./routes/feedback.routes.js";
import cartRoutes from "./routes/cart.routes.js";
import interactionRoutes from "./routes/interaction.routes.js";
import { Product } from "./models/Product.model.js";
import { DEMO_PRODUCTS } from "./data/demoProducts.js";

const app = express();
const port = process.env.PORT || 5000;

await connectDb();

// Auto-seed demo catalog in development so the app is runnable out-of-the-box.
if (process.env.NODE_ENV !== "production" && String(process.env.AUTO_SEED_DEMO || "true").toLowerCase() === "true") {
  try {
    const count = await Product.countDocuments();
    if (count === 0) {
      await Product.insertMany(DEMO_PRODUCTS);
    } else {
    }
  } catch (e) {
  }
}

app.use(
  cors({
    origin: (origin, cb) => {
      // Allow same-origin / curl / server-side requests
      if (!origin) return cb(null, true);

      // In production, respect explicit allowlist only.
      if (process.env.NODE_ENV === "production") {
        const allowed = process.env.FRONTEND_URL;
        return cb(null, Boolean(allowed && origin === allowed));
      }

      const allowed = new Set(
        String(process.env.FRONTEND_URL || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
      // Vite dev server may auto-increment ports when 5173 is taken.
      const isViteLocal = /^http:\/\/localhost:517\d$/.test(origin);
      if (isViteLocal || allowed.has(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
  })
);
app.use(express.json());
app.use((req, _res, next) => {
  console.log(`[api] ${req.method} ${req.originalUrl}`);
  next();
});
app.use(cookieParser());
app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev-session-secret",
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      mongoUrl: process.env.MONGODB_URI,
      ttl: 14 * 24 * 60 * 60,
    }),
    cookie: {
      httpOnly: true,
      maxAge: 14 * 24 * 60 * 60 * 1000,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    },
  })
);

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/interactions", interactionRoutes);

// Aliases without /api for compatibility with requested contract.
app.use("/products", productRoutes);
app.use("/cart", cartRoutes);
app.use("/interactions", interactionRoutes);
app.use("/recommendations", recommendationRoutes);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "backend" });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || "Server error" });
});

app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
