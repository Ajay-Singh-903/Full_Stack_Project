import axios from "axios";

const base = import.meta.env.VITE_API_URL || "http://localhost:5000";

export const http = axios.create({
  baseURL: base,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

http.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

http.interceptors.response.use(
  (res) => res,
  (error) => {
    const msg = error?.response?.data?.message || error?.message || "Request failed";
    return Promise.reject(new Error(msg));
  }
);

export async function api(path, options = {}) {
  const method = (options.method || "GET").toLowerCase();
  const data = options.body ? JSON.parse(options.body) : options.data;
  const res = await http.request({
    url: path,
    method,
    data,
    params: options.params,
    headers: options.headers,
  });
  return res.data;
}

export { base as apiBase };
