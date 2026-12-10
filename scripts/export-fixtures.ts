/**
 * Writes the export fixtures to `examples/` so they can be checked in real
 * browsers (the M3 cross-browser gate) and serve as samples:
 *
 *   examples/<fixture>.svg, examples/<fixture>.css   — exactly what Primo exports
 *   examples/index.html                              — every fixture inlined, its CSS linked
 *   examples/no-css.html                             — the same SVGs with no CSS (resting frames)
 *
 * It also copies them to `public/examples/` (git-ignored), so the dev server
 * serves them at http://localhost:3000/examples/index.html.
 *
 * Usage: pnpm export:fixtures
 */
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportProject } from "../src/core/export";
import { EXPORT_FIXTURES } from "../src/core/export/fixtures";

const OUT = join(process.cwd(), "examples");
const SERVED = join(process.cwd(), "public", "examples");

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(title: string, intro: string, head: string, sections: string[]): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1rem; color: #18181b; }
  section { border-top: 1px solid #e4e4e7; padding: 1rem 0 1.5rem; }
  h1 { font-size: 1.5rem; } h2 { font-size: 1.1rem; margin-bottom: .25rem; }
  code { background: #f4f4f5; padding: 0 .25rem; border-radius: 3px; }
  svg { display: block; max-width: 100%; height: auto; border: 1px solid #e4e4e7; }
  ul { margin: .5rem 0 1rem; } button { font: inherit; padding: .35rem .8rem; }
</style>
${head}
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${intro}
${sections.join("\n")}
</body>
</html>
`;
}

mkdirSync(OUT, { recursive: true });
for (const file of readdirSync(OUT)) {
  if (/\.(svg|css|html)$/.test(file)) rmSync(join(OUT, file));
}

const withCss: string[] = [];
const withoutCss: string[] = [];
const links: string[] = [];

for (const fixture of EXPORT_FIXTURES) {
  const [svg, css] = exportProject(fixture.doc(), "svg-css", { fileBase: fixture.name });
  writeFileSync(join(OUT, svg.name), svg.content);
  writeFileSync(join(OUT, css.name), css.content);
  links.push(`<link rel="stylesheet" href="${css.name}">`);

  const checks = fixture.checks.map((c) => `  <li>${escapeHtml(c)}</li>`).join("\n");
  withCss.push(`<section id="${fixture.name}">
<h2>${escapeHtml(fixture.title)}</h2>
<p><code>${svg.name}</code> + <code>${css.name}</code></p>
<ul>
${checks}
</ul>
${svg.content}</section>`);
  withoutCss.push(`<section>
<h2>${escapeHtml(fixture.title)}</h2>
${svg.content}</section>`);
}

const intro = `<p>Every Primo export fixture, inlined with its exported stylesheet linked, exactly as a user would use
them. Check each item in current Chrome, Firefox and Safari (or WebKit). Also:</p>
<ul>
  <li>Turn on your OS "reduce motion" setting and reload: every animation stops at its resting pose.</li>
  <li>Open <a href="no-css.html">no-css.html</a>: each SVG shows its resting frame without any CSS.</li>
  <li>All fixtures share this page: no animation affects another (class names are project-prefixed).</li>
</ul>
<p><button type="button" onclick="document.getAnimations().forEach(a => { a.cancel(); a.play(); })">Restart all animations</button></p>`;

writeFileSync(
  join(OUT, "index.html"),
  page("Primo export fixtures", intro, links.join("\n"), withCss),
);
writeFileSync(
  join(OUT, "no-css.html"),
  page(
    "Primo export fixtures — no CSS",
    `<p>The same SVGs with no stylesheet: each should show its resting frame. <a href="index.html">Back</a></p>`,
    "",
    withoutCss,
  ),
);

rmSync(SERVED, { recursive: true, force: true });
cpSync(OUT, SERVED, { recursive: true });

console.log(`Wrote ${EXPORT_FIXTURES.length} fixtures to ${OUT}`);
console.log("With `pnpm dev` running, open http://localhost:3000/examples/index.html");
