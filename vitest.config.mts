import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    // Most tests target the pure `src/core` layer and run in Node.
    // Component tests opt into a DOM with `// @vitest-environment jsdom`.
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/core/testing.ts", "src/app/**"],
      // Milestone gates (docs/IMPLEMENTATION_PLAN.md §9).
      thresholds: {
        "src/core/model/**": { lines: 90 },
        "src/core/geometry/**": { lines: 90 },
        "src/core/shapes/**": { lines: 90 },
        "src/core/animation/**": { lines: 90 },
        "src/core/export/**": { lines: 90 },
        "src/core/persistence/**": { lines: 90 },
        "src/store/**": { lines: 90 },
        "src/editor/**": { lines: 90 },
      },
    },
  },
});
