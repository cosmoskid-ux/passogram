import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/passogram/",
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [],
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
  ]
});
