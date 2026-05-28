import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { Product } from "../models/Product.model.js";
import { Interaction } from "../models/Interaction.model.js";
import { User } from "../models/User.model.js";

const router = Router();

router.post("/", requireAuth, async (req, res, next) => {
  try {
    const { productId, event, rating, metadata } = req.body || {};
    if (!productId || !event) return res.status(400).json({ message: "productId and event are required" });

    const product = await Product.findById(productId).lean();
    if (!product || product.isActive === false) return res.status(404).json({ message: "Product not found" });

    const doc = await Interaction.create({
      userId: req.userId,
      productId,
      event,
      rating: rating ?? null,
      metadata: metadata || {},
      at: new Date(),
    });

    await User.findByIdAndUpdate(req.userId, {
      $push: {
        sessionActivity: {
          $each: [{ productId, event: event === "click" ? "view" : event, at: new Date() }],
          $slice: -200,
        },
        interactionHistory: {
          $each: [{ productId, purchased: event === "purchase", rating: rating ?? undefined, at: new Date() }],
          $slice: -500,
        },
      },
    });

    res.status(201).json({ ok: true, interaction: doc });
  } catch (e) {
    next(e);
  }
});

export default router;

