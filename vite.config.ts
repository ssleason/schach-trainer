import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "./",
  worker: {
    format: "es",
  },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"],
      manifest: {
        name: "Schach-Trainer",
        short_name: "Schach-Trainer",
        description: "Wiederkehrende Fehlermuster in eigenen Blitzpartien erkennen und gezielt trainieren.",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#14532d",
        theme_color: "#14532d",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,wasm,png,svg,json}"],
        globIgnores: ["maia/**"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/engine\//, /^\/maia\//],
      },
    }),
  ],
});
