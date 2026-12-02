import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In dev, /api is proxied to the FastAPI backend so the app and API share an origin.
// That keeps the httpOnly refresh cookie (path /api/v1/auth) same-site with no CORS setup.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": "/src" } },
  server: {
    port: 5173,
    proxy: {
      // ws: true also forwards the realtime WebSocket at /api/v1/ws/notifications.
      "/api": { target: process.env.VITE_PROXY_TARGET ?? "http://localhost:8000", changeOrigin: true, ws: true },
    },
  },
});
