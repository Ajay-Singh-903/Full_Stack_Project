import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useCart } from "../CartContext.jsx";

export default function Home() {
  const { user } = useAuth();
  const { addItem } = useCart();
  const [recs, setRecs] = useState([]);
  const [products, setProducts] = useState([]);
  const [ecoWeight, setEcoWeight] = useState(0.35);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [recoErr, setRecoErr] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr("");
      setRecoErr("");
      try {
        const [p, r] = await Promise.all([api("/api/products"), api(`/api/recommendations?ecoWeight=${ecoWeight}`)]);
        if (!cancelled) {
          const prod = Array.isArray(p) ? p : [];
          setProducts(prod);
          setRecs(Array.isArray(r?.recommendations) ? r.recommendations : []);
        }
      } catch (e) {
        if (!cancelled) {
          // If recommendations fails, still show catalog and a client-side fallback rec list.
          setRecoErr(e.message);
          try {
            const p = await api("/api/products");
            const prod = Array.isArray(p) ? p : [];
            setProducts(prod);
            const fallback = [...prod]
              .sort((a, b) => (b.ecoScore || 0) - (a.ecoScore || 0))
              .slice(0, 12)
              .map((x, i) => ({
                product_id: x._id,
                hybrid_score: 1 - i * 0.02,
                product: x,
                breakdown: { fallback: true },
              }));
            setRecs(fallback);
          } catch (inner) {
            setErr(inner.message);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ecoWeight]);

  const seed = async () => {
    try {
      await api("/api/products/seed-demo", { method: "POST" });
      window.location.reload();
    } catch (e) {
      setErr(e.message);
    }
  };

  const onAddToCart = async (productId) => {
    addItem(productId, 1);
    window.dispatchEvent(new CustomEvent("eco:cart-updated", { detail: { productId, source: "home" } }));
    setToast("Added to cart");
    window.clearTimeout(window.__ecoToastTimer);
    window.__ecoToastTimer = window.setTimeout(() => setToast(""), 1200);
    if (!user?.id) return;
    try {
      await api("/api/interactions", {
        method: "POST",
        body: JSON.stringify({ productId, event: "cart_add" }),
      });
      window.dispatchEvent(new CustomEvent("eco:interaction", { detail: { productId, event: "cart_add" } }));
    } catch (e) {
      console.debug("interaction log failed", e.message);
    }
  };

  const onViewProduct = async (productId) => {
    if (!user?.id) return;
    try {
      await api("/api/interactions", {
        method: "POST",
        body: JSON.stringify({ productId, event: "view" }),
      });
      window.dispatchEvent(new CustomEvent("eco:interaction", { detail: { productId, event: "view" } }));
    } catch {
      // Non-blocking.
    }
  };

  return (
    <div className="page">
      <section className="hero">
        <div>
          <p className="eyebrow">Eco-aware commerce</p>
          <h1>Recommendations that weigh sustainability.</h1>
          <p className="lede">
            Session signals for new visitors. History + session for returning shoppers.
            Tune how strongly eco-score influences ranking.
          </p>
          <div className="hero-actions">
            <label className="slider-label">
              Eco weight: {Math.round(ecoWeight * 100)}%
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={ecoWeight}
                onChange={(e) => setEcoWeight(Number(e.target.value))}
              />
            </label>
            {user?.email ? (
              <span className="hint">Signed in as {user.email}</span>
            ) : (
              <span className="hint">Sign in to personalize from purchase history.</span>
            )}
          </div>
        </div>
        <div className="hero-card">
          <h3>How it works</h3>
          <ol className="steps">
            <li>Collaborative-style preferences from your interactions</li>
            <li>Content similarity on category, name, and tags (TF‑IDF + cosine)</li>
            <li>Eco-score blended into the hybrid feature space</li>
          </ol>
        </div>
      </section>

      {err && <p className="error">{err}</p>}
      {toast && <p className="success">{toast}</p>}

      <section className="section">
        <div className="section-head">
          <h2>For you</h2>
          {products.length === 0 && (
            <button type="button" className="secondary" onClick={seed}>
              Load demo products
            </button>
          )}
        </div>
        {recoErr && <p className="hint">Recommendations fallback: {recoErr}</p>}
        {loading ? (
          <div className="grid">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton-card" />
            ))}
          </div>
        ) : (
          <div className="grid">
            {recs.map((r) =>
              r.product ? (
                <article key={r.product_id} className="card">
                  {r.product.imageUrl ? (
                    <img className="card-img" src={r.product.imageUrl} alt={r.product.name} loading="lazy" />
                  ) : (
                    <div className="card-img placeholder" aria-hidden />
                  )}
                  <div className="card-top">
                    <span className={`eco-badge ${r.product.ecoScore >= 80 ? "high" : ""}`}>
                      Eco {r.product.ecoScore}
                    </span>
                    <span className="score-tag">score {Number(r.recommendation_score || r.hybrid_score || 0).toFixed(3)}</span>
                  </div>
                  <h3>
                    <Link to={`/products/${r.product._id}`}>{r.product.name}</Link>
                  </h3>
                  <p className="muted">{r.product.category}</p>
                  <p className="price">${r.product.price?.toFixed(2)}</p>
                  <p className="hint">{r.product.ecoScore >= 85 ? "Green Champion" : "Eco Choice"}</p>
                  <div className="card-actions">
                    <button
                      type="button"
                      className="cta ghost"
                      onClick={() => onAddToCart(r.product_id || r.product?._id)}
                    >
                      Add to cart
                    </button>
                    <Link className="linkish" to="/cart">
                      View cart
                    </Link>
                    <Link
                      className="linkish"
                      to={`/products/${r.product._id}`}
                      onClick={() => onViewProduct(r.product._id)}
                    >
                      Open
                    </Link>
                  </div>
                </article>
              ) : null
            )}
          </div>
        )}
      </section>

      <section className="section">
        <h2>Catalog</h2>
        <div className="grid">
          {products.map((p) => (
            <article key={p._id} className="card subtle">
              {p.imageUrl ? (
                <img className="card-img" src={p.imageUrl} alt={p.name} loading="lazy" />
              ) : (
                <div className="card-img placeholder" aria-hidden />
              )}
              <div className="card-top">
                <span className={`eco-badge ${p.ecoScore >= 80 ? "high" : ""}`}>Eco {p.ecoScore}</span>
              </div>
              <h3>
                <Link to={`/products/${p._id}`} onClick={() => onViewProduct(p._id)}>
                  {p.name}
                </Link>
              </h3>
              <p className="muted">{p.category}</p>
              <p className="price">${p.price?.toFixed(2)}</p>
              <p className="hint">{p.ecoScore >= 85 ? "Green Champion" : "Eco Choice"}</p>
              <div className="card-actions">
                <button type="button" className="cta ghost" onClick={() => onAddToCart(p._id)}>
                  Add to cart
                </button>
                <Link className="linkish" to="/cart">
                  View cart
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
