import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const api = process.env.API_URL ?? "http://127.0.0.1:4000";

export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  resolve: {
    alias: {
      "@fallbackpay/shared-browser": fileURLToPath(new URL("../../packages/shared/src/browser.ts", import.meta.url)),
      buffer: "buffer/",
    },
  },
  server: { port: 5173, proxy: { "/v1": api, "/demo": api } },
  build: { outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 1500 },
});
