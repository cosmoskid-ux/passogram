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
            includeAssets: ["passogram-logo.jpg"],
            workbox: {
              navigateFallbackDenylist: [
                /^\/passogram\/preview\//,
                /^\/passogram\/install(?:\/|$)/
              ]
            },
            manifest: {
              name: "Passogram",
              short_name: "Passogram",
              description: "Share. Connect. Express.",
              theme_color: "#071329",
              background_color: "#071329",
              display: "standalone",
              start_url: "/passogram/",
              scope: "/passogram/",
              icons: [
                {
                  src: "/passogram/passogram-logo.jpg",
                  type: "image/jpeg"
                }
              ]
            }
          })
        ])
  ]
}));
