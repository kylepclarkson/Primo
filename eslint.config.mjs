import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    // `src/core` is pure TypeScript: model, geometry, shapes, export and
    // persistence must run (and be tested) without React, Next or the DOM.
    // See docs/IMPLEMENTATION_PLAN.md §3.
    files: ["src/core/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["react", "react/*", "react-dom", "react-dom/*", "next", "next/*"],
              message: "src/core must stay framework-free (no React or Next imports).",
            },
            {
              group: ["@/app/*", "@/components/*", "@/store/*", "@/editor/*"],
              message: "src/core must not import from outer layers.",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "window", message: "src/core must not touch the DOM." },
        { name: "document", message: "src/core must not touch the DOM." },
        { name: "localStorage", message: "Use a StorageAdapter outside src/core." },
        { name: "navigator", message: "src/core must not touch the DOM." },
      ],
    },
  },
  {
    // Tests named *.dom.test.ts run in jsdom on purpose (e.g. to check that
    // exported SVG/CSS parses), so they may use DOM globals.
    files: ["src/core/**/*.dom.test.ts"],
    rules: { "no-restricted-globals": "off" },
  },
  {
    // The static export may be hosted under a subpath (e.g. GitHub Pages), where "/logo.svg"
    // would miss. Import the file instead: the bundler gives it a URL that works anywhere.
    files: ["src/components/**/*.tsx", "src/app/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name=/^(src|href)$/] > Literal[value=/^\\/(?!\\/)/]",
          message: "Don't link a file by a root path; import it so it works under a subpath.",
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts"]),
]);

export default eslintConfig;
