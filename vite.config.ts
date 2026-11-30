import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Relative paths so the built site works from any folder: GitHub Pages or the desktop app.
  base: "./",
  plugins: [react()],
  server: {
    port: 5174,
  },
  test: { environment: "node" },
});
