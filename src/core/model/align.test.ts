import { describe, expect, it } from "vitest";
import type { Rect } from "../geometry/bbox";
import { deepFreeze, emptyDoc, withGroup } from "../testing";
import {
  alignNodes,
  alignsToArtboard,
  canAlign,
  canDistribute,
  distributeNodes,
  type AlignEdge,
} from "./align";
import { createShapeNode } from "./defaults";
import { boundsIn } from "./selectors";
import { addNode, updateNode } from "./tree";
import type { NodeId, PrimoDocument, Transform } from "./types";

/** Add a rect of the given size. */
function rect(
  doc: PrimoDocument,
  id: NodeId,
  width: number,
  height: number,
  transform: Partial<Transform> = {},
  parent: NodeId | null = null,
): PrimoDocument {
  const node = createShapeNode("rect", { width, height, rx: 0 }, { id, transform });
  return addNode(doc, node, { parent });
}

const box = (doc: PrimoDocument, id: NodeId): Rect => boundsIn(doc, id)!;

function expectRect(actual: Rect, expected: Partial<Rect>) {
  for (const [key, value] of Object.entries(expected)) {
    expect(actual[key as keyof Rect], key).toBeCloseTo(value);
  }
}

/** Two rects of different sizes: a (40×20 at 100, 100) and b (80×60 at 300, 250). */
const pair = () =>
  deepFreeze(
    rect(rect(emptyDoc(), "a", 40, 20, { x: 100, y: 100 }), "b", 80, 60, { x: 300, y: 250 }),
  );

describe("alignNodes", () => {
  // The pair's combined bounds: x 80 to 340, y 90 to 280.
  it.each<[AlignEdge, Partial<Rect>, Partial<Rect>]>([
    ["left", { x: 80 }, { x: 80 }],
    ["right", { x: 300 }, { x: 260 }],
    ["center", { x: 190 }, { x: 170 }],
    ["top", { y: 90 }, { y: 90 }],
    ["bottom", { y: 260 }, { y: 220 }],
    ["middle", { y: 175 }, { y: 155 }],
  ])("aligns %s to the selection's bounds", (edge, a, b) => {
    const doc = alignNodes(pair(), ["a", "b"], edge);
    expectRect(box(doc, "a"), a);
    expectRect(box(doc, "b"), b);
    // Only the aligned axis moves.
    const other = edge === "left" || edge === "center" || edge === "right" ? "y" : "x";
    expect(box(doc, "a")[other]).toBeCloseTo(box(pair(), "a")[other]);
  });

  it("aligns one node to the artboard", () => {
    const doc = pair();
    const { width, height } = doc.artboard;
    expectRect(box(alignNodes(doc, ["b"], "right"), "b"), { x: width - 80 });
    expectRect(box(alignNodes(doc, ["b"], "bottom"), "b"), { y: height - 60 });
    expectRect(box(alignNodes(doc, ["b"], "center"), "b"), { x: width / 2 - 40 });
  });

  it("uses the visual bounds of rotated shapes", () => {
    // A 40×20 rect turned 90° is 20 wide and 40 tall.
    let doc = rect(emptyDoc(), "a", 40, 20, { x: 100, y: 100, rotation: 90 });
    doc = rect(doc, "b", 10, 10, { x: 200, y: 200 });
    doc = alignNodes(doc, ["a", "b"], "top");
    expectRect(box(doc, "a"), { y: 80, height: 40 });
    expectRect(box(doc, "b"), { y: 80 });
  });

  it("moves nodes inside rotated, scaled groups by their bounds on the artboard", () => {
    let doc = withGroup(emptyDoc(), "g", {
      transform: { x: 200, y: 200, rotation: 30, scaleX: 2, scaleY: 2 },
    });
    doc = rect(doc, "inner", 20, 10, { x: 5, y: -3, rotation: 10 }, "g");
    doc = rect(doc, "outer", 30, 30, { x: 50, y: 60 });
    const before = box(doc, "inner");
    doc = alignNodes(doc, ["inner", "outer"], "left");
    expect(box(doc, "inner").x).toBeCloseTo(box(doc, "outer").x);
    expect(box(doc, "inner").y).toBeCloseTo(before.y);
    expect(box(doc, "inner").width).toBeCloseTo(before.width);
    expect(doc.nodes.inner.transform.rotation).toBe(10);
  });

  it("aligns a group by the bounds of everything in it", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 100, y: 100 } });
    doc = rect(doc, "x", 10, 10, { x: -20 }, "g");
    doc = rect(doc, "y", 10, 10, { x: 40 }, "g");
    doc = alignNodes(doc, ["g"], "left");
    expectRect(box(doc, "g"), { x: 0, width: 70 });
  });

  it("counts locked nodes in the bounds but never moves them", () => {
    const doc = updateNode(pair(), "b", { locked: true });
    const next = alignNodes(doc, ["a", "b"], "right");
    expect(next.nodes.b).toBe(doc.nodes.b);
    expectRect(box(next, "a"), { x: 300 });
    expect(canAlign(doc, ["b"])).toBe(false);
    expect(canAlign(doc, ["a", "b"])).toBe(true);
  });

  it("leaves nodes inside a locked group alone", () => {
    let doc = withGroup(emptyDoc(), "g");
    doc = rect(doc, "x", 10, 10, {}, "g");
    doc = updateNode(doc, "g", { locked: true });
    expect(canAlign(doc, ["x"])).toBe(false);
    expect(alignNodes(doc, ["x"], "left")).toBe(doc);
  });

  it("skips a node selected along with its group, and empty groups", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 100, y: 100 } });
    doc = rect(doc, "x", 10, 10, {}, "g");
    doc = withGroup(doc, "empty");
    const next = alignNodes(doc, ["g", "x", "empty"], "left");
    // Only g counts, so it aligns to the artboard and x moves with it.
    expectRect(box(next, "x"), { x: 0 });
    expect(next.nodes.x).toBe(doc.nodes.x);
    expect(canAlign(doc, ["empty"])).toBe(false);
    expect(alignsToArtboard(doc, ["g", "x", "empty"])).toBe(true);
    expect(alignsToArtboard(doc, ["g", "empty"])).toBe(true);
    expect(alignsToArtboard(doc, ["empty"])).toBe(false);
  });
});

describe("distributeNodes", () => {
  /** Three rects of different widths, unevenly spaced, listed out of order. */
  const row = () => {
    let doc = rect(emptyDoc(), "a", 20, 10, { x: 10, y: 0 });
    doc = rect(doc, "c", 40, 10, { x: 200, y: 30 });
    doc = rect(doc, "b", 10, 10, { x: 40, y: 50 });
    doc = rect(doc, "d", 30, 10, { x: 120, y: 5 });
    return deepFreeze(doc);
  };

  it("makes the gaps between bounds equal, keeping the ends in place", () => {
    const doc = row();
    const next = distributeNodes(doc, ["c", "a", "d", "b"], "x");
    const [a, b, d, c] = ["a", "b", "d", "c"].map((id) => box(next, id));
    expect(a.x).toBeCloseTo(0);
    expect(c.x).toBeCloseTo(180);
    const gaps = [b.x - (a.x + a.width), d.x - (b.x + b.width), c.x - (d.x + d.width)];
    for (const gap of gaps) expect(gap).toBeCloseTo((180 - 20 - 10 - 30) / 3);
    // Nothing moves vertically.
    for (const id of ["a", "b", "c", "d"]) expect(box(next, id).y).toBeCloseTo(box(doc, id).y);
  });

  it("works vertically", () => {
    let doc = rect(emptyDoc(), "a", 10, 10, { y: 0 });
    doc = rect(doc, "b", 10, 30, { y: 20 });
    doc = rect(doc, "c", 10, 10, { y: 100 });
    doc = distributeNodes(doc, ["a", "b", "c"], "y");
    expectRect(box(doc, "b"), { y: (5 + 95) / 2 - 15 });
  });

  it("needs three unlocked nodes, and leaves locked ones out", () => {
    let doc = row();
    expect(canDistribute(doc, ["a", "b"])).toBe(false);
    expect(distributeNodes(doc, ["a", "b"], "x")).toBe(doc);
    doc = updateNode(doc, "b", { locked: true });
    expect(canDistribute(doc, ["a", "b", "c"])).toBe(false);
    const next = distributeNodes(doc, ["a", "b", "c", "d"], "x");
    expect(next.nodes.b).toBe(doc.nodes.b);
    const [a, d, c] = ["a", "d", "c"].map((id) => box(next, id));
    expect(d.x - (a.x + a.width)).toBeCloseTo(c.x - (d.x + d.width));
  });
});
