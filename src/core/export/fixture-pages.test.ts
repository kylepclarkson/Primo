import { describe, expect, it } from "vitest";
import { fixturePages, SINGLE_FILE_DIR } from "./fixture-pages";
import { EXPORT_FIXTURES } from "./fixtures";
import { exportProject } from "./index";

describe("fixturePages", () => {
  it("as plain files, links each fixture's exported CSS and single-file SVG", () => {
    const { files, singleFiles, index, singleFile } = fixturePages({
      css: "link",
      hrefs: { index: "index.html", noCss: "no-css.html", singleFile: "single-file.html" },
    });
    expect(files).toHaveLength(EXPORT_FIXTURES.length * 2);
    expect(singleFiles).toHaveLength(EXPORT_FIXTURES.length);
    for (const fixture of EXPORT_FIXTURES) {
      const [svg, css] = exportProject(fixture.doc(), "svg-css", { fileBase: fixture.name });
      expect(files).toContainEqual(svg);
      expect(files).toContainEqual(css);
      expect(index).toContain(svg.content);
      expect(index).toContain(`href="${css.name}"`);
      expect(index).not.toContain(css.content);
    }
    for (const file of singleFiles)
      expect(singleFile).toContain(`<img src="${SINGLE_FILE_DIR}/${file.name}"`);
  });

  it("inlines every exported SVG and stylesheet unchanged", () => {
    const { index, noCss } = fixturePages({
      css: "inline",
      hrefs: { index: "/examples", noCss: "/examples/no-css", singleFile: "/examples/single-file" },
    });
    for (const fixture of EXPORT_FIXTURES) {
      const [svg, css] = exportProject(fixture.doc(), "svg-css", { fileBase: fixture.name });
      expect(index).toContain(svg.content);
      expect(index).toContain(`<style>\n${css.content}</style>`);
      expect(noCss).toContain(svg.content);
      expect(noCss).not.toContain(css.content);
    }
    expect(index).not.toContain("<link");
    expect(index).toContain('href="/examples/no-css" target="_top"');
    expect(noCss).toContain('href="/examples" target="_top"');
    expect(index).toContain('href="/examples/single-file" target="_top"');
  });

  it("puts each single-file export, unchanged, in an <img> with a data: URL", () => {
    const { singleFile } = fixturePages({
      css: "inline",
      hrefs: { index: "/examples", noCss: "/examples/no-css", singleFile: "/examples/single-file" },
    });
    const srcs = [...singleFile.matchAll(/<img src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/g)];
    expect(srcs.map((m) => decodeURIComponent(m[1]))).toEqual(
      EXPORT_FIXTURES.map(
        (f) => exportProject(f.doc(), "svg-inline", { fileBase: f.name })[0].content,
      ),
    );
    expect(singleFile).toContain('href="/examples" target="_top"');
  });
});
