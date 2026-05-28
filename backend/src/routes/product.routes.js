import { Router } from "express";
import { Product } from "../models/Product.model.js";
import { optionalAuth } from "../middleware/auth.middleware.js";
import { User } from "../models/User.model.js";
import { DEMO_PRODUCTS } from "../data/demoProducts.js";

const router = Router();

router.get("/", optionalAuth, async (req, res, next) => {
  try {
    const { category, q, minEco, sort } = req.query;
    // Treat legacy docs with missing isActive as active.
    const filter = { isActive: { $ne: false } };
    if (category) filter.category = category;
    if (minEco != null && minEco !== "") filter.ecoScore = { $gte: Number(minEco) };
    if (q) {
      filter.$or = [
        { name: new RegExp(String(q), "i") },
        { tags: new RegExp(String(q), "i") },
        { description: new RegExp(String(q), "i") },
      ];
    }
    let sortSpec = { createdAt: -1 };
    if (sort === "eco") sortSpec = { ecoScore: -1, createdAt: -1 };
    if (sort === "price_asc") sortSpec = { price: 1 };
    if (sort === "price_desc") sortSpec = { price: -1 };
    const products = await Product.find(filter).sort(sortSpec).limit(100).lean();
    res.json(products);
  } catch (e) {
    next(e);
  }
});

router.get("/:id", optionalAuth, async (req, res, next) => {
  try {
    const p = await Product.findById(req.params.id).lean();
    if (!p || p.isActive === false) {
      return res.status(404).json({ message: "Product not found" });
    }
    if (req.userId) {
      await User.findByIdAndUpdate(req.userId, {
        $push: {
          sessionActivity: {
            $each: [{ productId: p._id, event: "view", at: new Date() }],
            $slice: -200,
          },
        },
      });
    }
    res.json(p);
  } catch (e) {
    next(e);
  }
});

/** Seed helper for development — remove or protect in production */
router.post("/seed-demo", async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === "production") {
      return res.status(403).json({ message: "Disabled" });
    }
    const existing = await Product.find({ name: { $in: DEMO_PRODUCTS.map((p) => p.name) } })
      .select({ name: 1 })
      .lean();
    const existingNames = new Set(existing.map((x) => x.name));
    const missing = DEMO_PRODUCTS.filter((p) => !existingNames.has(p.name));
    if (missing.length === 0) {
      const count = await Product.countDocuments();
      return res.json({ message: "Demo products already seeded", count });
    }
    await Product.insertMany(missing);
    const count = await Product.countDocuments();
    res.status(201).json({ inserted: missing.length, total: count });
  } catch (e) {
    next(e);
  }
});

export default router;
