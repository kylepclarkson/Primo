// @vitest-environment jsdom
/**
 * Validity checks in a DOM: every fixture's SVG parses as XML, and its CSS
 * parses into the expected rules.
 */
import { describe, expect, it } from "vitest";
import { buildIR, exportProject } from ".";
import { EXPORT_FIXTURES } from "./fixtures";

describe.each(EXPORT_FIXTURES.map((f) => [f.name, f] as const))(
  "fixture %s in a DOM",
  (_name, fixture) => {
    const doc = fixture.doc();
    const [svg, css] = exportProject(doc);

    it("SVG parses as XML with the expected root", () => {
      const parsed = new DOMParser().parseFromString(svg.content, "image/svg+xml");
      expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0);
      const root = parsed.documentElement;
      expect(root.tagName).toBe("svg");
      expect(root.getAttribute("viewBox")).toBe(`0 0 ${doc.artboard.width} ${doc.artboard.height}`);
    });

    it("CSS parses into one rule per animated node, one @keyframes per track, and the media block", () => {
      const style = document.createElement("style");
      style.textContent = css.content;
      document.head.append(style);
      const rules = [...style.sheet!.cssRules];
      style.remove();

      const ir = buildIR(doc);
      const tracks = ir.animations.reduce((n, a) => n + a.tracks.length, 0);
      const media = ir.animations.length > 0 ? 1 : 0;
      expect(rules).toHaveLength(ir.animations.length + tracks + media);
      expect(rules.filter((r) => r instanceof CSSKeyframesRule)).toHaveLength(tracks);
      expect(rules.filter((r) => r instanceof CSSMediaRule)).toHaveLength(media);
    });
  },
);
