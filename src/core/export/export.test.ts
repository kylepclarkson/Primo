import { describe, expect, it } from "vitest";
import { applyPreset, getPreset } from "../animation/presets";
import { createDocument, createShapeNode, defaultTiming } from "../model/defaults";
import { rect } from "../shapes/rect";
import { createShapeRegistry } from "../shapes/registry";
import { addNode, moveNode, shiftZMany, updateNode } from "../model/tree";
import type { PrimoDocument } from "../model/types";
import { emptyDoc, withGroup, withShape } from "../testing";
import { buildIR, emitCss, exportProject, ExportError, fileBaseFor, serializeSvg } from ".";
import { separateOffsets } from "./build-ir";
import { EMITTERS, getEmitter } from "./emitters";
import { EXPORT_FIXTURES, getFixture } from "./fixtures";

const exportFiles = (doc: PrimoDocument, reducedMotion = true) => {
  const [svg, css] = exportProject(doc, "svg-css", { fileBase: "out", reducedMotion });
  return { svg: svg.content, css: css.content };
};

const classesIn = (svg: string) => [...svg.matchAll(/class="([^"]+)"/g)].map((m) => m[1]);
const keyframeNamesIn = (css: string) => [...css.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]);

describe.each(EXPORT_FIXTURES.map((f) => [f.name, f] as const))("fixture %s", (name, fixture) => {
  const doc = fixture.doc();
  const { svg, css } = exportFiles(doc);

  it("matches the reviewed .svg and .css snapshots", async () => {
    await expect(svg).toMatchFileSnapshot(`./__snapshots__/${name}.svg`);
    await expect(css).toMatchFileSnapshot(`./__snapshots__/${name}.css`);
  });

  it("prefixes every class and keyframes name with the project", () => {
    const prefix = `primo-${doc.projectId}`;
    for (const cls of classesIn(svg)) expect(cls.startsWith(prefix), cls).toBe(true);
    for (const kf of keyframeNamesIn(css)) expect(kf.startsWith(`${prefix}-`), kf).toBe(true);
    const ruleSelectors = [...css.matchAll(/^\.([\w-]+) \{/gm)].map((m) => m[1]);
    for (const sel of ruleSelectors) expect(sel.startsWith(`${prefix}-`), sel).toBe(true);
  });

  it("has unique keyframes names, each used by its rule", () => {
    const names = keyframeNamesIn(css);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(css).toMatch(new RegExp(`animation-name: [^;]*\\b${n}\\b`));
  });

  it("is deterministic", () => {
    expect(exportFiles(fixture.doc())).toEqual({ svg, css });
  });

  it("styles exactly the animated elements", () => {
    const ir = buildIR(doc);
    const animated = new Set(ir.animations.map((a) => a.className));
    const used = classesIn(svg).filter((c) => c !== `primo-${doc.projectId}`);
    expect(new Set(used)).toEqual(animated);
  });
});

describe("export invariants across fixtures", () => {
  it("no two fixtures share a class or keyframes name", () => {
    const seen = new Map<string, string>();
    for (const fixture of EXPORT_FIXTURES) {
      const { svg, css } = exportFiles(fixture.doc());
      for (const name of [...classesIn(svg), ...keyframeNamesIn(css)]) {
        expect(seen.get(name), `${name} in ${fixture.name}`).toBeUndefined();
        seen.set(name, fixture.name);
      }
    }
  });
});

describe("element structure", () => {
  it("puts position on an outer <g> and resting rotation/scale on the shape", () => {
    const doc = withShape(emptyDoc(), "a", {
      transform: { x: 10, y: 20, rotation: 30, scaleX: 2, scaleY: 1 },
    });
    const ir = buildIR(doc);
    const outer = ir.svg.children[1]; // [0] is the <title>
    expect(outer.attrs).toEqual({ transform: "translate(10 20)" });
    expect(outer.children[0].tag).toBe("rect");
    expect(outer.children[0].attrs.transform).toBe("rotate(30) scale(2 1)");
    expect(outer.children[0].nodeId).toBe("a");
    expect(outer.children[0].attrs).not.toHaveProperty("class");
  });

  it("omits identity transforms and writes uniform scale once", () => {
    const doc = withShape(withShape(emptyDoc(), "a"), "b", {
      transform: { scaleX: 1.5, scaleY: 1.5 },
    });
    const svg = serializeSvg(buildIR(doc).svg);
    expect(svg).toContain('<g>\n    <rect x="-40"');
    expect(svg).toContain('transform="scale(1.5)"');
  });

  it("treats values that round to identity as identity", () => {
    const doc = withShape(emptyDoc(), "a", {
      transform: { x: 0.0004, y: -0.0004, rotation: 0.0001, scaleX: 1.0002, scaleY: 0.9999 },
    });
    const outer = buildIR(doc).svg.children[1];
    expect(outer.attrs).toEqual({});
    expect(outer.children[0].attrs).not.toHaveProperty("transform");
  });

  it("writes stroke-width when the stroke is animated, even with no resting stroke", () => {
    const stroked = (prop: "stroke" | "draw" | "fill") => {
      const value = prop === "draw" ? 1 : "#ff0000";
      const doc = updateNode(withShape(emptyDoc(), "a"), "a", {
        style: { stroke: "none", strokeWidth: 6 },
        animation: { timing, tracks: [{ prop, keyframes: [{ id: "k", offset: 0, value }] }] },
      });
      return buildIR(doc).svg.children[1].children[0].attrs["stroke-width"];
    };
    expect(stroked("stroke")).toBe(6);
    expect(stroked("draw")).toBe(6);
    expect(stroked("fill")).toBeUndefined();
  });

  it("adds pathLength only when the shape has a draw track", () => {
    let doc = withShape(withShape(emptyDoc(), "a"), "b");
    doc = updateNode(doc, "a", {
      animation: applyPreset(doc.nodes.a.animation, getPreset("draw-on"), {
        kind: "shape",
        supportsDraw: true,
      }),
    });
    const ir = buildIR(doc);
    expect(ir.svg.children[1].children[0].attrs.pathLength).toBe(1);
    expect(ir.svg.children[2].children[0].attrs).not.toHaveProperty("pathLength");
    expect(emitCss(ir)).toContain("stroke-dasharray: 1 2;");
  });

  it("wraps group children in an inner <g> that carries the class", () => {
    let doc = withShape(withGroup(emptyDoc(), "g", { transform: { x: 50, y: 50 } }), "a", {
      parent: "g",
    });
    doc = updateNode(doc, "g", {
      animation: applyPreset(doc.nodes.g.animation, getPreset("spin"), {
        kind: "group",
        supportsDraw: false,
      }),
    });
    const inner = buildIR(doc).svg.children[1].children[0];
    expect(inner.tag).toBe("g");
    expect(inner.attrs.class).toBe("primo-test01-g");
    expect(inner.children[0].children[0].tag).toBe("rect");
  });

  it("skips hidden nodes and everything inside hidden groups", () => {
    let doc = withShape(withShape(withGroup(emptyDoc(), "g"), "a", { parent: "g" }), "b");
    doc = updateNode(updateNode(doc, "g", { visible: false }), "b", { visible: false });
    const svg = serializeSvg(buildIR(doc).svg);
    expect(svg).not.toMatch(/<rect/);
  });

  it("writes nodes in z-order, bottom first", () => {
    const doc = withShape(withShape(withShape(emptyDoc(), "a"), "b", { shape: "circle" }), "c", {
      shape: "star",
    });
    const tags = buildIR(doc)
      .svg.children.slice(1)
      .map((g) => g.children[0].tag);
    expect(tags).toEqual(["rect", "circle", "polygon"]);
  });

  it("follows a reorder and a move into a group", () => {
    let doc = withShape(withShape(withShape(emptyDoc(), "a"), "b", { shape: "circle" }), "c", {
      shape: "star",
    });
    const tags = (d: PrimoDocument) =>
      serializeSvg(buildIR(d).svg).match(/<(rect|circle|polygon)/g);
    doc = shiftZMany(doc, ["a"], 1);
    expect(tags(doc)).toEqual(["<circle", "<rect", "<polygon"]);
    doc = withGroup(doc, "g");
    doc = moveNode(doc, "c", "g", 0);
    doc = moveNode(doc, "g", null, 0);
    expect(tags(doc)).toEqual(["<polygon", "<circle", "<rect"]);
  });

  it("draws the background first and omits it when null", () => {
    const doc = { ...emptyDoc(), artboard: { width: 10, height: 10, background: "#fff" } };
    expect(buildIR(doc).svg.children[1]).toMatchObject({ tag: "rect", attrs: { fill: "#fff" } });
    expect(buildIR(emptyDoc()).svg.children).toHaveLength(1);
  });
});

const timing = defaultTiming();

describe("animation output", () => {
  const animated = (tracks: Parameters<typeof updateNode>[2]["animation"]) => {
    const doc = withShape(emptyDoc(), "a");
    return emitCss(buildIR(updateNode(doc, "a", { animation: tracks })));
  };

  it("multiplies opacity keyframes by the static opacity", () => {
    let doc = withShape(emptyDoc(), "a");
    doc = updateNode(doc, "a", {
      style: { opacity: 0.5 },
      animation: {
        timing,
        tracks: [{ prop: "opacity", keyframes: [{ id: "k", offset: 0, value: 0.8 }] }],
      },
    });
    expect(emitCss(buildIR(doc))).toContain("opacity: 0.4;");
  });

  it("maps draw progress to a dash offset that hides the stroke completely at 0", () => {
    const css = animated({
      timing,
      tracks: [
        {
          prop: "draw",
          keyframes: [
            { id: "k0", offset: 0, value: 0 },
            { id: "k1", offset: 1, value: 1 },
          ],
        },
      ],
    });
    expect(css).toContain("stroke-dashoffset: 1.001;");
    expect(css).toContain("stroke-dashoffset: 0;");
  });

  it("drops empty tracks, and a node whose tracks are all empty isn't animated", () => {
    const css = animated({ timing, tracks: [{ prop: "rotate", keyframes: [] }] });
    expect(css).not.toContain("@keyframes");
  });

  it("ignores draw tracks on shapes that don't support draw-on", () => {
    const registry = createShapeRegistry([{ ...rect, supportsDraw: false }]);
    const doc = updateNode(withShape(emptyDoc(), "a"), "a", {
      animation: {
        timing,
        tracks: [{ prop: "draw", keyframes: [{ id: "k", offset: 0, value: 0 }] }],
      },
    });
    expect(buildIR(doc, { registry }).animations).toEqual([]);
  });

  it("keeps keyframes at the same offset as an instant jump", () => {
    const css = animated({
      timing,
      tracks: [
        {
          prop: "translate",
          keyframes: [
            { id: "a", offset: 0, value: { x: 0, y: 0 } },
            { id: "b", offset: 0.5, value: { x: 0, y: 0 } },
            { id: "c", offset: 0.5, value: { x: 100, y: 0 } },
            { id: "d", offset: 1, value: { x: 100, y: 0 } },
            { id: "e", offset: 1, value: { x: 0, y: 0 } },
          ],
        },
      ],
    });
    const percents = [...css.matchAll(/^ {2}([\d.]+)% \{/gm)].map((m) => m[1]);
    expect(percents).toEqual(["0", "50", "50.001", "99.999", "100"]);
  });

  it("separateOffsets nudges repeats apart and stays inside [0, 1]", () => {
    expect(separateOffsets([0, 0.2, 0.7])).toEqual([0, 0.2, 0.7]);
    expect(separateOffsets([0, 0, 0])).toEqual([0, 0.00001, 0.00002]);
    const end = separateOffsets([1, 1, 1]);
    expect(end[2]).toBe(1);
    expect(end[0]).toBeCloseTo(0.99998, 10);
    expect(end[1]).toBeCloseTo(0.99999, 10);
  });

  it("writes per-keyframe easing into its stop", () => {
    const css = emitCss(buildIR(getFixture("multi-track").doc()));
    expect(css).toMatch(
      /0% \{\n    rotate: 0deg;\n    animation-timing-function: cubic-bezier\(0\.34, 1\.56, 0\.64, 1\);/,
    );
  });

  it("can leave out the reduced-motion block", () => {
    const doc = getFixture("preset-spin").doc();
    expect(exportFiles(doc, true).css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(exportFiles(doc, false).css).not.toContain("prefers-reduced-motion");
  });

  it("emits no rules at all for a static document", () => {
    expect(exportFiles(getFixture("static-shapes").doc()).css).toBe(
      "/* Primo export: primo-static */\n",
    );
  });
});

describe("safety", () => {
  it("escapes names in the <title>", () => {
    const doc = { ...emptyDoc(), name: `</title><script>alert("x")</script>` };
    const svg = exportFiles(doc).svg;
    expect(svg).toContain("&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(svg).not.toContain("<script>");
  });

  it("rejects ids that aren't CSS-safe", () => {
    const doc = withShape(emptyDoc(), "a");
    const bad = { ...doc, nodes: { "x}y": { ...doc.nodes.a, id: "x}y" } }, root: ["x}y"] };
    expect(() => buildIR(bad)).toThrow(ExportError);
    expect(() => buildIR({ ...doc, projectId: "Bad Id" })).toThrow(/not CSS-safe/);
  });

  it("rejects colors that could inject CSS or markup", () => {
    for (const fill of [
      "red; } body { display: none",
      '"><script>',
      "url(javascript:x)",
      "expression(x)",
    ]) {
      const doc = updateNode(withShape(emptyDoc(), "a"), "a", { style: { fill } });
      expect(() => buildIR(doc), fill).toThrow(/not a supported color/);
    }
    for (const fill of [
      "#abc",
      "#aabbccdd",
      "rgb(1, 2, 3)",
      "hsl(120deg 50% 50% / 0.5)",
      "none",
      "rebeccapurple",
    ]) {
      const doc = updateNode(withShape(emptyDoc(), "a"), "a", { style: { fill } });
      expect(() => buildIR(doc), fill).not.toThrow();
    }
  });

  it("rejects unknown shapes and invalid geometry", () => {
    const doc = createDocument({ projectId: "test01" });
    const node = createShapeNode("rect", { width: -5, height: 1, rx: 0 }, { id: "a" });
    expect(() => buildIR(addNode(doc, node))).toThrow(/invalid rect geometry/);
    const unknown = { ...node, shape: "blob" };
    expect(() => buildIR({ ...doc, nodes: { a: unknown }, root: ["a"] })).toThrow(
      /unknown shape "blob"/,
    );
  });

  it("rejects timings that CSS would silently drop", () => {
    for (const patch of [
      { duration: -500 },
      { iterations: -1 },
      { duration: NaN },
      { delay: Infinity },
    ]) {
      const doc = updateNode(withShape(emptyDoc(), "a"), "a", {
        animation: {
          timing: { ...timing, ...patch },
          tracks: [{ prop: "rotate", keyframes: [{ id: "k", offset: 0, value: 0 }] }],
        },
      });
      expect(() => buildIR(doc), JSON.stringify(patch)).toThrow(ExportError);
    }
    const negativeDelay = updateNode(withShape(emptyDoc(), "a"), "a", {
      animation: {
        timing: { ...timing, delay: -200 },
        tracks: [{ prop: "rotate", keyframes: [{ id: "k", offset: 0, value: 0 }] }],
      },
    });
    expect(emitCss(buildIR(negativeDelay))).toContain("animation-delay: -200ms;");
  });

  it("reports an unknown shape with a draw track as an ExportError", () => {
    const doc = withShape(emptyDoc(), "a");
    const node = {
      ...doc.nodes.a,
      shape: "blob",
      animation: {
        timing,
        tracks: [{ prop: "draw" as const, keyframes: [{ id: "k", offset: 0, value: 0 }] }],
      },
    };
    expect(() => buildIR({ ...doc, nodes: { a: node } })).toThrow(ExportError);
  });

  it("rejects a null translate value with an ExportError", () => {
    const doc = withShape(emptyDoc(), "a");
    const bad = updateNode(doc, "a", {
      animation: {
        timing,
        tracks: [{ prop: "translate", keyframes: [{ id: "k", offset: 0, value: null as never }] }],
      },
    });
    expect(() => buildIR(bad)).toThrow(/expected \{x, y\}/);
  });

  it("rejects keyframe values of the wrong type", () => {
    const doc = withShape(emptyDoc(), "a");
    const bad = updateNode(doc, "a", {
      animation: {
        timing,
        tracks: [{ prop: "rotate", keyframes: [{ id: "k", offset: 0, value: "90" }] }],
      },
    });
    expect(() => buildIR(bad)).toThrow(/expected a number/);
  });
});

describe("emitters and file names", () => {
  it("svg-css produces an .svg and a .css file", () => {
    const files = exportProject(getFixture("preset-spin").doc());
    expect(files.map((f) => [f.name, f.mime])).toEqual([
      ["preset-spin.svg", "image/svg+xml"],
      ["preset-spin.css", "text/css"],
    ]);
  });

  it("lists emitters and rejects unknown formats", () => {
    expect(EMITTERS.map((e) => e.id)).toEqual(["svg-css"]);
    expect(() => getEmitter("pdf")).toThrow(/Unknown export format/);
  });

  it("looks the format up in the given emitters, passing the options through", () => {
    const fake = {
      id: "fake",
      label: "Fake",
      emit: (_ir: unknown, o: { fileBase: string; reducedMotion: boolean }) => [
        { name: `${o.fileBase}.txt`, mime: "text/plain", content: String(o.reducedMotion) },
      ],
    };
    const doc = getFixture("preset-spin").doc();
    expect(exportProject(doc, "fake", { emitters: [fake], reducedMotion: false })).toEqual([
      { name: "preset-spin.txt", mime: "text/plain", content: "false" },
    ]);
    expect(() => exportProject(doc, "fake")).toThrow(/Unknown export format/);
    expect(() => exportProject(doc, "svg-css", { emitters: [fake] })).toThrow(/Unknown/);
  });

  it("makes file-name-safe bases", () => {
    expect(fileBaseFor("My Logo — v2!", "x")).toBe("my-logo-v2");
    expect(fileBaseFor("Café", "x")).toBe("cafe");
    expect(fileBaseFor("Résumé Logo", "x")).toBe("resume-logo");
    const long = fileBaseFor(`${"a".repeat(59)} tail`, "x");
    expect(long).toBe("a".repeat(59));
    expect(fileBaseFor("!!!", "primo-abc")).toBe("primo-abc");
  });
});
