import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  // The word-count test renders the pages to text.
  esbuild: { jsx: "automatic" },
  // The validation tests run thousands of permutation tests; slow laptops need more than 5 s.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000 },
});
