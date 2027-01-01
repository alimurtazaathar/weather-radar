import react from "@vitejs/plugin-react";
import { defineConfig, type HtmlTagDescriptor, loadEnv, type Plugin } from "vite";
import { MAP_ORIGINS, mapStyleUrl } from "./src/features/map/mapStyle";

// One .env at the repository root. Only VITE_ names reach the page.
const ENV_DIR = "..";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    startMapEarly(loadEnv(mode, ENV_DIR, "VITE_").VITE_TOMTOM_MAP_KEY ?? ""),
  ],
  envDir: ENV_DIR,
  build: {
    // MapLibre alone is larger than the default limit. The page doesn't wait for it.
    chunkSizeWarningLimit: 1200,
  },
  worker: { format: "es" },
  server: {
    proxy: { "/api": `http://127.0.0.1:${process.env.BACKEND_PORT ?? 8000}` },
  },
}));

/**
 * Has the page fetch what the map needs at once. Otherwise each part waits for the
 * one before: the page's code, the map's code, the map's style, then the tiles.
 */
function startMapEarly(key: string): Plugin {
  const link = (attrs: HtmlTagDescriptor["attrs"]): HtmlTagDescriptor => ({
    tag: "link",
    attrs,
    injectTo: "head",
  });
  return {
    name: "start-map-early",
    transformIndexHtml: {
      order: "post",
      handler(_, { bundle }) {
        const mapView = Object.values(bundle ?? {}).find(
          (file) => file.type === "chunk" && file.name === "MapView",
        );
        return [
          ...MAP_ORIGINS.map((href) =>
            link({ rel: "preconnect", href, crossorigin: true }),
          ),
          link({
            rel: "preload",
            as: "fetch",
            href: mapStyleUrl(key),
            crossorigin: true,
          }),
          // There is no bundle while developing.
          ...(mapView
            ? [
                link({
                  rel: "modulepreload",
                  href: `/${mapView.fileName}`,
                  crossorigin: true,
                }),
              ]
            : []),
        ];
      },
    },
  };
}
