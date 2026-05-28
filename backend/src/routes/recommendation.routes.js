import { Router } from "express";
import { optionalAuth } from "../middleware/auth.middleware.js";
import { generateRecommendations } from "../services/recommendationService.js";

const router = Router();

router.get("/", optionalAuth, async (req, res, next) => {
  try {
    const data = await generateRecommendations({
      userId: req.userId || null,
      ecoWeight: Number(req.query.ecoWeight || 0.35),
      topK: Number(req.query.topK || 12),
      selectedProductId: req.query.productId ? String(req.query.productId) : null,
    });
    res.json(data);
  } catch (e) {
    next(e);
  }
});

router.get("/:userId", optionalAuth, async (req, res, next) => {
  try {
    const data = await generateRecommendations({
      userId: req.params.userId,
      ecoWeight: Number(req.query.ecoWeight || 0.35),
      topK: Number(req.query.topK || 12),
      selectedProductId: req.query.productId ? String(req.query.productId) : null,
    });
    res.json(data);
  } catch (e) {
    next(e);
  }
});

export default router;
