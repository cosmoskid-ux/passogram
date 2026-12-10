import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => ({
  base: "/passogram/",
  plugins: [
    react(),
    ...(mode === "preview"
      ? []
      : [
          VitePWA({
            registerType: "autoUpdate",
            includeAssets: [],
            workbox: {
              navigateFallbackDenylist: [/^\/passogram\/preview\//]
            },
            manifest: {
              name: "Passogram",
              short_name: "Passogram",
              description: "Share. Connect. Express.",
              theme_color: "#090d20",
              background_color: "#090d20",
              display: "standalone",
              start_url: "/passogram/",
              scope: "/passogram/",
              icons: []
            }
          })
        ])
  ]
}));
