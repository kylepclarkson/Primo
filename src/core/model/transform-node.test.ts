import { describe, expect, it } from "vitest";
import { center, type Rect } from "../geometry/bbox";
import { HANDLE_DIRECTIONS, HANDLE_IDS, type HandleId } from "../geometry/handles";
import { apply, fromTransform, invert, type Transform } from "../geometry/matrix";
import { add, rotate, type Vec2 } from "../geometry/vec";
import { deepFreeze, emptyDoc, withGroup, withShape } from "../testing";
import { parentWorldMatrix, worldMatrix } from "./selectors";
import { localBounds, resizeNode, rotateNode, rotationPivot } from "./transform-node";
import { shiftZMany } from "./tree";
import type { NodeId, PrimoDocument, ShapeNode } from "./types";

const shapeAt = (doc: PrimoDocument, id: NodeId): ShapeNode => {
  const node = doc.nodes[id];
  if (node?.kind !== "shape") throw new Error(`${id} is not a shape`);
  return node;
};

/** A point on the node's bounds (dir −1, 0 or +1 per axis) in its parent space. */
function boundsPoint(doc: PrimoDocument, id: NodeId, dir: { x: number; y: number }): Vec2 {
  const b = localBounds(doc, id) as Rect;
  const c = center(b);
  const local = { x: c.x + (dir.x * b.width) / 2, y: c.y + (dir.y * b.height) / 2 };
  return apply(fromTransform(doc.nodes[id].transform), local);
}

/** The same point in artboard space. */
const worldPoint = (doc: PrimoDocument, id: NodeId, dir: { x: number; y: number }): Vec2 =>
  apply(parentWorldMatrix(doc, id), boundsPoint(doc, id, dir));

const opposite = (h: HandleId) => ({ x: -HANDLE_DIRECTIONS[h].x, y: -HANDLE_DIRECTIONS[h].y });

function expectClose(a: Vec2, b: Vec2, digits = 6) {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
}

/** Pointer that drags handle `h` outwards by (20, 12) along the node's rotated axes. */
function pointerFor(doc: PrimoDocument, id: NodeId, h: HandleId): Vec2 {
  const d = HANDLE_DIRECTIONS[h];
  const t = doc.nodes[id].transform;
  return add(boundsPoint(doc, id, d), rotate({ x: d.x * 20, y: d.y * 12 }, t.rotation));
}

const rotatedRect = (transform: Partial<Transform> = { x: 200, y: 150, rotation: 30 }) =>
  deepFreeze(withShape(emptyDoc(), "r", { transform }));

describe("resizeNode on a rotated shape", () => {
  it.each(HANDLE_IDS)("keeps the opposite side fixed and follows the pointer (%s)", (h) => {
    const doc = rotatedRect();
    const pointer = pointerFor(doc, "r", h);
    const next = resizeNode(doc, "r", { handle: h, pointer });

    expectClose(boundsPoint(next, "r", opposite(h)), boundsPoint(doc, "r", opposite(h)));
    expectClose(boundsPoint(next, "r", HANDLE_DIRECTIONS[h]), pointer);
    const before = shapeAt(doc, "r").geometry as { width: number; height: number };
    const after = shapeAt(next, "r").geometry as { width: number; height: number };
    expect(after.width).toBeCloseTo(before.width + (HANDLE_DIRECTIONS[h].x === 0 ? 0 : 20));
    expect(after.height).toBeCloseTo(before.height + (HANDLE_DIRECTIONS[h].y === 0 ? 0 : 12));
  });

  it("changes geometry, never scale or stroke width", () => {
    const doc = rotatedRect();
    const next = resizeNode(doc, "r", { handle: "se", pointer: pointerFor(doc, "r", "se") });
    expect(next.nodes.r.transform).toMatchObject({ rotation: 30, scaleX: 1, scaleY: 1 });
    expect(shapeAt(next, "r").style).toEqual(shapeAt(doc, "r").style);
  });

  it("works for a mirrored, scaled shape", () => {
    const doc = rotatedRect({ x: 100, y: 100, rotation: -60, scaleX: -2, scaleY: 0.5 });
    for (const h of HANDLE_IDS) {
      const next = resizeNode(doc, "r", { handle: h, pointer: { x: 10, y: 20 } });
      expectClose(boundsPoint(next, "r", opposite(h)), boundsPoint(doc, "r", opposite(h)));
    }
  });

  it("Shift keeps the aspect ratio", () => {
    const doc = rotatedRect({ x: 0, y: 0 });
    const next = resizeNode(doc, "r", { handle: "e", pointer: { x: 100, y: 0 }, keepAspect: true });
    const g = shapeAt(next, "r").geometry as { width: number; height: number };
    const g0 = shapeAt(doc, "r").geometry as { width: number; height: number };
    expect(g.width / g.height).toBeCloseTo(g0.width / g0.height);
  });

  it("always keeps a circle round", () => {
    const doc = withShape(emptyDoc(), "c", { shape: "circle" });
    const next = resizeNode(doc, "c", { handle: "se", pointer: { x: 200, y: 60 } });
    const b = localBounds(next, "c")!;
    expect(b.width).toBeCloseTo(b.height);
    expect(b.width).toBeGreaterThan(localBounds(doc, "c")!.width);
  });

  it("anchors correctly for a shape inside a rotated, scaled group", () => {
    let doc = withGroup(emptyDoc(), "g", {
      transform: { x: 80, y: 40, rotation: 45, scaleX: 2, scaleY: 2 },
    });
    doc = withShape(doc, "r", { parent: "g", transform: { x: 10, y: -5, rotation: 20 } });
    for (const h of HANDLE_IDS) {
      const pointerWorld = { x: 300, y: 260 };
      const pointer = apply(invert(parentWorldMatrix(doc, "r")), pointerWorld);
      const next = resizeNode(doc, "r", { handle: h, pointer });
      expectClose(worldPoint(next, "r", opposite(h)), worldPoint(doc, "r", opposite(h)));
    }
  });

  it("leaves the document alone when the shape rejects the geometry", () => {
    const doc = withShape(emptyDoc(), "r");
    const next = resizeNode(doc, "r", { handle: "e", pointer: { x: Infinity, y: 0 } });
    expect(next).toBe(doc);
  });
});

describe("resizeNode on paths and groups", () => {
  it("moves a path's points instead of scaling it", () => {
    const doc = withShape(emptyDoc(), "p", { shape: "path", transform: { x: 50, y: 50 } });
    const before = localBounds(doc, "p")!;
    const next = resizeNode(doc, "p", { handle: "e", pointer: pointerFor(doc, "p", "e") });
    expect(next.nodes.p.transform.scaleX).toBe(1);
    expect(localBounds(next, "p")!.width).toBeCloseTo(before.width + 20);
    expectClose(boundsPoint(next, "p", { x: -1, y: 0 }), boundsPoint(doc, "p", { x: -1, y: 0 }));
  });

  /** A rotated group whose children sit off its origin, so its bounds aren't centered. */
  function offCenterGroup(): PrimoDocument {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 100, y: 100, rotation: 25 } });
    doc = withShape(doc, "a", { parent: "g", transform: { x: 40, y: 10 } });
    doc = withShape(doc, "b", { parent: "g", shape: "star", transform: { x: 120, y: 60 } });
    return deepFreeze(doc);
  }

  it.each(HANDLE_IDS)("scales a group and keeps the opposite side fixed (%s)", (h) => {
    const doc = offCenterGroup();
    const pointer = pointerFor(doc, "g", h);
    const next = resizeNode(doc, "g", { handle: h, pointer });
    expectClose(boundsPoint(next, "g", opposite(h)), boundsPoint(doc, "g", opposite(h)));
    expectClose(boundsPoint(next, "g", HANDLE_DIRECTIONS[h]), pointer);
    // Children are untouched: the group's scale does the work.
    expect(next.nodes.a).toBe(doc.nodes.a);
    const b = localBounds(doc, "g")!;
    const t = next.nodes.g.transform;
    expect(t.scaleX).toBeCloseTo(HANDLE_DIRECTIONS[h].x === 0 ? 1 : (b.width + 20) / b.width);
    expect(t.scaleY).toBeCloseTo(HANDLE_DIRECTIONS[h].y === 0 ? 1 : (b.height + 12) / b.height);
  });

  it("leaves an empty group alone", () => {
    const doc = withGroup(emptyDoc(), "g");
    expect(resizeNode(doc, "g", { handle: "se", pointer: { x: 10, y: 10 } })).toBe(doc);
  });
});

describe("rotateNode", () => {
  it("turns a group about the center of its bounds", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 100, y: 100 } });
    doc = withShape(doc, "a", { parent: "g", transform: { x: 60, y: 30 } });
    const pivot = rotationPivot(doc, "g");
    const next = rotateNode(doc, "g", 90);
    expect(next.nodes.g.transform.rotation).toBe(90);
    expectClose(rotationPivot(next, "g"), pivot);
    // The child's world center swung around the pivot by 90°.
    const before = apply(worldMatrix(doc, "a"), { x: 0, y: 0 });
    const after = apply(worldMatrix(next, "a"), { x: 0, y: 0 });
    expectClose(after, add(pivot, rotate({ x: before.x - pivot.x, y: before.y - pivot.y }, 90)));
  });

  it("keeps a shape's origin, which is its center", () => {
    const doc = withShape(emptyDoc(), "r", { transform: { x: 30, y: 40 } });
    expect(rotateNode(doc, "r", -45).nodes.r.transform).toMatchObject({
      x: 30,
      y: 40,
      rotation: -45,
    });
  });

  it("rotates an empty group about its origin", () => {
    const doc = withGroup(emptyDoc(), "g", { transform: { x: 5, y: 6 } });
    expect(rotateNode(doc, "g", 10).nodes.g.transform).toMatchObject({ x: 5, y: 6, rotation: 10 });
  });
});

describe("shiftZMany", () => {
  const four = () => {
    let doc = emptyDoc();
    for (const id of ["a", "b", "c", "d"]) doc = withShape(doc, id);
    return deepFreeze(doc);
  };

  it("moves neighbours together", () => {
    expect(shiftZMany(four(), ["b", "c"], 1).root).toEqual(["a", "d", "b", "c"]);
    expect(shiftZMany(four(), ["b", "c"], -1).root).toEqual(["b", "c", "a", "d"]);
    expect(shiftZMany(four(), ["a", "c"], 1).root).toEqual(["b", "a", "d", "c"]);
  });

  it("stops at the ends without reordering the selection", () => {
    const doc = four();
    expect(shiftZMany(doc, ["c", "d"], 1)).toBe(doc);
    expect(shiftZMany(doc, ["a", "b"], -1)).toBe(doc);
    expect(shiftZMany(doc, ["b", "d"], 1).root).toEqual(["a", "c", "b", "d"]);
  });

  it("works inside groups", () => {
    let doc = withGroup(emptyDoc(), "g");
    for (const id of ["x", "y", "z"]) doc = withShape(doc, id, { parent: "g" });
    const next = shiftZMany(doc, ["x"], 1);
    expect(next.nodes.g.kind === "group" && next.nodes.g.children).toEqual(["y", "x", "z"]);
  });
});
