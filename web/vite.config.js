import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { docsInputs, docsLayout } from "./docs/layout.mjs";

export default defineConfig({
  plugins: [react(), tailwindcss(), docsLayout],
  build: { rollupOptions: { input: { index: "index.html", ...docsInputs } } },
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4001",
        changeOrigin: true,
      },
    },
  },
});
