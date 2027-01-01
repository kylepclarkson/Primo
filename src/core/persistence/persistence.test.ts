import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportProject } from "../export";
import { EXPORT_FIXTURES } from "../export/fixtures";
import { sequentialIds } from "../model/ids";
import type { PrimoDocument } from "../model/types";
import { assertDocument } from "../model/validate";
import { emptyDoc, withGroup, withShape } from "../testing";
import {
  CURRENT_VERSION,
  describeProjectError,
  MIGRATIONS,
  migrate,
  parseProject,
  projectFileName,
  serializeProject,
  withNewProjectId,
} from "./project-file";

const V1_FIXTURE = readFileSync(join(__dirname, "fixtures/project.v1.json"), "utf8");
const V2_FIXTURE = readFileSync(join(__dirname, "fixtures/project.v2.json"), "utf8");
const V3_FIXTURE = readFileSync(join(__dirname, "fixtures/project.v3.json"), "utf8");
const V4_FIXTURE = readFileSync(join(__dirname, "fixtures/project.v4.json"), "utf8");
const V5_FIXTURE = readFileSync(join(__dirname, "fixtures/project.v5.json"), "utf8");
const V6_FIXTURE = readFileSync(join(__dirname, "fixtures/project.v6.json"), "utf8");

/** A file around `document`, which tests may break in any way. */
const fileWith = (document: unknown, envelope: Record<string, unknown> = {}) =>
  JSON.stringify({ format: "primo-project", version: 1, document, ...envelope });

/** The v1 fixture's document as plain JSON, to modify. */
const fixtureJson = () => JSON.parse(V1_FIXTURE).document;

function expectError(text: string, code: string, detail?: RegExp) {
  const result = parseProject(text);
  if (result.ok) throw new Error("expected the file to be rejected");
  expect(result.error.code).toBe(code);
  if (detail) expect(result.error.details.join("\n")).toMatch(detail);
  return result.error;
}

describe("round-trip", () => {
  it.each(EXPORT_FIXTURES.map((f) => [f.name, f] as const))("%s survives save and load", (_, f) => {
    const doc = f.doc();
    const result = parseProject(serializeProject(doc));
    expect(result.ok && result.value).toEqual(doc);
  });

  it("writes the file envelope", () => {
    const file = JSON.parse(serializeProject(emptyDoc()));
    expect(file).toMatchObject({ format: "primo-project", version: CURRENT_VERSION });
    expect(file.document.projectId).toBe("test01");
  });
});

describe("v1 fixture (kept forever)", () => {
  const result = parseProject(V1_FIXTURE);
  const doc = result.ok ? result.value : (null as unknown as PrimoDocument);

  it("loads", () => {
    if (!result.ok) throw new Error(describeProjectError(result.error));
    assertDocument(doc);
  });

  it("covers every shape, nested groups, every animated property and node flags", () => {
    const nodes = Object.values(doc.nodes);
    const shapeTypes = new Set(nodes.flatMap((n) => (n.kind === "shape" ? [n.shape] : [])));
    expect(shapeTypes.size).toBe(9);
    expect(nodes.filter((n) => n.kind === "group")).toHaveLength(4);
    const props = new Set(nodes.flatMap((n) => n.animation.tracks.map((t) => t.prop)));
    expect([...props].sort()).toEqual(
      ["draw", "fill", "opacity", "rotate", "scale", "stroke", "translate"].sort(),
    );
    expect(nodes.some((n) => !n.visible)).toBe(true);
    expect(nodes.some((n) => n.locked)).toBe(true);
  });

  it("keeps its project id and exports", () => {
    expect(doc.projectId).toBe("fixv1");
    expect(() =>
      exportProject(doc, "svg-css", { fileBase: "f", reducedMotion: true }),
    ).not.toThrow();
  });
});

describe("v1 paths after migration", () => {
  it("draw the same outline as before (a closed straight path)", () => {
    const result = parseProject(V1_FIXTURE);
    if (!result.ok) throw new Error(describeProjectError(result.error));
    const [svg] = exportProject(result.value, "svg-css", { fileBase: "f" });
    expect(svg.content).toContain('d="M0 -30 L35 30 L-10 10 L-35 20 Z"');
  });
});

describe("v2 fixture (kept forever)", () => {
  const result = parseProject(V2_FIXTURE);

  it("loads, with a curved path of two pieces and the even-odd fill rule", () => {
    if (!result.ok) throw new Error(describeProjectError(result.error));
    const doc = result.value;
    assertDocument(doc);
    expect(doc.projectId).toBe("fixv2");
    const node = doc.nodes.n8;
    if (node.kind !== "shape") throw new Error("n8 should be a shape");
    expect(node.geometry).toMatchObject({ fillRule: "evenodd" });
    const [svg] = exportProject(doc, "svg-css", { fileBase: "f" });
    expect(svg.content).toContain('fill-rule="evenodd"');
    expect(svg.content).toMatch(
      /d="M-40 0 C-40 -22 -22 -40 0 -40 C22 -40 40 -22 40 0 L0 40 Z M-10 -10/,
    );
  });
});

describe("v3 fixture (kept forever)", () => {
  const result = parseProject(V3_FIXTURE);

  it("loads, with linear, radial and animated gradient fills next to a solid one", () => {
    if (!result.ok) throw new Error(describeProjectError(result.error));
    const doc = result.value;
    assertDocument(doc);
    expect(doc.projectId).toBe("fixv3");
    const fill = (id: string) => {
      const node = doc.nodes[id];
      if (node.kind !== "shape") throw new Error(`${id} should be a shape`);
      return node.style.fill;
    };
    expect(fill("n1")).toMatchObject({ kind: "linear", angle: 45 });
    expect(fill("n2")).toMatchObject({ kind: "radial", spread: "reflect", focus: { x: 0.35 } });
    expect(fill("n4")).toBe("#6366f1");
    const [svg, css] = exportProject(doc, "svg-css", { fileBase: "f" });
    expect(svg.content).toContain('<linearGradient id="primo-fixv3-n1-fill"');
    expect(svg.content).toContain('spreadMethod="reflect"');
    expect(svg.content).toContain('fill="url(#primo-fixv3-n3-fill)"');
    expect(css.content).toContain("@keyframes primo-fixv3-n3-fill-1-opacity");
  });
});

describe("v4 fixture (kept forever)", () => {
  const result = parseProject(V4_FIXTURE);

  it("loads, with a squash on one axis and a uniform scale", () => {
    if (!result.ok) throw new Error(describeProjectError(result.error));
    const doc = result.value;
    assertDocument(doc);
    expect(doc.projectId).toBe("fixv4");
    const [, css] = exportProject(doc, "svg-css", { fileBase: "f" });
    expect(css.content).toMatch(/50% \{\s*scale: 1 0\.3;/);
    expect(css.content).toMatch(/100% \{\s*scale: 1\.5;/);
  });
});

describe("v5 fixture (kept forever)", () => {
  const result = parseProject(V5_FIXTURE);

  it("loads, with text in every font, weight and anchor, escaped on export", () => {
    if (!result.ok) throw new Error(describeProjectError(result.error));
    const doc = result.value;
    assertDocument(doc);
    expect(doc.projectId).toBe("fixv5");
    const [svg, css] = exportProject(doc, "svg-css", { fileBase: "f" });
    expect(svg.content).toContain("&gt;</text>");
    expect(svg.content).toContain("Primo &amp; &lt;friends&gt;");
    expect(svg.content).toContain('font-weight="bold"');
    expect(svg.content).toContain('text-anchor="end"');
    expect(svg.content).toContain('font-family="serif"');
    expect(svg.content).toContain(
      'font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif"',
    );
    expect(css.content).toContain("@keyframes primo-fixv5-n3-rotate");
  });

  it("refuses text that is empty or more than one line", () => {
    for (const content of ["line one\nline two", "  ", ""]) {
      const file = JSON.parse(V5_FIXTURE);
      file.document.nodes.n1.geometry.content = content;
      expectError(JSON.stringify(file), "invalid-document", /content/);
    }
  });
});

describe("v6 fixture (kept forever)", () => {
  const result = parseProject(V6_FIXTURE);
  /** The v6 fixture's document as plain JSON, to modify. */
  const v6 = () => JSON.parse(V6_FIXTURE).document;

  it("loads, with gradient strokes on a line, text, a drawn path and beside a gradient fill", () => {
    if (!result.ok) throw new Error(describeProjectError(result.error));
    const doc = result.value;
    assertDocument(doc);
    expect(doc.projectId).toBe("fixv6");
    const [svg, css] = exportProject(doc, "svg-css", { fileBase: "f" });
    for (const id of ["n1-stroke", "n2-fill", "n2-stroke", "n3-stroke", "n4-stroke"]) {
      expect(svg.content).toContain(`id="primo-fixv6-${id}"`);
    }
    expect(svg.content).toContain(
      'stroke="url(#primo-fixv6-n4-stroke)" stroke-width="6" pathLength="1"',
    );
    expect(css.content).toContain("@keyframes primo-fixv6-n2-stroke-1-opacity");
    expect(css.content).toContain("@keyframes primo-fixv6-n5-stroke");
  });

  it("refuses unsafe stroke stop colors", () => {
    for (const color of ["none", "url(#x)", "red;}body{color:red"]) {
      const doc = v6();
      doc.nodes.n1.style.stroke.stops[0].color = color;
      expectError(fileWith(doc, { version: 6 }), "invalid-document", /stroke\.stops\.0\.color/);
    }
  });

  it("refuses a stroke keyframe that doesn't fit the stroke", () => {
    const short = v6();
    short.nodes.n2.animation.tracks[1].keyframes[0].value.pop();
    expectError(
      fileWith(short, { version: 6 }),
      "invalid-document",
      /gradient stroke keyframe needs one color per stop \(3\)/,
    );
    const solid = v6();
    solid.nodes.n2.animation.tracks[1].keyframes[0].value = "#ff0000";
    expectError(fileWith(solid, { version: 6 }), "invalid-document", /one color per stop/);
    // A solid stroke's keyframe can't hold stops.
    const onSolid = v6();
    onSolid.nodes.n5.animation.tracks = onSolid.nodes.n2.animation.tracks.slice(1);
    expectError(
      fileWith(onSolid, { version: 6 }),
      "invalid-document",
      /stroke needs a supported color/,
    );
  });
});

describe("gradient fills", () => {
  /** The v3 fixture's document as plain JSON, to modify. */
  const v3 = () => JSON.parse(V3_FIXTURE).document;
  const v3File = (document: unknown) =>
    JSON.stringify({ format: "primo-project", version: 3, document });

  it("refuse unsafe or missing stop colors", () => {
    for (const color of ["none", "red;}body{color:red", "url(#x)", ""]) {
      const doc = v3();
      doc.nodes.n1.style.fill.stops[0].color = color;
      expectError(v3File(doc), "invalid-document", /stops\.0\.color/);
    }
  });

  it("refuse stops out of order, too few, or out of range", () => {
    const unordered = v3();
    unordered.nodes.n1.style.fill.stops.reverse();
    expectError(v3File(unordered), "invalid-document", /not in order/);
    const one = v3();
    one.nodes.n1.style.fill.stops = one.nodes.n1.style.fill.stops.slice(0, 1);
    expectError(v3File(one), "invalid-document", /2 to 16 stops/);
    const outside = v3();
    outside.nodes.n1.style.fill.stops[2].offset = 1.5;
    expectError(v3File(outside), "invalid-document", /offset/);
    const faint = v3();
    faint.nodes.n1.style.fill.stops[0].opacity = -0.1;
    expectError(v3File(faint), "invalid-document", /opacity/);
  });

  it("refuse unknown gradient kinds, spreads and fields", () => {
    for (const patch of [{ kind: "conic" }, { spread: "mirror" }, { angle: "45" }, { extra: 1 }]) {
      const doc = v3();
      Object.assign(doc.nodes.n1.style.fill, patch);
      expectError(v3File(doc), "invalid-document");
    }
  });

  it("refuse a fill keyframe that doesn't hold one color per stop", () => {
    const short = v3();
    short.nodes.n3.animation.tracks[0].keyframes[0].value.pop();
    expectError(v3File(short), "invalid-document", /one color per stop \(2\)/);
    const solid = v3();
    solid.nodes.n3.animation.tracks[0].keyframes[0].value = "#ff0000";
    expectError(v3File(solid), "invalid-document", /one color per stop/);
    const bad = v3();
    bad.nodes.n3.animation.tracks[0].keyframes[0].value[0].color = "none";
    expectError(v3File(bad), "invalid-document", /one color per stop/);
    // And a solid fill's keyframe can't hold stops.
    const onSolid = v3();
    onSolid.nodes.n4.animation.tracks = onSolid.nodes.n3.animation.tracks;
    expectError(v3File(onSolid), "invalid-document", /fill needs a supported color/);
  });
});

describe("rejection", () => {
  it("invalid JSON, a wrong format and a missing envelope", () => {
    expectError("{ not json", "invalid-json");
    expectError(
      JSON.stringify({ format: "something-else", version: 1, document: {} }),
      "wrong-format",
    );
    expectError(JSON.stringify([1, 2]), "wrong-format");
    expectError("null", "wrong-format");
  });

  it("a file from a newer version, or with a nonsense version", () => {
    const err = expectError(
      fileWith(fixtureJson(), { version: CURRENT_VERSION + 1 }),
      "newer-version",
    );
    expect(err.message).toMatch(/newer version/);
    for (const version of [0, 1.5, "1", null]) {
      expectError(fileWith(fixtureJson(), { version }), "bad-version");
    }
  });

  it("an unknown shape type", () => {
    const doc = fixtureJson();
    doc.nodes.n0.shape = "hexagram";
    expectError(
      fileWith(doc),
      "invalid-document",
      /nodes\.n0\.shape: unknown shape type "hexagram"/,
    );
  });

  it("ids that aren't CSS-safe, anywhere", () => {
    const project = fixtureJson();
    project.projectId = "x}body{color:red";
    expectError(fileWith(project), "invalid-document", /projectId/);

    const node = fixtureJson();
    node.nodes["Bad-Id"] = { ...node.nodes.n0, id: "Bad-Id" };
    node.root.push("Bad-Id");
    expectError(fileWith(node), "invalid-document", /Bad-Id/);

    const keyframe = fixtureJson();
    keyframe.nodes.n0.animation.tracks[0].keyframes[0].id = "<script>";
    expectError(fileWith(keyframe), "invalid-document", /keyframes\.0\.id/);
  });

  it("bad geometry", () => {
    const doc = fixtureJson();
    doc.nodes.n0.geometry = { width: "wide", height: 10, rx: 0 };
    expectError(fileWith(doc), "invalid-document", /nodes\.n0\.geometry\.width/);
  });

  it("unsafe colors, out-of-range values and unknown fields", () => {
    const color = fixtureJson();
    color.nodes.n0.style.fill = "red;}</style><script>";
    expectError(fileWith(color), "invalid-document", /style\.fill: is not a supported color/);
    const size = fixtureJson();
    size.artboard.width = 0;
    expectError(fileWith(size), "invalid-document", /artboard\.width/);
    const extra = fixtureJson();
    extra.nodes.n0.onclick = "alert(1)";
    expectError(fileWith(extra), "invalid-document", /onclick/);
  });

  it("keyframe values that don't fit their property", () => {
    const cases: [number, unknown, RegExp][] = [
      [0, 5, /translate needs an \{x, y\} value/],
      [1, "90", /rotate needs a number/],
      [3, 1.5, /opacity needs a number from 0 to 1/],
      [4, "url(javascript:x)", /fill needs a supported color/],
      [5, 3, /stroke needs a supported color/],
      [6, -0.1, /draw needs a number from 0 to 1/],
    ];
    for (const [track, value, message] of cases) {
      const doc = fixtureJson();
      doc.nodes.n0.animation.tracks[track].keyframes[0].value = value;
      expectError(fileWith(doc), "invalid-document", message);
    }
    const ok = fixtureJson();
    ok.nodes.n0.animation.tracks[2].keyframes[0].value = -0.25; // v1 scale: any number
    expect(parseProject(fileWith(ok)).ok).toBe(true);
    // From v4, scale is {x, y}: a bare number is refused.
    const v4 = JSON.parse(V4_FIXTURE);
    const scaleValue = (value: unknown, message: RegExp) => {
      v4.document.nodes.n2.animation.tracks[0].keyframes[0].value = value;
      expectError(JSON.stringify(v4), "invalid-document", message);
    };
    scaleValue(0.5, /scale needs an \{x, y\} value/);
    scaleValue("1 0.5", /scale needs an \{x, y\} value/);
    scaleValue({ x: 1 }, /n2\.animation\.tracks\.0\.keyframes\.0\.value/);
    scaleValue({ x: 1, y: "2" }, /n2\.animation\.tracks\.0\.keyframes\.0\.value/);
  });

  it("long names are cut short, not rejected", () => {
    const doc = fixtureJson();
    doc.name = "p".repeat(500);
    doc.nodes.n0.name = "n".repeat(300);
    const result = parseProject(fileWith(doc));
    if (!result.ok) throw new Error(describeProjectError(result.error));
    expect(result.value.name).toHaveLength(200);
    expect(result.value.nodes.n0.name).toHaveLength(200);
  });

  it("broken structure: a missing child, a wrong parent", () => {
    const missing = fixtureJson();
    missing.root.push("ghost");
    expectError(fileWith(missing), "invalid-document", /missing node "ghost"/);
    const parent = fixtureJson();
    parent.nodes.n0.parent = "n7";
    expectError(fileWith(parent), "invalid-document", /Node "n0" has parent/);
  });

  it("keeps at most five details, and describes errors as readable text", () => {
    const doc = fixtureJson();
    for (const id of ["n0", "n1", "n2", "n7", "n8", "n12"]) doc.nodes[id].visible = "yes";
    const err = expectError(fileWith(doc), "invalid-document");
    expect(err.details).toHaveLength(5);
    expect(describeProjectError(err).split("\n")[0]).toBe(err.message);
  });
});

describe("migrations and helpers", () => {
  it("migrating the current version changes nothing; a missing step is reported", () => {
    const doc = fixtureJson();
    expect(migrate(doc, CURRENT_VERSION)).toBe(doc);
    expect(() => migrate(doc, 0)).toThrow(/No migration from version 0/);
  });

  it("v3 → v4 turns each scale keyframe's factor into {x, y} and leaves the rest alone", () => {
    const v3 = JSON.parse(V2_FIXTURE).document; // the v2 fixture has a scale track; v2 → v3 is a no-op
    const v4 = MIGRATIONS[3](v3) as typeof v3;
    const scale = (doc: typeof v3) =>
      doc.nodes.n0.animation.tracks.find((t: { prop: string }) => t.prop === "scale");
    expect(scale(v4).keyframes.map((k: { value: unknown }) => k.value)).toEqual(
      scale(v3).keyframes.map((k: { value: number }) => ({ x: k.value, y: k.value })),
    );
    const others = (doc: typeof v3) =>
      doc.nodes.n0.animation.tracks.filter((t: { prop: string }) => t.prop !== "scale");
    expect(others(v4)).toEqual(others(v3));
    for (const id of Object.keys(v3.nodes).filter((k) => k !== "n0")) {
      expect(v4.nodes[id]).toEqual(v3.nodes[id]);
    }
    // Loading a v3 file with no scale track changes nothing.
    const result = parseProject(V3_FIXTURE);
    expect(result.ok && result.value).toEqual(JSON.parse(V3_FIXTURE).document);
    // Damaged input is passed on for validation to report.
    expect(MIGRATIONS[3](null)).toBe(null);
    expect(MIGRATIONS[3]({ nodes: { a: { animation: 1 } } })).toEqual({
      nodes: { a: { animation: 1 } },
    });
  });

  it("v2 → v3 changes nothing (every v2 fill is still a valid v3 fill)", () => {
    const v2 = JSON.parse(V2_FIXTURE).document;
    expect(MIGRATIONS[2](v2)).toBe(v2);
  });

  it("v1 → v2 turns a path's points into one straight subpath and leaves the rest alone", () => {
    const v1 = fixtureJson();
    const v2 = MIGRATIONS[1](v1) as typeof v1;
    expect(v2.nodes.n8.geometry).toEqual({
      subpaths: [{ nodes: v1.nodes.n8.geometry.points, closed: true }],
      fillRule: "nonzero",
    });
    for (const id of Object.keys(v1.nodes).filter((k) => k !== "n8")) {
      expect(v2.nodes[id]).toBe(v1.nodes[id]);
    }
    // Damaged input is passed on for validation to report.
    expect(migrate(null, 1)).toBe(null);
    const broken = { ...v1, nodes: { ...v1.nodes, n8: { ...v1.nodes.n8, geometry: 7 } } };
    expectError(fileWith(broken), "invalid-document", /nodes\.n8\.geometry/);
  });

  it("withNewProjectId gives a different, CSS-safe id and keeps everything else", () => {
    const doc = withShape(withGroup(emptyDoc(), "g"), "a", { parent: "g" });
    const ids = ["test01", "NOT_SAFE", "abc123"];
    const copy = withNewProjectId(doc, () => ids.shift()!);
    expect(copy.projectId).toBe("abc123");
    expect({ ...copy, projectId: doc.projectId }).toEqual(doc);
    expect(withNewProjectId(doc).projectId).not.toBe(doc.projectId);
    expect(withNewProjectId(doc, sequentialIds("p")).projectId).toBe("p0");
  });

  it("names project files after the project", () => {
    expect(projectFileName({ ...emptyDoc(), name: "My Logo!" })).toBe("my-logo.primo.json");
    expect(projectFileName({ ...emptyDoc(), name: "" })).toBe("untitled.primo.json");
  });
});
