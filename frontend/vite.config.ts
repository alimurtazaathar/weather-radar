import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // One .env at the repository root. Only VITE_ names reach the page.
  envDir: "..",
  build: {
    // MapLibre alone is larger than the default limit. It loads after the page.
    chunkSizeWarningLimit: 1200,
  },
  worker: { format: "es" },
  server: {
    proxy: { "/api": `http://127.0.0.1:${process.env.BACKEND_PORT ?? 8000}` },
  },
});
