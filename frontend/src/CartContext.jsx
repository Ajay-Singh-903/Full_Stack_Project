import { createContext, useContext, useEffect, useMemo, useReducer, useRef } from "react";
import { api } from "./api.js";
import { useAuth } from "./AuthContext.jsx";

const STORAGE_PREFIX = "cart_v2";

function safeParse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function normalizeLines(lines) {
  if (!Array.isArray(lines)) return [];
  const m = new Map();
  for (const l of lines) {
    const productId = String(l?.productId || "").trim();
    const quantity = Number(l?.quantity || 0);
    if (!productId) continue;
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    m.set(productId, (m.get(productId) || 0) + Math.floor(quantity));
  }
  return [...m.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}

function loadInitial(storageKey) {
  const raw = safeParse(localStorage.getItem(storageKey) || "null");
  return normalizeLines(raw?.lines);
}

function reducer(state, action) {
  switch (action.type) {
    case "ADD": {
      const id = String(action.productId || "").trim();
      const qty = Math.max(1, Math.floor(Number(action.quantity || 1)));
      if (!id) return state;
      const ix = state.findIndex((l) => l.productId === id);
      if (ix >= 0) {
        const next = [...state];
        next[ix] = { ...next[ix], quantity: next[ix].quantity + qty };
        return next;
      }
      return [...state, { productId: id, quantity: qty }];
    }
    case "SET_QTY": {
      const id = String(action.productId || "").trim();
      const qty = Math.floor(Number(action.quantity || 0));
      if (!id) return state;
      if (!Number.isFinite(qty) || qty <= 0) return state.filter((l) => l.productId !== id);
      return state.map((l) => (l.productId === id ? { ...l, quantity: qty } : l));
    }
    case "REMOVE": {
      const id = String(action.productId || "").trim();
      if (!id) return state;
      return state.filter((l) => l.productId !== id);
    }
    case "CLEAR":
      return [];
    case "REPLACE":
      return normalizeLines(action.lines);
    default:
      return state;
  }
}

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const { user, updateUserEco } = useAuth();
  const storageKey = `${STORAGE_PREFIX}:${user?.id || "guest"}`;
  const [lines, dispatch] = useReducer(reducer, undefined, () => loadInitial(storageKey));
  const syncedOnce = useRef(false);
  const pushInFlight = useRef(false);
  const hadLocalOnLogin = useRef(false);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify({ lines }));
    window.dispatchEvent(new CustomEvent("eco:cart-updated", { detail: { lines } }));
  }, [lines, storageKey]);

  useEffect(() => {
    // Switch cart when auth user changes to prevent user-to-user leakage.
    dispatch({ type: "REPLACE", lines: loadInitial(storageKey) });
    syncedOnce.current = false;
  }, [storageKey]);

  useEffect(() => {
    const onLogout = () => {
      dispatch({ type: "CLEAR" });
      syncedOnce.current = false;
    };
    window.addEventListener("eco:logout", onLogout);
    return () => window.removeEventListener("eco:logout", onLogout);
  }, []);

  useEffect(() => {
    if (!user?.id || syncedOnce.current) return;
    syncedOnce.current = true;
    hadLocalOnLogin.current = lines.length > 0;
    (async () => {
      try {
        const remote = await api("/api/cart");
        const remoteLines = normalizeLines(
          (remote?.items || []).map((i) => ({ productId: i.productId, quantity: i.quantity }))
        );
        // Avoid losing optimistic local cart if server is empty during first sync.
        if (remoteLines.length > 0 || !hadLocalOnLogin.current) {
          dispatch({ type: "REPLACE", lines: remoteLines });
        }
        if (remote?.user) updateUserEco(remote.user);
      } catch (_e) {
        // Keep local cart when cart API is not reachable.
      }
    })();
  }, [lines.length, updateUserEco, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    if (!syncedOnce.current) return;
    if (pushInFlight.current) return;
    pushInFlight.current = true;

    (async () => {
      try {
        await api("/api/cart", {
          method: "PUT",
          body: JSON.stringify({ items: lines }),
        });
        const remote = await api("/api/cart");
        if (remote?.user) updateUserEco(remote.user);
      } catch (_e) {
        // Non-blocking sync.
      } finally {
        pushInFlight.current = false;
      }
    })();
  }, [lines, updateUserEco, user?.id]);

  const count = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);

  const value = useMemo(
    () => ({
      lines,
      count,
      addItem: (productId, quantity = 1) => dispatch({ type: "ADD", productId, quantity }),
      setQuantity: (productId, quantity) => dispatch({ type: "SET_QTY", productId, quantity }),
      removeItem: (productId) => dispatch({ type: "REMOVE", productId }),
      clear: () => dispatch({ type: "CLEAR" }),
      replace: (nextLines) => dispatch({ type: "REPLACE", lines: nextLines }),
    }),
    [lines, count]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}

