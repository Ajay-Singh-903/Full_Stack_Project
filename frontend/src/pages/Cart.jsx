import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../AuthContext.jsx";
import { useCart } from "../CartContext.jsx";

export default function Cart() {
  const { user, refresh } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { lines: cartLines, setQuantity, addItem, removeItem, clear, replace, count } = useCart();
  const [detailsById, setDetailsById] = useState({});
  const [recovering, setRecovering] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [useEcoPoints, setUseEcoPoints] = useState(true);
  const [redeemPoints, setRedeemPoints] = useState(0);
  const addParamHandled = useRef(false);

  useEffect(() => {
    const paid = params.get("paid");
    const orderId = params.get("order");
    const sessionId = params.get("session_id");
    if (!paid || !orderId || !sessionId) return;
    if (!user) return;
    (async () => {
      try {
        const order = await api(`/api/orders/${orderId}/confirm-stripe`, {
          method: "POST",
          body: JSON.stringify({ sessionId }),
        });
        setMsg(`Order ${order._id} paid (Stripe). Eco-points earned: ${order.ecoPointsEarned}`);
        await refresh();
      } catch (e) {
        setErr(e.message);
      }
    })();
  }, [params, refresh, user]);

  useEffect(() => {
    const add = params.get("add");
    if (!add || addParamHandled.current) return;
    addParamHandled.current = true;
    addItem(add, 1);
    // Clear the query param so refresh doesn't re-add.
    nav("/cart", { replace: true });
  }, [addItem, nav, params]);

  useEffect(() => {
    if (!user?.id) return;
    if (cartLines.length > 0) return;
    let cancelled = false;
    (async () => {
      setRecovering(true);
      try {
        const remote = await api("/api/cart");
        const remoteLines = (remote?.items || []).map((i) => ({
          productId: String(i.productId),
          quantity: Number(i.quantity || 1),
        }));
        if (!cancelled && remoteLines.length > 0) replace(remoteLines);
      } catch {
        // ignore
      } finally {
        if (!cancelled) setRecovering(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cartLines.length, replace, user?.id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const missing = cartLines.filter((l) => !detailsById[l.productId]);
      if (missing.length === 0) return;
      const details = await Promise.all(
        missing.map(async (l) => {
          try {
            const p = await api(`/api/products/${l.productId}`);
            if (cancelled) return l;
            return {
              productId: l.productId,
              name: p.name,
              category: p.category,
              price: Number(p.price || 0),
              eco: p.ecoScore,
              imageUrl: p.imageUrl || "",
            };
          } catch {
            return {
              productId: l.productId,
              name: "Product",
              category: "",
              price: 0,
              eco: null,
              imageUrl: "",
            };
          }
        })
      );
      if (!cancelled) {
        setDetailsById((prev) => {
          const next = { ...prev };
          for (const d of details) next[d.productId] = d;
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cartLines, detailsById]);

  const lines = useMemo(
    () =>
      cartLines.map((l) => ({
        ...l,
        ...(detailsById[l.productId] || {
          name: "…",
          category: "",
          price: 0,
          eco: null,
          imageUrl: "",
        }),
      })),
    [cartLines, detailsById]
  );

  const totalPrice = useMemo(() => {
    return lines.reduce((s, l) => s + Number(l.price || 0) * l.quantity, 0);
  }, [lines]);

  const ecoPoints = Number(user?.ecoPoints || 0);
  const earnedFromCart = lines.reduce((sum, l) => sum + Math.floor(Number(l.eco || 0) / 10) * Number(l.quantity || 0), 0);
  const maxRedeemPoints = Math.min(ecoPoints, Math.floor(totalPrice * 100));
  const effectiveRedeemPoints = useEcoPoints ? Math.min(Math.floor(redeemPoints || 0), maxRedeemPoints) : 0;
  const ecoDiscount = Math.min(totalPrice, effectiveRedeemPoints / 100);
  const finalAmount = Math.max(0, totalPrice - ecoDiscount);

  useEffect(() => {
    setRedeemPoints(maxRedeemPoints);
  }, [maxRedeemPoints]);

  const checkout = async () => {
    setErr("");
    setMsg("");
    if (!user) {
      setErr("Sign in to checkout.");
      return;
    }
    if (count === 0) {
      setErr("Cart is empty.");
      return;
    }
    try {
      const items = cartLines.map((l) => ({ productId: l.productId, quantity: l.quantity }));
      const data = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({ items, redeemEcoPoints: effectiveRedeemPoints }),
      });
      if (data?.payment?.checkoutUrl) {
        window.location.assign(data.payment.checkoutUrl);
        return;
      }
      await api(`/api/orders/${data.order._id}/confirm-payment`, { method: "POST" });
      setMsg(`Order ${data.order._id} paid (mock). Eco-points earned: ${data.order.ecoPointsEarned}`);
      clear();
      window.dispatchEvent(new CustomEvent("eco:cart-updated", { detail: { lines: [] } }));
      window.dispatchEvent(new CustomEvent("eco:interaction", { detail: { event: "purchase" } }));
      await refresh();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="page">
      <h1>Cart</h1>
      {!user && (
        <p className="hint">
          <Link to="/login">Sign in</Link> to checkout and earn eco-points.
        </p>
      )}
      {user && (
        <p className="hint">
          You have <strong>{user.ecoPoints}</strong> eco-points. Redeem up to subtotal (100 pts ≈ $1).
        </p>
      )}
      <div className="cart">
        {recovering ? (
          <p className="hint">Loading your cart...</p>
        ) : count === 0 ? (
          <div className="cart-empty">
            <p className="muted">Your cart is empty.</p>
            <p className="hint">Add sustainable products from Discover to start earning eco points.</p>
            <Link to="/" className="cta ghost">Continue shopping</Link>
          </div>
        ) : (
          <ul className="cart-list">
            {lines.map((l) => (
              <li key={l.productId} className="cart-line">
                <div className="cart-item">
                  {l.imageUrl ? (
                    <img src={l.imageUrl} alt={l.name || "Product"} className="cart-item-img" loading="lazy" />
                  ) : (
                    <div className="cart-item-img placeholder" />
                  )}
                  <div>
                    <strong>{l.name || "…"}</strong>
                    <p className="muted">
                      {l.category || "—"} · eco {l.eco ?? "—"} · ${Number(l.price || 0).toFixed(2)} each
                    </p>
                    <p className="hint">Item subtotal: ${(Number(l.price || 0) * l.quantity).toFixed(2)}</p>
                  </div>
                </div>
                <div className="qty">
                  <button
                    type="button"
                    onClick={() =>
                      setQuantity(l.productId, Math.max(1, l.quantity - 1))
                    }
                  >
                    −
                  </button>
                  <span>{l.quantity}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setQuantity(l.productId, l.quantity + 1)
                    }
                  >
                    +
                  </button>
                  <button type="button" className="linkish" onClick={() => removeItem(l.productId)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {count > 0 && (
          <div className="cart-summary">
            <p>
              Total: <strong>${totalPrice.toFixed(2)}</strong>
            </p>
            <p className="hint">Eco points available: {ecoPoints}</p>
            <p className="hint">Eco points earned from this cart: +{earnedFromCart}</p>
            <label className="inline">
              <input
                type="checkbox"
                checked={useEcoPoints}
                onChange={(e) => setUseEcoPoints(e.target.checked)}
              />
              Use Eco Points
            </label>
            {useEcoPoints && (
              <label className="inline">
                Redeem points
                <input
                  type="number"
                  min={0}
                  max={maxRedeemPoints}
                  value={effectiveRedeemPoints}
                  onChange={(e) => setRedeemPoints(Number(e.target.value || 0))}
                />
              </label>
            )}
            <p className="hint">Eco discount preview: -${ecoDiscount.toFixed(2)}</p>
            <p>
              Final payable: <strong>${finalAmount.toFixed(2)}</strong>
            </p>
            <button type="button" className="cta" onClick={checkout} disabled={!user}>
              Checkout
            </button>
          </div>
        )}
      </div>
      {err && <p className="error">{err}</p>}
      {msg && <p className="success">{msg}</p>}
    </div>
  );
}
