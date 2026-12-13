import { fixturePages, type FixturePages } from "@/core/export/fixture-pages";

/**
 * Shows one export fixture page (see `fixturePages`) in a full-window iframe,
 * so none of the editor's CSS reaches the exported SVG and CSS: the page is
 * exactly what `pnpm export:fixtures` writes, with each stylesheet inlined.
 */
export function FixtureFrame({ page }: { page: keyof Omit<FixturePages, "files"> }) {
  const pages = fixturePages({ css: "inline", hrefs: { index: "/examples", noCss: "/examples/no-css" } });
  return (
    <iframe
      title={page === "index" ? "Primo export fixtures" : "Primo export fixtures without CSS"}
      srcDoc={pages[page]}
      className="fixed inset-0 h-full w-full border-0 bg-white"
    />
  );
}
