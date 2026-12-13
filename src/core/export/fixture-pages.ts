/**
 * The export fixture pages: every fixture's exported SVG inlined with its
 * exported CSS, plus a "no CSS" page with the same SVGs alone. Shared by
 * `pnpm export:fixtures` (which writes them to `examples/` as plain files) and
 * the app's `/examples` route (which shows them in an iframe), so the two
 * can't drift.
 */
import type { ExportFile } from "./emitters";
import { EXPORT_FIXTURES, type ExportFixture } from "./fixtures";
import { exportProject } from "./index";

export interface FixturePagesOptions {
  /**
   * How the page with CSS gets each fixture's stylesheet: `link` refers to the
   * `.css` file next to the page, `inline` puts its text in a `<style>`.
   */
  css: "link" | "inline";
  /** Where the two pages link to each other. */
  hrefs: { index: string; noCss: string };
}

export interface FixturePages {
  /** Each fixture's exported `.svg` and `.css`, in fixture order. */
  files: ExportFile[];
  /** Every fixture with its exported CSS. */
  index: string;
  /** The same SVGs with no CSS: each should show its resting frame. */
  noCss: string;
}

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

/** Build both fixture pages through the real export pipeline. */
export function fixturePages(
  options: FixturePagesOptions,
  fixtures: readonly ExportFixture[] = EXPORT_FIXTURES,
): FixturePages {
  const files: ExportFile[] = [];
  const styles: string[] = [];
  const withCss: string[] = [];
  const withoutCss: string[] = [];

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
  }

  // target="_top" so the links also work when the page is shown in an iframe.
  const { index: indexHref, noCss: noCssHref } = options.hrefs;
  const intro = `<p>Every Primo export fixture, inlined with its exported stylesheet, exactly as a user would use
them. Check each item in current Chrome, Firefox and Safari (or WebKit). Also:</p>
<ul>
  <li>Turn on your OS "reduce motion" setting and reload: every animation stops at its resting pose.</li>
  <li>Open <a href="${escapeHtml(noCssHref)}" target="_top">the page without CSS</a>: each SVG shows its resting frame.</li>
  <li>All fixtures share this page: no animation affects another (class names are project-prefixed).</li>
</ul>
<p><button type="button" onclick="document.getAnimations().forEach(a => { a.cancel(); a.play(); })">Restart all animations</button></p>`;

  return {
    files,
    index: page("Primo export fixtures", intro, styles.join("\n"), withCss),
    noCss: page(
      "Primo export fixtures — no CSS",
      `<p>The same SVGs with no stylesheet: each should show its resting frame. <a href="${escapeHtml(indexHref)}" target="_top">Back</a></p>`,
      "",
      withoutCss,
    ),
  };
}
