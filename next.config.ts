import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Primo is a browser-only app with no server features, so `next build`
  // emits a static site in `out/` that can be hosted anywhere (P1: deployment).
  // Note: `cacheComponents` and `partialPrefetching` are not supported with
  // static exports, so they are intentionally left off.
  output: "export",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
