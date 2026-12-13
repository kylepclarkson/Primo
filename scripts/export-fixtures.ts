/**
 * Writes the export fixtures to `examples/` as plain files, the samples in the
 * repo and the reference for the cross-browser gate:
 *
 *   examples/<fixture>.svg, examples/<fixture>.css   — exactly what Primo exports
 *   examples/index.html                              — every fixture inlined, its CSS linked
 *   examples/no-css.html                             — the same SVGs with no CSS (resting frames)
 *
 * `pnpm dev` shows the same pages at http://localhost:3000/examples, built
 * from the fixtures on each load (see src/core/export/fixture-pages.ts).
 *
 * Usage: pnpm export:fixtures
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixturePages } from "../src/core/export/fixture-pages";

const OUT = join(process.cwd(), "examples");

mkdirSync(OUT, { recursive: true });
for (const file of readdirSync(OUT)) {
  if (/\.(svg|css|html)$/.test(file)) rmSync(join(OUT, file));
}

const { files, index, noCss } = fixturePages({
  css: "link",
  hrefs: { index: "index.html", noCss: "no-css.html" },
});
for (const file of files) writeFileSync(join(OUT, file.name), file.content);
writeFileSync(join(OUT, "index.html"), index);
writeFileSync(join(OUT, "no-css.html"), noCss);

console.log(`Wrote ${files.length / 2} fixtures to ${OUT}`);
console.log("With `pnpm dev` running, they're also at http://localhost:3000/examples");
