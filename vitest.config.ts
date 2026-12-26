import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The web app imports the browser part of the shared package under this name (apps/web/vite.config.ts does the same).
  resolve: { alias: { "@landed/shared-browser": fileURLToPath(new URL("./packages/shared/src/browser.ts", import.meta.url)) } },
  test: { include: ["packages/**/test/**/*.test.ts", "services/**/test/**/*.test.ts", "deploy/test/**/*.test.ts", "apps/web/test/**/*.test.ts"], testTimeout: 30000 },
});
