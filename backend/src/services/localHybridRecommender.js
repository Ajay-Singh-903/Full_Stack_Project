function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .match(/[a-z0-9]+/g) || [];
}

function l2NormalizeSparse(v) {
  let ss = 0;
  for (const k in v) ss += v[k] * v[k];
  const n = Math.sqrt(ss);
  if (!n || n < 1e-12) return v;
  for (const k in v) v[k] /= n;
  return v;
}

function cosineSparse(a, b) {
  if (!a || !b) return 0;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length > bKeys.length) [a, b] = [b, a];
  let dot = 0;
  for (const k in a) dot += a[k] * (b[k] || 0);
  return dot;
}

function buildTfidf(catalog, maxFeatures = 256) {
  const docs = catalog.map((p) =>
    tokenize(`${p.category || ""} ${p.brand || ""} ${p.name || ""} ${p.description || ""} ${(p.tags || []).join(" ")}`)
  );
  const n = docs.length;
  if (!n) return { vecs: [], vocab: [] };

  const df = Object.create(null);
  for (const toks of docs) {
    const seen = new Set(toks);
    for (const t of seen) df[t] = (df[t] || 0) + 1;
  }

  const vocab = Object.entries(df)
    .sort((a, b) => (b[1] - a[1] !== 0 ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .slice(0, maxFeatures)
    .map(([t]) => t);
  const vocabSet = new Set(vocab);

  const idf = Object.create(null);
  for (const t of vocab) idf[t] = Math.log((n + 1) / ((df[t] || 0) + 1)) + 1;

  const vecs = docs.map((toks) => {
    const tf = Object.create(null);
    for (const t of toks) if (vocabSet.has(t)) tf[t] = (tf[t] || 0) + 1;
    const v = Object.create(null);
    for (const t in tf) v[t] = tf[t] * idf[t];
    return l2NormalizeSparse(v);
  });

  return { vecs, vocab };
}

function userPrefVector(catalogIds, history, session, contentVecs) {
  const idToIdx = new Map(catalogIds.map((id, i) => [id, i]));

  // BUILD HISTORY PREFERENCES (long-term patterns)
  const historyWeights = new Map();
  for (const h of history || []) {
    if (!h?.product_id || !idToIdx.has(h.product_id)) continue;
    let w = 0.5;
    if (h.purchased) w += 2.0;
    if (h.rating != null) w += Number(h.rating) / 5;
    historyWeights.set(h.product_id, (historyWeights.get(h.product_id) || 0) + w);
  }

  let historyPref = null;
  if (historyWeights.size > 0) {
    historyPref = Object.create(null);
    for (const [pid, w] of historyWeights.entries()) {
      const idx = idToIdx.get(pid);
      const v = contentVecs[idx] || {};
      for (const t in v) historyPref[t] = (historyPref[t] || 0) + w * v[t];
    }
    historyPref = l2NormalizeSparse(historyPref);
  }

  // BUILD SESSION PREFERENCES (current behavior - MORE IMPORTANT)
  const sessionWeights = new Map();
  const evW = { view: 1.0, search: 1.5, cart_add: 2.5, purchase: 3.0 };
  for (const s of session || []) {
    if (!s?.product_id || !idToIdx.has(s.product_id)) continue;
    sessionWeights.set(s.product_id, (sessionWeights.get(s.product_id) || 0) + (evW[s.event] || 0.5));
  }

  let sessionPref = null;
  if (sessionWeights.size > 0) {
    sessionPref = Object.create(null);
    for (const [pid, w] of sessionWeights.entries()) {
      const idx = idToIdx.get(pid);
      const v = contentVecs[idx] || {};
      for (const t in v) sessionPref[t] = (sessionPref[t] || 0) + w * v[t];
    }
    sessionPref = l2NormalizeSparse(sessionPref);
  }

  return { historyPref, sessionPref };
}

export function recommendLocalHybrid({ catalog, user, eco_weight = 0.35, top_k = 12 }) {
  const ids = catalog.map((p) => p.product_id);
  const idToProduct = new Map(catalog.map((p) => [p.product_id, p]));

  const ecoRaw = catalog.map((p) => Number(p.eco_score || 0));
  const ecoMax = Math.max(...ecoRaw, 0);
  const ecoN = ecoRaw.map((e) => (ecoMax > 1e-9 ? e / ecoMax : 1 / Math.max(catalog.length, 1)));
  const ecoMean = ecoN.reduce((s, x) => s + x, 0) / Math.max(ecoN.length, 1);

  const wEco = Math.max(0, Math.min(1, Number(eco_weight)));
  const { vecs: content, vocab } = buildTfidf(catalog, 256);

  const similarity = new Array(catalog.length).fill(0);
  const categoryVotes = new Map();
  
  if (user) {
    const { historyPref, sessionPref } = userPrefVector(ids, user.interaction_history, user.session_activity, content);
    
    // Personalized similarity from session/history
    if (sessionPref) {
      for (let i = 0; i < catalog.length; i++) similarity[i] += 0.65 * cosineSparse(sessionPref, content[i]);
      for (const s of user.session_activity || []) {
        const p = idToProduct.get(s.product_id);
        if (!p?.category) continue;
        categoryVotes.set(p.category, (categoryVotes.get(p.category) || 0) + 1.2);
      }
    }
    if (historyPref) {
      for (let i = 0; i < catalog.length; i++) similarity[i] += 0.35 * cosineSparse(historyPref, content[i]);
      for (const h of user.interaction_history || []) {
        const p = idToProduct.get(h.product_id);
        if (!p?.category) continue;
        categoryVotes.set(p.category, (categoryVotes.get(p.category) || 0) + (h.purchased ? 1.5 : 0.8));
      }
    }
  }
  // Cold-start fallback similarity from global centroid
  const meanContent = Object.create(null);
  for (const v of content) for (const t in v) meanContent[t] = (meanContent[t] || 0) + v[t];
  for (const t in meanContent) meanContent[t] /= Math.max(content.length, 1);
  l2NormalizeSparse(meanContent);
  for (let i = 0; i < catalog.length; i++) {
    if (similarity[i] <= 0) similarity[i] = cosineSparse(content[i], meanContent);
  }

  // Diversity penalty: reduce already-added/purchased items only.
  const seen = new Set();
  const preferredCategories = new Set(
    [...categoryVotes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k)
  );
  if (user) {
    for (const h of user.interaction_history || []) if (h?.product_id && h.purchased) seen.add(h.product_id);
    for (const s of user.session_activity || []) if (s?.product_id && s.event === "cart_add") seen.add(s.product_id);
    for (let i = 0; i < ids.length; i++) {
      if (seen.has(ids[i])) similarity[i] *= 0.6;
      const itemCat = catalog[i]?.category;
      if (preferredCategories.size > 0 && itemCat && !preferredCategories.has(itemCat)) similarity[i] *= 0.55;
    }
  }

  // Final formula requested by product requirements.
  const scores = similarity.map((sim, i) => 0.7 * sim + wEco * ecoN[i]);

  const order = scores
    .map((s, i) => ({ i, s }))
    .sort((a, b) => b.s - a.s)
    .slice(0, Math.max(1, Math.min(Number(top_k) || 12, 50)));

  return {
    recommendations: order.map(({ i }) => ({
      product_id: ids[i],
      hybrid_score: Number(scores[i]),
      similarity_score: Number(similarity[i]),
      eco_weighted_score: Number(wEco * ecoN[i]),
      recommendation_score: Number(scores[i]),
      breakdown: {
        eco_score: Number(catalog[i]?.eco_score ?? 0),
        eco_weight_used: wEco,
        engine: "local-js",
        vocab_size: vocab.length,
        content_similarity: Number(similarity[i]),
        final_formula: "0.7*similarity + ecoWeight*normalizedEcoScore",
      },
    })),
  };
}

