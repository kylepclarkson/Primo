/**
 * Writes the export fixtures to `examples/` (not committed) as plain files, to
 * check exports in a browser without running the app:
 *
 *   examples/<fixture>.svg, examples/<fixture>.css   — exactly what Primo exports
 *   examples/index.html                              — every fixture inlined, its CSS linked
 *   examples/no-css.html                             — the same SVGs with no CSS (resting frames)
 *   examples/single-file/<fixture>.svg               — the single-file export (Animated SVG)
 *   examples/single-file.html                        — each single file in an <img>
 *
 * `pnpm dev` shows the same pages at http://localhost:3000/examples, built
 * from the fixtures on each load (see src/core/export/fixture-pages.ts).
 *
 * Usage: pnpm export:fixtures
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixturePages, SINGLE_FILE_DIR } from "../src/core/export/fixture-pages";

const OUT = join(process.cwd(), "examples");
const SINGLE_OUT = join(OUT, SINGLE_FILE_DIR);

for (const dir of [OUT, SINGLE_OUT]) {
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (/\.(svg|css|html)$/.test(file)) rmSync(join(dir, file));
  }
}

const { files, singleFiles, index, noCss, singleFile } = fixturePages({
  css: "link",
  hrefs: { index: "index.html", noCss: "no-css.html", singleFile: "single-file.html" },
});
for (const file of files) writeFileSync(join(OUT, file.name), file.content);
for (const file of singleFiles) writeFileSync(join(SINGLE_OUT, file.name), file.content);
writeFileSync(join(OUT, "index.html"), index);
writeFileSync(join(OUT, "no-css.html"), noCss);
writeFileSync(join(OUT, "single-file.html"), singleFile);

console.log(`Wrote ${files.length / 2} fixtures to ${OUT}`);
console.log("With `pnpm dev` running, they're also at http://localhost:3000/examples");
