import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api.js";
import { useCart } from "../CartContext.jsx";
import { useAuth } from "../AuthContext.jsx";

export default function ProductDetails() {
  const { id } = useParams();
  const { addItem } = useCart();
  const { user } = useAuth();
  const [product, setProduct] = useState(null);
  const [recs, setRecs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr("");
      try {
        const [p, r] = await Promise.all([api(`/api/products/${id}`), api(`/api/recommendations?topK=8&productId=${id}`)]);
        if (cancelled) return;
        setProduct(p);
        setRecs((r?.recommendations || []).filter((x) => x.product && x.product._id !== id).slice(0, 4));
      } catch (e) {
        if (!cancelled) setErr(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!id || !user?.id) return;
    (async () => {
      try {
        await api("/api/interactions", {
          method: "POST",
          body: JSON.stringify({ productId: id, event: "view" }),
        });
        window.dispatchEvent(new CustomEvent("eco:interaction", { detail: { productId: id, event: "view" } }));
      } catch {
        // Non-blocking.
      }
    })();
  }, [id, user?.id]);

  const sustainabilityLabel = useMemo(() => {
    const eco = Number(product?.ecoScore || 0);
    if (eco >= 85) return "Highly Sustainable";
    if (eco >= 70) return "Sustainable Choice";
    return "Standard";
  }, [product?.ecoScore]);

  if (loading) return <p>Loading product...</p>;
  if (err) return <p className="error">{err}</p>;
  if (!product) return <p className="muted">Product not found.</p>;

  return (
    <div className="page">
      <section className="product-layout">
        {product.imageUrl ? (
          <img className="product-image" src={product.imageUrl} alt={product.name} />
        ) : (
          <div className="product-image placeholder" />
        )}
        <div className="product-content">
          <h1>{product.name}</h1>
          <p className="muted">{product.category}</p>
          <p>{product.description || "No description available."}</p>
          <p className="price">${Number(product.price || 0).toFixed(2)}</p>
          <p className="hint">Eco score: {product.ecoScore} · {sustainabilityLabel}</p>
          <button
            className="cta"
            type="button"
            onClick={async () => {
              addItem(product._id, 1);
              window.dispatchEvent(new CustomEvent("eco:cart-updated", { detail: { productId: product._id } }));
              if (!user?.id) return;
              try {
                await api("/api/interactions", {
                  method: "POST",
                  body: JSON.stringify({ productId: product._id, event: "cart_add" }),
                });
                window.dispatchEvent(
                  new CustomEvent("eco:interaction", { detail: { productId: product._id, event: "cart_add" } })
                );
              } catch {
                // Non-blocking.
              }
            }}
          >
            Add to cart
          </button>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Recommended with this product</h2>
          <Link to="/recommendations">See all</Link>
        </div>
        <div className="grid">
          {recs.map((r) => (
            <article key={r.product_id} className="card">
              <h3>{r.product.name}</h3>
              <p className="muted">{r.product.category}</p>
              <p className="price">${Number(r.product.price || 0).toFixed(2)}</p>
              <span className="score-tag">score {Number(r.recommendation_score || r.hybrid_score || 0).toFixed(3)}</span>
              <Link to={`/products/${r.product._id}`}>View details</Link>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

