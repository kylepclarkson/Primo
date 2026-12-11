import { z } from "zod";
import { center } from "../geometry/bbox";
import { nearestOnCubic, nearestOnLine, splitCubic } from "../geometry/bezier";
import {
  formatPathData,
  mapSubpaths,
  minNodes,
  segmentAt,
  subpathsBounds,
  type PathNode,
  type Subpath,
} from "../geometry/path-data";
import { add, sub, type Vec2 } from "../geometry/vec";
import { defineShape, type VertexEdit, type VertexRef } from "./types";

export type FillRule = "nonzero" | "evenodd";

/**
 * A custom shape made with the pen tool: one or more subpaths (separate
 * pieces, or holes), each made of straight and cubic Bézier segments. The
 * fill rule decides which overlapping areas are holes.
 */
export interface PathGeometry {
  subpaths: Subpath[];
  fillRule: FillRule;
}

const point = z.strictObject({ x: z.number().finite(), y: z.number().finite() });

const pathNode = z.strictObject({
  x: z.number().finite(),
  y: z.number().finite(),
  in: point.optional(),
  out: point.optional(),
});

const subpath = z
  .strictObject({ nodes: z.array(pathNode), closed: z.boolean() })
  .refine((s) => s.nodes.length >= minNodes(s.closed), {
    message: "A closed path needs at least 3 points, an open one at least 2",
    path: ["nodes"],
  });

/**
 * Geometry for `subpaths`, shifted so its bounds are centered on (0,0).
 * `center` is where that center was: callers place the node there (or add it
 * to the node's position) so the path doesn't move on screen.
 */
export function centeredPath(
  subpaths: readonly Subpath[],
  fillRule: FillRule = "nonzero",
): { geometry: PathGeometry; center: Vec2 } {
  const c = center(subpathsBounds(subpaths));
  return { geometry: { subpaths: mapSubpaths(subpaths, (p) => sub(p, c)), fillRule }, center: c };
}

/** A path through `points` (straight segments), centered on (0,0). */
export const pathFromPoints = (points: readonly Vec2[], closed: boolean) =>
  centeredPath([{ nodes: points.map((p) => ({ x: p.x, y: p.y })), closed }]);

/** Re-center edited subpaths; `shift` is how far the center moved. */
function recentered(g: PathGeometry, subpaths: readonly Subpath[]): VertexEdit<PathGeometry> {
  const { geometry, center: shift } = centeredPath(subpaths, g.fillRule);
  return { geometry, shift };
}

/** `g`'s subpaths with subpath `i` replaced by `f(subpath)`. */
/** How close to a segment's end (as a parameter) a split is refused. */
const SPLIT_EPSILON = 1e-6;

const withSubpath = (g: PathGeometry, i: number, f: (s: Subpath) => Subpath): Subpath[] =>
  g.subpaths.map((s, j) => (j === i ? f(s) : s));

const unchanged = (g: PathGeometry): VertexEdit<PathGeometry> => ({
  geometry: g,
  shift: { x: 0, y: 0 },
});

const exists = (g: PathGeometry, ref: VertexRef) =>
  ref.subpath >= 0 &&
  ref.subpath < g.subpaths.length &&
  ref.index >= 0 &&
  ref.index < g.subpaths[ref.subpath].nodes.length;

const canRemove = (g: PathGeometry, ref: VertexRef) => {
  if (!exists(g, ref)) return false;
  const s = g.subpaths[ref.subpath];
  return s.nodes.length > minNodes(s.closed);
};

export const path = defineShape<PathGeometry>({
  type: "path",
  label: "Custom shape",
  icon: "M4 18L9 5l6 9l5-6",
  schema: z.strictObject({
    subpaths: z.array(subpath).min(1),
    fillRule: z.enum(["nonzero", "evenodd"]),
  }),
  // Drawn with the pen tool, not by dragging out a box.
  tools: [],
  fixedAspect: false,
  example: () => ({
    subpaths: [
      {
        nodes: [
          { x: 0, y: -30 },
          { x: 35, y: 30 },
          { x: -10, y: 10 },
          { x: -35, y: 20 },
        ],
        closed: true,
      },
    ],
    fillRule: "nonzero",
  }),
  bounds: (g) => subpathsBounds(g.subpaths),
  /** Stretch every anchor and handle to the new size, centered on (0,0). */
  resize: (g, width, height) => {
    const bb = subpathsBounds(g.subpaths);
    return {
      ...g,
      subpaths: mapSubpaths(g.subpaths, (p) => ({
        x: bb.width === 0 ? 0 : ((p.x - bb.x) / bb.width - 0.5) * width,
        y: bb.height === 0 ? 0 : ((p.y - bb.y) / bb.height - 0.5) * height,
      })),
    };
  },
  toElement: (g) => ({
    tag: "path",
    attrs: {
      d: formatPathData(g.subpaths),
      ...(g.fillRule === "evenodd" ? { "fill-rule": "evenodd" } : {}),
    },
  }),
  supportsDraw: true,
  // A path with no closed piece is a line, so it has no fill.
  defaultStyle: (g) => (g.subpaths.some((s) => s.closed) ? {} : { fill: "none" }),
  params: [],
  vertices: {
    subpaths: (g) => g.subpaths,

    move(g, ref, part, p) {
      if (!exists(g, ref)) return unchanged(g);
      return recentered(
        g,
        withSubpath(g, ref.subpath, (s) => ({
          ...s,
          nodes: s.nodes.map((n, j) => {
            if (j !== ref.index) return n;
            if (part !== "anchor") return { ...n, [part]: { x: p.x, y: p.y } };
            // The handles travel with their anchor.
            const d = sub(p, n);
            const moved: PathNode = { x: p.x, y: p.y };
            if (n.in) moved.in = add(n.in, d);
            if (n.out) moved.out = add(n.out, d);
            return moved;
          }),
        })),
      );
    },

    nearest(g, ref, p) {
      if (!exists(g, ref)) return 0;
      const { from, to, curve } = segmentAt(g.subpaths[ref.subpath], ref.index);
      return curve ? nearestOnCubic(curve, p) : nearestOnLine(from, to, p);
    },

    split(g, ref, t) {
      if (!exists(g, ref)) return unchanged(g);
      const s = g.subpaths[ref.subpath];
      const last = s.nodes.length - 1;
      // An open subpath has no segment after its last anchor.
      if (!s.closed && ref.index === last) return unchanged(g);
      // At either end the new point would sit on an existing one.
      if (!(t > SPLIT_EPSILON && t < 1 - SPLIT_EPSILON)) return unchanged(g);
      const next = (ref.index + 1) % s.nodes.length;
      const { from, to, curve } = segmentAt(s, ref.index);
      const nodes = [...s.nodes];
      let added: PathNode;
      if (curve) {
        const [[, a, d, m], [, e, c]] = splitCubic(curve, t);
        // The halves keep the original curve exactly. A missing handle stays
        // missing: splitting puts its new value on the anchor itself.
        if (from.out) nodes[ref.index] = { ...from, out: a };
        if (to.in) nodes[next] = { ...nodes[next], in: c };
        added = { x: m.x, y: m.y, in: d, out: e };
      } else {
        added = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      }
      nodes.splice(ref.index + 1, 0, added);
      return recentered(
        g,
        withSubpath(g, ref.subpath, () => ({ ...s, nodes })),
      );
    },

    canRemove,

    remove(g, ref) {
      if (!canRemove(g, ref)) return unchanged(g);
      return recentered(
        g,
        withSubpath(g, ref.subpath, (s) => ({
          ...s,
          nodes: s.nodes.filter((_, j) => j !== ref.index),
        })),
      );
    },
  },
});
