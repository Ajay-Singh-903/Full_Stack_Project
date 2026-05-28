import { Product } from "../models/Product.model.js";
import { User } from "../models/User.model.js";
import { Interaction } from "../models/Interaction.model.js";
import { fetchHybridRecommendations } from "./mlClient.js";
import { recommendLocalHybrid } from "./localHybridRecommender.js";

function jaccard(a, b) {
  const sa = new Set(a || []);
  const sb = new Set(b || []);
  if (sa.size === 0 && sb.size === 0) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter += 1;
  const union = new Set([...sa, ...sb]).size || 1;
  return inter / union;
}

function rerankForSelectedProduct(recommendations, selectedProduct, ecoWeight) {
  if (!selectedProduct) return recommendations;
  return [...recommendations]
    .map((r) => {
      const p = r.product;
      if (!p) return r;
      const sameCategory = p.category && selectedProduct.category && p.category === selectedProduct.category ? 1 : 0;
      const sameBrand = p.brand && selectedProduct.brand && p.brand === selectedProduct.brand ? 1 : 0;
      const tagSim = jaccard(p.tags || [], selectedProduct.tags || []);
      const ecoNorm = Math.max(0, Math.min(1, Number(p.ecoScore || 0) / 100));
      const similarity = 0.6 * sameCategory + 0.2 * sameBrand + 0.2 * tagSim;
      const score = 0.7 * similarity + Number(ecoWeight || 0.35) * ecoNorm;
      return {
        ...r,
        similarity_score: similarity,
        eco_weighted_score: Number(ecoWeight || 0.35) * ecoNorm,
        recommendation_score: score,
        breakdown: {
          ...(r.breakdown || {}),
          selected_product_id: String(selectedProduct._id),
          selected_similarity: similarity,
          formula: "0.7*feature_similarity + ecoWeight*normalizedEcoScore",
        },
      };
    })
    .sort((a, b) => Number(b.recommendation_score || 0) - Number(a.recommendation_score || 0));
}

export async function generateRecommendations({ userId, ecoWeight = 0.35, topK = 12, selectedProductId = null }) {
  const products = await Product.find({ isActive: { $ne: false } }).lean();
  let userDoc = null;

  let userPayload = null;
  if (userId) {
    userDoc = await User.findById(userId).lean();
    if (userDoc) {
      userPayload = {
        user_id: String(userDoc._id),
        interaction_history: (userDoc.interactionHistory || []).map((h) => ({
          product_id: String(h.productId),
          rating: h.rating,
          purchased: h.purchased,
        })),
        session_activity: (userDoc.sessionActivity || []).map((s) => ({
          product_id: s.productId ? String(s.productId) : null,
          event: s.event,
        })),
      };
    }
  }

  const catalog = products.map((p) => ({
    product_id: String(p._id),
    title: p.name,
    name: p.name,
    brand: p.brand || "",
    category: p.category,
    description: p.description || "",
    tags: p.tags || [],
    eco_score: p.ecoScore,
    price: p.price,
  }));

  const recentInteractions = await Interaction.find({}).sort({ at: -1 }).limit(2500).lean();
  const interactions = recentInteractions.map((i) => ({
    user_id: String(i.userId),
    product_id: String(i.productId),
    event: i.event,
    rating: i.rating ?? undefined,
    purchased: i.event === "purchase",
  }));

  let results;
  try {
    results = recommendLocalHybrid({
      catalog,
      user: userPayload,
      eco_weight: Number(ecoWeight),
      top_k: Number(topK),
    });
    if (String(process.env.USE_ML_SERVICE || "").toLowerCase() === "true") {
      results = await fetchHybridRecommendations({
        catalog,
        user: userPayload,
        interactions,
        top_k: Number(topK),
      });
    }
  } catch (err) {
    console.warn("ML fallback:", err.message);
    const fallback = [...products]
      .sort((a, b) => b.ecoScore - a.ecoScore)
      .slice(0, Number(topK))
      .map((p, i) => ({
        product_id: String(p._id),
        similarity_score: 0.4 - i * 0.01,
        hybrid_score: 0.4 - i * 0.01,
        eco_weighted_score: (Number(ecoWeight) || 0.35) * (Number(p.ecoScore || 0) / 100),
        recommendation_score: 0.4 - i * 0.01 + (Number(ecoWeight) || 0.35) * (Number(p.ecoScore || 0) / 100),
        breakdown: { fallback: true },
      }));
    results = { recommendations: fallback };
  }

  const purchasedSet = new Set(
    (userPayload?.interaction_history || []).filter((h) => h.purchased).map((h) => String(h.product_id))
  );
  const cartSet = new Set((userDoc?.cartItems || []).map((c) => String(c.productId)));
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const baseRecommendations = (results.recommendations || [])
    .map((r) => {
      const resolvedId = String(r.product_id || r.productId || "");
      return { ...r, product_id: resolvedId };
    })
    .filter((r) => r.product_id)
    .filter((r) => !purchasedSet.has(String(r.product_id)))
    .filter((r) => !cartSet.has(String(r.product_id)))
    .map((r) => ({
      ...r,
      product: byId.get(r.product_id) || null,
      similarity_score: Number(r.similarity_score ?? r.breakdown?.content_similarity ?? 0),
      eco_weighted_score: Number(r.eco_weighted_score ?? 0),
      recommendation_score: Number(r.recommendation_score ?? r.hybrid_score ?? r.finalScore ?? 0),
    }));

  const selectedProduct = selectedProductId ? byId.get(String(selectedProductId)) || null : null;
  const recommendations = rerankForSelectedProduct(
    selectedProduct
      ? baseRecommendations.filter((r) => String(r.product_id) !== String(selectedProductId))
      : baseRecommendations,
    selectedProduct,
    ecoWeight
  ).slice(0, Number(topK));

  return { recommendations };
}

