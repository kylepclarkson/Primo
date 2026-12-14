import { fixturePages, type FixturePages } from "@/core/export/fixture-pages";

const TITLES = {
  index: "Primo export fixtures",
  noCss: "Primo export fixtures without CSS",
  singleFile: "Primo export fixtures as single files",
};

/**
 * Shows one export fixture page (see `fixturePages`) in a full-window iframe,
 * so none of the editor's CSS reaches the exported SVG and CSS: the page is
 * exactly what `pnpm export:fixtures` writes, with each stylesheet inlined
 * and each single-file SVG in a `data:` URL.
 */
export function FixtureFrame({ page }: { page: keyof typeof TITLES }) {
  const pages: FixturePages = fixturePages({
    css: "inline",
    hrefs: { index: "/examples", noCss: "/examples/no-css", singleFile: "/examples/single-file" },
  });
  return (
    <iframe
      title={TITLES[page]}
      srcDoc={pages[page]}
      className="fixed inset-0 h-full w-full border-0 bg-white"
    />
  );
}
