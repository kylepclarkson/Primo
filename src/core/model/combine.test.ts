import { describe, expect, it } from "vitest";
import { apply } from "../geometry/matrix";
import type { Vec2 } from "../geometry/vec";
import { parseProject, serializeProject } from "../persistence/project-file";
import { shapes } from "../shapes";
import type { PathGeometry } from "../shapes/path";
import { emptyDoc, withGroup, withShape } from "../testing";
import { createShapeNode, emptyAnimation } from "./defaults";
import {
  animatedGroupsChangedByCombine,
  animationsLostByCombine,
  canCombine,
  combinableShapes,
  combineShapes,
} from "./combine";
import { boundsIn, worldMatrix } from "./selectors";
import { addNode, updateNode } from "./tree";
import type { PrimoDocument, ShapeNode, Transform } from "./types";
import { validateDocument } from "./validate";

/** A `w × h` rectangle (centered on its position) at `transform`. */
function withRect(
  doc: PrimoDocument,
  id: string,
  w: number,
  h: number,
  transform: Partial<Transform> = {},
  parent: string | null = null,
) {
  const node = createShapeNode("rect", { width: w, height: h, rx: 0 }, { id, transform });
  return addNode(doc, node, { parent });
}

const animated = (doc: PrimoDocument, id: string) =>
  updateNode(doc, id, {
    animation: {
      ...emptyAnimation(),
      tracks: [
        {
          prop: "opacity",
          keyframes: [
            { id: "k1", offset: 0, value: 0 },
            { id: "k2", offset: 1, value: 1 },
          ],
        },
      ],
    },
  });

/** Every anchor of the result, in artboard space. */
function worldAnchors(doc: PrimoDocument, id: string): Vec2[] {
  const node = doc.nodes[id] as ShapeNode;
  const m = worldMatrix(doc, id);
  return (node.geometry as PathGeometry).subpaths.flatMap((s) => s.nodes.map((n) => apply(m, n)));
}

const near = (points: Vec2[], p: Vec2) =>
  points.some((q) => Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6);

describe("combineShapes", () => {
  /** root: [a (bottom, red), b (top)], two overlapping 40×40 squares. */
  function pair() {
    let d = withRect(emptyDoc(), "a", 40, 40, { x: 100, y: 100 });
    d = withRect(d, "b", 40, 40, { x: 120, y: 120 });
    d = updateNode(d, "a", { style: { fill: "#ff0000" } });
    return d;
  }

  it("replaces the shapes with one path where they were, with the bottom shape's style", () => {
    const d = withShape(withShape(pair(), "c", { transform: { x: 300 } }), "z");
    // Paint order: a, b, c, z. The result takes b's slot (just below c).
    const result = combineShapes(d, ["b", "a"], "union", { id: "u" })!;
    expect(result.id).toBe("u");
    const doc = result.doc;
    expect(doc.root).toEqual(["u", "c", "z"]);
    expect(doc.nodes.a).toBeUndefined();
    expect(doc.nodes.b).toBeUndefined();
    const node = doc.nodes.u as ShapeNode;
    expect(node).toMatchObject({ kind: "shape", shape: "path", name: "Union", parent: null });
    expect(node.style).toEqual({ ...(d.nodes.a as ShapeNode).style });
    expect((node.geometry as PathGeometry).fillRule).toBe("evenodd");
    // Exactly where the originals were: from (80, 80) to (140, 140).
    expect(boundsIn(doc, "u")).toEqual({ x: 80, y: 80, width: 60, height: 60 });
    // Its geometry is centered on its own origin, like any shape.
    expect(node.transform).toEqual({ x: 110, y: 110, rotation: 0, scaleX: 1, scaleY: 1 });
    expect(validateDocument(doc)).toEqual([]);
  });

  it("names the result after the operation", () => {
    for (const [op, name] of [
      ["subtract", "Subtract"],
      ["intersect", "Intersect"],
      ["exclude", "Exclude"],
    ] as const) {
      expect(combineShapes(pair(), ["a", "b"], op, { id: "r" })!.doc.nodes.r.name).toBe(name);
    }
  });

  it("subtracts the upper shapes from the bottom one", () => {
    const doc = combineShapes(pair(), ["a", "b"], "subtract", { id: "r" })!.doc;
    expect(boundsIn(doc, "r")).toEqual({ x: 80, y: 80, width: 40, height: 40 });
    const anchors = worldAnchors(doc, "r");
    // An L shape: the bottom square with its lower-right corner cut away.
    expect(anchors).toHaveLength(6);
    expect(near(anchors, { x: 100, y: 100 })).toBe(true);
    expect(near(anchors, { x: 120, y: 120 })).toBe(false);
  });

  it("combines rotated and scaled shapes inside rotated groups, in the topmost shape's group", () => {
    let d = withGroup(emptyDoc(), "g1", { transform: { x: 50, y: 40, rotation: 30, scaleX: 2 } });
    d = withRect(d, "a", 30, 20, { x: 5, y: 5, rotation: 15 }, "g1");
    d = withGroup(d, "g2", { transform: { x: 160, y: 60, rotation: -45, scaleY: 1.5 } });
    d = withRect(d, "b", 30, 30, { x: -10, rotation: 10, scaleX: 0.5 }, "g2");
    d = withShape(d, "keep", { parent: "g2" });
    // The world corners of each original rectangle.
    const corners = (id: string, w: number, h: number) =>
      [
        { x: -w / 2, y: -h / 2 },
        { x: w / 2, y: -h / 2 },
        { x: w / 2, y: h / 2 },
        { x: -w / 2, y: h / 2 },
      ].map((p) => apply(worldMatrix(d, id), p));
    const expected = [...corners("a", 30, 20), ...corners("b", 30, 30)];

    const doc = combineShapes(d, ["a", "b"], "union", { id: "u" })!.doc;
    expect(doc.nodes.u.parent).toBe("g2");
    expect((doc.nodes.g2 as { children: string[] }).children).toEqual(["u", "keep"]);
    // g1 was left empty, so it is gone.
    expect(doc.nodes.g1).toBeUndefined();
    expect(doc.root).toEqual(["g2"]);
    // These shapes don't overlap, so every original corner is still a corner.
    const anchors = worldAnchors(doc, "u");
    for (const p of expected) expect(near(anchors, p), JSON.stringify(p)).toBe(true);
    expect(anchors).toHaveLength(8);
  });

  it("keeps the group that receives the result, even if all its shapes were combined", () => {
    let d = withGroup(emptyDoc(), "g");
    d = withShape(d, "a", { parent: "g" });
    d = withShape(d, "b", { parent: "g", transform: { x: 10 } });
    const doc = combineShapes(d, ["g"], "union", { id: "u" })!.doc;
    expect(doc.root).toEqual(["g"]);
    expect((doc.nodes.g as { children: string[] }).children).toEqual(["u"]);
  });

  it("uses every shape with an area in a selected group, and leaves its lines in place", () => {
    let d = withGroup(emptyDoc(), "g");
    d = withShape(d, "a", { parent: "g" });
    d = withShape(d, "l", { parent: "g", shape: "line" });
    d = withShape(d, "b", { parent: "g", transform: { x: 10 } });
    expect(combinableShapes(d, ["g"])).toEqual(["a", "b"]);
    const doc = combineShapes(d, ["g", "a"], "union", { id: "u" })!.doc;
    expect((doc.nodes.g as { children: string[] }).children).toEqual(["l", "u"]);
  });

  it("leaves hidden and locked shapes inside a selected group alone, but uses selected ones", () => {
    let d = withGroup(emptyDoc(), "g");
    d = withShape(d, "a", { parent: "g" });
    d = withShape(d, "hidden", { parent: "g" });
    d = withShape(d, "locked", { parent: "g" });
    d = withGroup(d, "inner", { parent: "g" });
    d = withShape(d, "deep", { parent: "inner" });
    d = withShape(d, "b", { parent: "g", transform: { x: 10 } });
    d = updateNode(d, "hidden", { visible: false });
    d = updateNode(d, "locked", { locked: true });
    d = updateNode(d, "inner", { visible: false });
    expect(combinableShapes(d, ["g"])).toEqual(["a", "b"]);
    expect(combinableShapes(d, ["hidden", "locked"])).toEqual(["hidden", "locked"]);
    const doc = combineShapes(d, ["g"], "union", { id: "u" })!.doc;
    expect((doc.nodes.g as { children: string[] }).children).toEqual([
      "hidden",
      "locked",
      "inner",
      "u",
    ]);
  });

  it("counts a filled path's open pieces as area, as the browser fills them", () => {
    const open = createShapeNode(
      "path",
      {
        subpaths: [
          {
            nodes: [
              { x: -20, y: -20 },
              { x: 20, y: -20 },
              { x: 20, y: 20 },
            ],
            closed: false,
          },
        ],
        fillRule: "nonzero",
      },
      { id: "p", style: { fill: "#ff0000" } },
    );
    let d = addNode(withShape(emptyDoc(), "a", { transform: { x: 100 } }), open);
    expect(combinableShapes(d, ["a", "p"])).toEqual(["a", "p"]);
    d = updateNode(d, "p", { style: { fill: "none" } });
    expect(combinableShapes(d, ["a", "p"])).toEqual(["a"]);
  });

  it("makes the result visible and unlocked", () => {
    let d = pair();
    d = updateNode(d, "a", { visible: false });
    d = updateNode(d, "b", { locked: true });
    const node = combineShapes(d, ["a", "b"], "union", { id: "u" })!.doc.nodes.u;
    expect(node.visible).toBe(true);
    expect(node.locked).toBe(false);
  });

  it("needs two shapes with an area", () => {
    const d = withShape(withShape(emptyDoc(), "a"), "l", { shape: "line" });
    expect(combinableShapes(d, ["a", "l"])).toEqual(["a"]);
    expect(() => combineShapes(d, ["a", "l"], "union")).toThrow(/two shapes/);
    expect(() => combineShapes(d, ["missing"], "union")).toThrow(/two shapes/);
  });

  it("returns null, changing nothing, when nothing would be left", () => {
    const d = withRect(withRect(emptyDoc(), "a", 10, 10), "b", 10, 10, { x: 100 });
    expect(combineShapes(d, ["a", "b"], "intersect")).toBeNull();
  });

  it("refuses an id that is taken", () => {
    expect(() => combineShapes(pair(), ["a", "b"], "union", { id: "a" })).toThrow(/exists/);
  });

  it("combines every kind of shape with an area", () => {
    let d = emptyDoc();
    // Every shape has an area except these, which are left out of combining.
    const noArea = ["line", "text"];
    for (const type of noArea) expect(shapes.get(type).outline, type).toBeUndefined();
    const types = shapes
      .all()
      .map((def) => def.type)
      .filter((t) => !noArea.includes(t));
    types.forEach((type, i) => {
      d = withShape(d, type, { shape: type, transform: { x: i * 20, y: i * 5 } });
    });
    const result = combineShapes(d, types, "union", { id: "u" })!;
    expect(result.doc.root).toEqual(["u"]);
    expect(validateDocument(result.doc)).toEqual([]);
  });

  it("produces a document that saves and loads", () => {
    let d = withShape(emptyDoc(), "c", { shape: "circle" });
    d = withShape(d, "r", { transform: { x: 30 } });
    const doc = combineShapes(d, ["c", "r"], "subtract", { id: "u" })!.doc;
    expect(parseProject(serializeProject(doc))).toEqual({ ok: true, value: doc });
  });
});

describe("animationsLostByCombine", () => {
  it("lists combined shapes with animation, and animated groups combining leaves empty", () => {
    let d = withGroup(emptyDoc(), "g");
    d = withShape(d, "a", { parent: "g" });
    d = withShape(d, "a2", { parent: "g", transform: { x: 10 } });
    d = withShape(d, "b");
    d = withShape(d, "c", { transform: { x: 10 } });
    d = animated(animated(d, "g"), "c");
    expect(animationsLostByCombine(d, ["a", "a2", "c"])).toEqual(["c", "g"]);
    // The group receiving the result is kept, so its animation stays.
    expect(animationsLostByCombine(d, ["a", "a2"])).toEqual([]);
    expect(animationsLostByCombine(d, [])).toEqual([]);
  });
});

describe("animatedGroupsChangedByCombine", () => {
  /** root: [a, g (spinning): [b, other]] */
  function scene() {
    let d = withShape(emptyDoc(), "a");
    d = withGroup(d, "g");
    d = withShape(d, "b", { parent: "g", transform: { x: 10 } });
    d = withShape(d, "other", { parent: "g", transform: { x: 50 } });
    return animated(d, "g");
  }

  it("lists an animated group the result moves out of, or into", () => {
    // The topmost shape, b, is in g: a's piece would start spinning with g.
    expect(animatedGroupsChangedByCombine(scene(), ["a", "b"])).toEqual(["g"]);
    // With a on top, the result leaves g: b's piece would stop spinning.
    let d = scene();
    d = withShape(d, "top", { transform: { x: 5 } });
    expect(animatedGroupsChangedByCombine(d, ["b", "top"])).toEqual(["g"]);
  });

  it("lists nothing when every shape is under the same animated groups", () => {
    expect(animatedGroupsChangedByCombine(scene(), ["b", "other"])).toEqual([]);
    expect(animatedGroupsChangedByCombine(scene(), [])).toEqual([]);
  });
});

describe("canCombine", () => {
  it("needs two shapes with an area that the selection reaches", () => {
    let d = withShape(withShape(emptyDoc(), "a"), "b");
    d = withShape(d, "l", { shape: "line" });
    expect(canCombine(d, ["a", "b"])).toBe(true);
    expect(canCombine(d, ["a", "l"])).toBe(false);
    expect(canCombine(d, ["a", "a"])).toBe(false);
    expect(canCombine(d, [])).toBe(false);
  });
});
