import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    // The API server (server/index.ts) runs on 3001; the browser talks to it through /api.
    // changeOrigin stays off so the server sees localhost:5174 and Google sends you back here.
    proxy: { "/api": { target: `http://localhost:${process.env.API_PORT ?? 3001}`, changeOrigin: false } },
  },
  test: { environment: "node" },
});
