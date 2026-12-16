/** The logo's project file still opens, and the checked-in SVGs are what it exports. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CURRENT_VERSION, parseProject } from "@/core/persistence/project-file";
import { LOGO_PROJECT, logoFiles } from "./logo-files";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("the Primo logo", () => {
  it("is a Primo project at the current file version", () => {
    const text = read(LOGO_PROJECT);
    expect(JSON.parse(text).version).toBe(CURRENT_VERSION);
    expect(parseProject(text).ok).toBe(true);
  });

  it("the checked-in SVGs match a fresh export (run pnpm export:logo)", () => {
    for (const [path, content] of Object.entries(logoFiles(read(LOGO_PROJECT)))) {
      expect(read(path), path).toBe(content);
    }
  });

  it("plays once, and every animated layer holds still under reduced motion", () => {
    const animated = read("public/logo-animated.svg");
    expect(animated).toContain("animation-iteration-count: 1;");
    expect(animated).not.toContain("infinite");
    const layers = [...animated.matchAll(/(\.[\w-]+) \{\s*transform-box[^}]*animation-name:/g)].map(
      (m) => m[1],
    );
    expect(layers.length).toBe(4);
    const start = animated.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(start).toBeGreaterThan(-1);
    const block = animated.slice(start, animated.indexOf("</style>", start));
    expect(block).toContain("animation: none;");
    for (const layer of layers) expect(block, layer).toContain(layer);
  });
});
