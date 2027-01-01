/**
 * The export fixture pages: every fixture's exported SVG inlined with its
 * exported CSS, a "no CSS" page with the same SVGs alone, and a "single file"
 * page with each fixture's single-file export in an `<img>`. Shared by the
 * app's `/examples` route (which shows them in an iframe) and
 * `pnpm export:fixtures` (which writes them to an uncommitted `examples/`
 * folder as plain files), so the two can't drift.
 */
import type { ExportFile } from "./emitters";
import { EXPORT_FIXTURES, type ExportFixture } from "./fixtures";
import { exportProject } from "./index";

export interface FixturePagesOptions {
  /**
   * How the pages get each fixture's files: `link` refers to the `.css` next
   * to the page and the single-file `.svg` in `single-file/`, `inline` puts
   * the CSS in a `<style>` and the single file in a `data:` URL.
   */
  css: "link" | "inline";
  /** Where the pages link to each other. */
  hrefs: { index: string; noCss: string; singleFile: string };
}

export interface FixturePages {
  /** Each fixture's exported `.svg` and `.css`, in fixture order. */
  files: ExportFile[];
  /** Each fixture's single-file `.svg` (`svg-inline`), in fixture order. */
  singleFiles: ExportFile[];
  /** Every fixture with its exported CSS. */
  index: string;
  /** The same SVGs with no CSS: each should show its resting frame. */
  noCss: string;
  /** Each single-file SVG in an `<img>`: each should animate as on the index. */
  singleFile: string;
}

/** Where the `link` pages find the single-file exports, relative to the page. */
export const SINGLE_FILE_DIR = "single-file";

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
  svg, img { display: block; max-width: 100%; height: auto; border: 1px solid #e4e4e7; }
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

/** Build both fixture pages through the real export pipeline. */
export function fixturePages(
  options: FixturePagesOptions,
  fixtures: readonly ExportFixture[] = EXPORT_FIXTURES,
): FixturePages {
  const files: ExportFile[] = [];
  const singleFiles: ExportFile[] = [];
  const styles: string[] = [];
  const withCss: string[] = [];
  const withoutCss: string[] = [];
  const asImages: string[] = [];

  for (const fixture of fixtures) {
    const [svg, css] = exportProject(fixture.doc(), "svg-css", { fileBase: fixture.name });
    files.push(svg, css);
    styles.push(
      options.css === "link"
        ? `<link rel="stylesheet" href="${escapeHtml(css.name)}">`
        : `<style>\n${css.content}</style>`,
    );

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

    const [single] = exportProject(fixture.doc(), "svg-inline", { fileBase: fixture.name });
    singleFiles.push(single);
    const src =
      options.css === "link"
        ? `${SINGLE_FILE_DIR}/${single.name}`
        : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(single.content)}`;
    asImages.push(`<section id="${fixture.name}">
<h2>${escapeHtml(fixture.title)}</h2>
<p><code>${single.name}</code> in <code>&lt;img&gt;</code></p>
<img src="${escapeHtml(src)}" alt="${escapeHtml(fixture.title)}">
</section>`);
  }

  // target="_top" so the links also work when the page is shown in an iframe.
  const { index: indexHref, noCss: noCssHref, singleFile: singleFileHref } = options.hrefs;
  const intro = `<p>Every Primo export fixture, inlined with its exported stylesheet, exactly as a user would use
them. Check each item in current Chrome, Firefox and Safari (or WebKit). Also:</p>
<ul>
  <li>Turn on your OS "reduce motion" setting and reload: every animation stops at its resting pose.</li>
  <li>Open <a href="${escapeHtml(noCssHref)}" target="_top">the page without CSS</a>: each SVG shows its resting frame.</li>
  <li>Open <a href="${escapeHtml(singleFileHref)}" target="_top">the single-file page</a>: each single-file SVG, loaded with <code>&lt;img&gt;</code>, animates as it does here.</li>
  <li>All fixtures share this page: no animation affects another (class names are project-prefixed).</li>
</ul>
<p><button type="button" onclick="document.getAnimations().forEach(a => { a.cancel(); a.play(); })">Restart all animations</button></p>`;

  return {
    files,
    singleFiles,
    index: page("Primo export fixtures", intro, styles.join("\n"), withCss),
    noCss: page(
      "Primo export fixtures — no CSS",
      `<p>The same SVGs with no stylesheet: each should show its resting frame. <a href="${escapeHtml(indexHref)}" target="_top">Back</a></p>`,
      "",
      withoutCss,
    ),
    singleFile: page(
      "Primo export fixtures — single file",
      `<p>Each fixture's single-file export (Animated SVG), loaded with <code>&lt;img&gt;</code>: each should animate as it does on <a href="${escapeHtml(indexHref)}" target="_top">the main page</a>, and stop at its resting pose with "reduce motion" on.</p>
<p><button type="button" onclick="location.reload()">Restart all animations</button></p>`,
      "",
      asImages,
    ),
  };
}
