import { describe, expect, it } from "vitest";
import { posedWorldMatrix } from "@/core/animation/pose";
import { nodeValueAt } from "@/core/animation/sample";
import { getTrack } from "@/core/animation/tracks";
import type { AnimProp, KeyValue } from "@/core/animation/types";
import { apply } from "@/core/geometry/matrix";
import { sequentialIds } from "@/core/model/ids";
import { updateNode } from "@/core/model/tree";
import type { PrimoDocument } from "@/core/model/types";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { keyAt, keyMove, keyResize, keyStyle, poseFrame, poseOf, shownStyle } from "./auto-key";

/** A 100×60 rectangle "r" centered at (100, 100); 1 s animation, no delay. */
function rectDoc(): PrimoDocument {
  const doc = withShape(emptyDoc(), "r", { transform: { x: 100, y: 100 } });
  return updateNode(doc, "r", { geometry: { width: 100, height: 60, rx: 0 } });
}

const track = (doc: PrimoDocument, id: string, prop: AnimProp) =>
  getTrack(doc.nodes[id].animation, prop)?.keyframes.map((k) => [k.offset, k.value]);

const ids = () => sequentialIds("k");

describe("keyAt", () => {
  it("a new track gets a 0% key at rest as well as the new key", () => {
    const doc = keyAt(rectDoc(), "r", "translate", { x: 40, y: 0 }, 500, ids());
    expect(track(doc, "r", "translate")).toEqual([
      [0, { x: 0, y: 0 }],
      [0.5, { x: 40, y: 0 }],
    ]);
  });

  it("an existing track keeps its keys: the key at the playhead is added or replaced", () => {
    const newId = ids();
    let doc = keyAt(rectDoc(), "r", "rotate", 90, 500, newId);
    doc = keyAt(doc, "r", "rotate", 45, 500, newId);
    doc = keyAt(doc, "r", "rotate", 180, 750, newId);
    expect(track(doc, "r", "rotate")).toEqual([
      [0, 0],
      [0.5, 45],
      [0.75, 180],
    ]);
  });

  it("keys 0% alone at the start, and 100% at the end of a cycle", () => {
    expect(track(keyAt(rectDoc(), "r", "opacity", 0.5, 0, ids()), "r", "opacity")).toEqual([
      [0, 0.5],
    ]);
    expect(track(keyAt(rectDoc(), "r", "opacity", 0.5, 1000, ids()), "r", "opacity")).toEqual([
      [0, 1],
      [1, 0.5],
    ]);
  });

  it("leaves the document alone for a missing node", () => {
    const doc = rectDoc();
    expect(keyAt(doc, "nope", "rotate", 1, 0, ids())).toBe(doc);
  });
});

describe("keyMove", () => {
  it("dragging at 0.5 s keys translate at 50%, and the shape passes through the dropped spot", () => {
    const doc = keyMove(rectDoc(), ["r"], { x: 60, y: -20 }, 500, ids());
    expect(track(doc, "r", "translate")).toEqual([
      [0, { x: 0, y: 0 }],
      [0.5, { x: 60, y: -20 }],
    ]);
    expect(apply(posedWorldMatrix(doc, "r", 500), { x: 0, y: 0 })).toEqual({ x: 160, y: 80 });
    // The resting pose doesn't move.
    expect(doc.nodes.r.transform).toMatchObject({ x: 100, y: 100 });
  });

  it("adds to the pose at the playhead, inside a turned and animated group", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 50, y: 50, rotation: 90 } });
    doc = withShape(doc, "r", { parent: "g" });
    doc = keyAt(doc, "g", "scale", { x: 2, y: 2 }, 500, ids());
    doc = keyAt(doc, "r", "translate", { x: 5, y: 0 }, 500, ids());
    const before = apply(posedWorldMatrix(doc, "r", 500), { x: 0, y: 0 });
    const moved = keyMove(doc, ["r"], { x: 10, y: 0 }, 500, ids());
    const after = apply(posedWorldMatrix(moved, "r", 500), { x: 0, y: 0 });
    expect(after.x - before.x).toBeCloseTo(10, 9);
    expect(after.y - before.y).toBeCloseTo(0, 9);
  });
});

describe("at a boundary between cycles", () => {
  it("a move adds to the 100% value it replaces, not the next cycle's 0%", () => {
    let doc = keyAt(rectDoc(), "r", "translate", { x: 100, y: 0 }, 1000, ids());
    expect(track(doc, "r", "translate")).toEqual([
      [0, { x: 0, y: 0 }],
      [1, { x: 100, y: 0 }],
    ]);
    // The default timing repeats forever: 1 s is the end of the first cycle.
    doc = keyMove(doc, ["r"], { x: 10, y: 0 }, 1000, ids());
    expect(track(doc, "r", "translate")?.at(-1)).toEqual([1, { x: 110, y: 0 }]);
  });
});

describe("keyResize", () => {
  const scaleOf = (doc: PrimoDocument) => nodeValueAt(doc.nodes.r, "scale", 500);

  it("a handle keys the scale so its edge lands on the pointer, about the center", () => {
    // The right edge is at x = 150; to 200 doubles the half-width.
    const doc = keyResize(rectDoc(), "r", { handle: "e", pointer: { x: 200, y: 100 } }, 500, ids());
    expect(scaleOf(doc)).toEqual({ x: 2, y: 1 });
    expect(track(doc, "r", "translate")).toBeUndefined();
  });

  it("Shift, or a fixed-aspect shape, scales both axes alike", () => {
    const input = { handle: "e" as const, pointer: { x: 200, y: 100 }, keepAspect: true };
    expect(scaleOf(keyResize(rectDoc(), "r", input, 500, ids()))).toEqual({ x: 2, y: 2 });
    const circle = withShape(emptyDoc(), "r", { shape: "circle", transform: { x: 100, y: 100 } });
    const edge = poseOf(circle, "r", 500).box!;
    const doc = keyResize(
      circle,
      "r",
      { handle: "e", pointer: { x: 100 + (edge.x + edge.width) * 3, y: 100 } },
      500,
      ids(),
    );
    const s = nodeValueAt(doc.nodes.r, "scale", 500) as { x: number; y: number };
    expect(s.x).toBeCloseTo(3, 9);
    expect(s.y).toBeCloseTo(3, 9);
  });

  it("works on the pose at the playhead: a turned shape scales along its turned axes", () => {
    let doc = keyAt(rectDoc(), "r", "rotate", 90, 500, ids());
    // Turned a quarter, the "e" handle (local right) is below the center.
    const handle = apply(poseFrame(poseOf(doc, "r", 500)), { x: 50, y: 0 });
    expect(handle.x).toBeCloseTo(100, 9);
    expect(handle.y).toBeCloseTo(150, 9);
    doc = keyResize(doc, "r", { handle: "e", pointer: { x: 100, y: 175 } }, 500, ids());
    const s = scaleOf(doc) as { x: number; y: number };
    expect(s.x).toBeCloseTo(1.5, 9);
    expect(s.y).toBeCloseTo(1, 9);
  });

  it("never flips the shape: past its center, a side shrinks to 1 unit", () => {
    const doc = keyResize(rectDoc(), "r", { handle: "w", pointer: { x: 180, y: 100 } }, 500, ids());
    expect(scaleOf(doc)).toEqual({ x: 0.01, y: 1 });
  });
});

describe("keyStyle and shownStyle", () => {
  const styled = (style: Record<string, unknown>) => updateNode(rectDoc(), "r", { style });

  it("keys fill, stroke and opacity; opacity as a share of the resting opacity", () => {
    const doc = keyStyle(
      styled({ fill: "#ff0000", stroke: "#000000", opacity: 0.8 }),
      ["r"],
      { fill: "#00ff00", stroke: "#0000ff", opacity: 0.4 },
      500,
      ids(),
    );
    const at = (prop: AnimProp): KeyValue | undefined => track(doc, "r", prop)?.at(-1)?.[1];
    expect(at("fill")).toBe("#00ff00");
    expect(at("stroke")).toBe("#0000ff");
    expect(at("opacity")).toBeCloseTo(0.5, 9);
    expect(doc.nodes.r.kind === "shape" && doc.nodes.r.style).toMatchObject({
      fill: "#ff0000",
      opacity: 0.8,
    });
    expect(shownStyle(doc, "r", 500)).toEqual({ fill: "#00ff00", stroke: "#0000ff", opacity: 0.4 });
    expect(shownStyle(doc, "r", 0)).toEqual({ fill: "#ff0000", stroke: "#000000", opacity: 0.8 });
  });

  it("an opacity above the resting one keys 1; with a resting opacity of 0 it sets it", () => {
    const above = keyStyle(styled({ opacity: 0.5 }), ["r"], { opacity: 0.9 }, 500, ids());
    expect(track(above, "r", "opacity")?.at(-1)?.[1]).toBe(1);
    const zero = keyStyle(styled({ opacity: 0 }), ["r"], { opacity: 0.7 }, 500, ids());
    expect(track(zero, "r", "opacity")).toBeUndefined();
    expect(zero.nodes.r.kind === "shape" && zero.nodes.r.style.opacity).toBe(0.7);
  });

  it("a gradient fill or stroke isn't keyed from a colour, and groups are skipped", () => {
    const gradient = {
      kind: "linear",
      angle: 0,
      stops: [
        { offset: 0, color: "#000000", opacity: 1 },
        { offset: 1, color: "#ffffff", opacity: 1 },
      ],
    };
    const doc = keyStyle(
      withGroup(styled({ fill: gradient, stroke: gradient }), "g"),
      ["r", "g"],
      { fill: "#00ff00", stroke: "#0000ff" },
      500,
      ids(),
    );
    expect(track(doc, "r", "fill")).toBeUndefined();
    expect(track(doc, "r", "stroke")).toBeUndefined();
    expect(doc.nodes.g.animation.tracks).toEqual([]);
    expect(shownStyle(doc, "r", 500)).toMatchObject({ fill: null, stroke: null });
    expect(shownStyle(doc, "g", 500)).toBeNull();
  });
});
