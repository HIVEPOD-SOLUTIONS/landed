import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["packages/**/test/**/*.test.ts", "services/**/test/**/*.test.ts", "deploy/test/**/*.test.ts"], testTimeout: 30000 } });
