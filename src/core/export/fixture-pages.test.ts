import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fixturePages } from "./fixture-pages";
import { EXPORT_FIXTURES } from "./fixtures";
import { exportProject } from "./index";

const EXAMPLES = join(process.cwd(), "examples");
const read = (name: string) => readFileSync(join(EXAMPLES, name), "utf8");

describe("fixturePages", () => {
  it("matches the committed examples/ files (run `pnpm export:fixtures` if this fails)", () => {
    const { files, index, noCss } = fixturePages({
      css: "link",
      hrefs: { index: "index.html", noCss: "no-css.html" },
    });
    expect(files).toHaveLength(EXPORT_FIXTURES.length * 2);
    for (const file of files) expect(read(file.name), file.name).toBe(file.content);
    expect(read("index.html")).toBe(index);
    expect(read("no-css.html")).toBe(noCss);
  });

  it("inlines every exported SVG and stylesheet unchanged", () => {
    const { index, noCss } = fixturePages({
      css: "inline",
      hrefs: { index: "/examples", noCss: "/examples/no-css" },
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
  });
});
