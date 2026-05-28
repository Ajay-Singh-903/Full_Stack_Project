import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await api("/api/auth/me");
      setUser(me);
    } catch {
      localStorage.removeItem("token");
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async (email, password) => {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem("token", data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (email, password, displayName) => {
    const data = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, displayName }),
    });
    localStorage.setItem("token", data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = () => {
    localStorage.removeItem("token");
    Object.keys(localStorage)
      .filter((k) => k.startsWith("cart_v2:"))
      .forEach((k) => localStorage.removeItem(k));
    window.dispatchEvent(new Event("eco:logout"));
    setUser(null);
  };

  const updateUserEco = useCallback((ecoPatch) => {
    setUser((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ecoPoints: ecoPatch?.ecoPoints ?? prev.ecoPoints,
        baseEcoPoints: ecoPatch?.baseEcoPoints ?? prev.baseEcoPoints,
        cartEcoPoints: ecoPatch?.cartEcoPoints ?? prev.cartEcoPoints,
        totalEarnedPoints: ecoPatch?.totalEarnedPoints ?? prev.totalEarnedPoints,
        totalRedeemedPoints: ecoPatch?.totalRedeemedPoints ?? prev.totalRedeemedPoints,
      };
    });
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, refresh, updateUserEco }),
    [user, loading, login, register, logout, refresh, updateUserEco]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
