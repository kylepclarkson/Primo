import { describe, expect, it } from "vitest";
import { exportProject } from "../export";
import { EXAMPLES, loadExample } from "./index";

describe("bundled examples", () => {
  it("have unique ids and titles", () => {
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
    expect(new Set(EXAMPLES.map((e) => e.title)).size).toBe(EXAMPLES.length);
  });

  // A format change that breaks an example fails here, not in a new user's first minute.
  it.each(EXAMPLES.map((e) => [e.title, e] as const))(
    "%s parses at the current version and exports",
    async (title, example) => {
      const result = await loadExample(example);
      if (!result.ok) throw new Error(`${title}: ${result.error.message}`);
      const doc = result.value;
      expect(doc.name).toBe(title);
      expect(doc.root.length).toBeGreaterThan(0);
      for (const emitter of ["svg-css", "svg-inline"]) {
        const files = exportProject(doc, emitter);
        expect(files.length).toBeGreaterThan(0);
      }
      const [svg] = exportProject(doc, "svg-inline");
      expect(svg.content).toContain("@keyframes");
    },
  );
});
