import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fixturePages, SINGLE_FILE_DIR } from "./fixture-pages";
import { EXPORT_FIXTURES } from "./fixtures";
import { exportProject } from "./index";

const EXAMPLES = join(process.cwd(), "examples");
const read = (name: string) => readFileSync(join(EXAMPLES, name), "utf8");

describe("fixturePages", () => {
  it("matches the committed examples/ files (run `pnpm export:fixtures` if this fails)", () => {
    const { files, singleFiles, index, noCss, singleFile } = fixturePages({
      css: "link",
      hrefs: { index: "index.html", noCss: "no-css.html", singleFile: "single-file.html" },
    });
    expect(files).toHaveLength(EXPORT_FIXTURES.length * 2);
    expect(singleFiles).toHaveLength(EXPORT_FIXTURES.length);
    for (const file of files) expect(read(file.name), file.name).toBe(file.content);
    for (const file of singleFiles)
      expect(read(join(SINGLE_FILE_DIR, file.name)), file.name).toBe(file.content);
    expect(read("index.html")).toBe(index);
    expect(read("no-css.html")).toBe(noCss);
    expect(read("single-file.html")).toBe(singleFile);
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
