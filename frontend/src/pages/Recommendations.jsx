import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useCart } from "../CartContext.jsx";

export default function Recommendations() {
  const { user } = useAuth();
  const { addItem } = useCart();
  const [recs, setRecs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr("");
      try {
        const path = user?.id ? `/api/recommendations/${user.id}?topK=24` : "/api/recommendations?topK=24";
        const data = await api(path);
        if (!cancelled) setRecs(Array.isArray(data?.recommendations) ? data.recommendations : []);
      } catch (e) {
        if (!cancelled) setErr(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshTick, user?.id]);

  useEffect(() => {
    const onRealtimeSignal = () => setRefreshTick((x) => x + 1);
    window.addEventListener("eco:interaction", onRealtimeSignal);
    window.addEventListener("eco:cart-updated", onRealtimeSignal);
    // Soft polling fallback for cross-tab updates.
    const t = window.setInterval(() => setRefreshTick((x) => x + 1), 15000);
    return () => {
      window.removeEventListener("eco:interaction", onRealtimeSignal);
      window.removeEventListener("eco:cart-updated", onRealtimeSignal);
      window.clearInterval(t);
    };
  }, []);

  const onAddRecommended = async (id) => {
    addItem(id, 1);
    window.dispatchEvent(new CustomEvent("eco:cart-updated", { detail: { productId: id, source: "recommendations" } }));
    if (!user?.id) return;
    try {
      await api("/api/interactions", {
        method: "POST",
        body: JSON.stringify({ productId: id, event: "cart_add" }),
      });
      window.dispatchEvent(new CustomEvent("eco:interaction", { detail: { productId: id, event: "cart_add" } }));
    } catch {
      // Non-blocking signal.
    }
  };

  return (
    <div className="page">
      <section className="section">
        <div className="section-head">
          <h1>Recommendations</h1>
          <Link to="/">Back to Discover</Link>
        </div>

        {loading && <p>Loading recommendations...</p>}
        {err && <p className="error">{err}</p>}
        {!loading && !err && recs.length === 0 && <p className="muted">No recommendations available yet.</p>}

        <div className="grid">
          {recs.map((r) =>
            r.product ? (
              <article key={r.product_id || r.productId} className="card">
                {r.product.imageUrl ? (
                  <img className="card-img" src={r.product.imageUrl} alt={r.product.name} loading="lazy" />
                ) : (
                  <div className="card-img placeholder" />
                )}
                <h3>{r.product.name}</h3>
                <p className="muted">{r.product.category}</p>
                <p className="price">${Number(r.product.price || 0).toFixed(2)}</p>
                <p className="hint">
                  Eco {r.product.ecoScore} · Similarity {Number(r.similarity_score || 0).toFixed(3)} · Score{" "}
                  {Number(r.recommendation_score || r.hybrid_score || 0).toFixed(3)}
                </p>
                <p className="hint">
                  <span className="eco-badge high">Recommended for you</span> Match{" "}
                  {Math.min(99, Math.max(1, Math.round(Number(r.recommendation_score || r.hybrid_score || 0) * 100)))}
                  %
                </p>
                <div className="card-actions">
                  <button
                    type="button"
                    className="cta ghost"
                    onClick={() => onAddRecommended(r.product_id || r.productId || r.product?._id)}
                  >
                    Add to cart
                  </button>
                  <Link to={`/products/${r.product_id || r.productId || r.product?._id}`}>View details</Link>
                </div>
              </article>
            ) : null
          )}
        </div>
      </section>
    </div>
  );
}

