import { z } from "zod";
import { center } from "../geometry/bbox";
import { nearestOnCubic, nearestOnLine, splitCubic } from "../geometry/bezier";
import {
  formatPathData,
  hasHandles,
  isSmooth,
  mapSubpaths,
  minNodes,
  segmentAt,
  subpathsBounds,
  type FillRule,
  type PathNode,
  type Subpath,
} from "../geometry/path-data";
import { add, distance, length, scale, sub, type Vec2 } from "../geometry/vec";
import { defineShape, type VertexEdit, type VertexRef } from "./types";

export type { FillRule } from "../geometry/path-data";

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

/**
 * A path through `points` (with their curve handles, if any), centered on
 * (0,0). An open path drops the handles at its ends that belong to no segment.
 */
export const pathFromPoints = (points: readonly PathNode[], closed: boolean) =>
  centeredPath([closed ? { nodes: [...points], closed } : openSubpath(points)]);

/** Re-center edited subpaths; `shift` is how far the center moved. */
function recentered(g: PathGeometry, subpaths: readonly Subpath[]): VertexEdit<PathGeometry> {
  const { geometry, center: shift } = centeredPath(subpaths, g.fillRule);
  return { geometry, shift };
}

/** How close to a segment's end (as a parameter) a split is refused. */
const SPLIT_EPSILON = 1e-6;

/** `g`'s subpaths with subpath `i` replaced by `f(subpath)`. */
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

/** `n` without its incoming or outgoing handle. */
function withoutHandle(n: PathNode, part: "in" | "out"): PathNode {
  const rest = { ...n };
  delete rest[part];
  return rest;
}

/**
 * An open subpath of `nodes`: its first point's incoming handle and its last
 * point's outgoing handle belong to no segment, so they are dropped.
 */
function openSubpath(nodes: readonly PathNode[]): Subpath {
  const out = [...nodes];
  out[0] = withoutHandle(out[0], "in");
  out[out.length - 1] = withoutHandle(out[out.length - 1], "out");
  return { nodes: out, closed: false };
}

/** `v` scaled to length 1, or null if it has no length. */
function unit(v: Vec2): Vec2 | null {
  const l = length(v);
  return l === 0 ? null : scale(v, 1 / l);
}

/**
 * `n` with handle `part` at `p`. With `linked`, its other handle (if any)
 * turns to stay opposite, keeping its length.
 */
function withHandle(n: PathNode, part: "in" | "out", p: Vec2, linked: boolean): PathNode {
  const moved: PathNode = { ...n, [part]: { x: p.x, y: p.y } };
  const other = part === "in" ? "out" : "in";
  const away = unit(sub(n, p));
  const held = n[other];
  if (linked && held && away) moved[other] = add(n, scale(away, distance(held, n)));
  return moved;
}

/** See `VertexAccess.setSmooth`: anchor `i` of `s` with smooth handles, or null if it has no neighbour to point along. */
function smoothNode(s: Subpath, i: number): PathNode | null {
  const n = s.nodes[i];
  const count = s.nodes.length;
  const prev = s.closed || i > 0 ? s.nodes[(i - 1 + count) % count] : null;
  const next = s.closed || i < count - 1 ? s.nodes[(i + 1) % count] : null;
  const toPrev = prev && unit(sub(prev, n));
  const toNext = next && unit(sub(next, n));
  // Across the corner: square to the line that halves the angle at the anchor.
  // With both neighbours the same way, that line has no direction, so take the normal.
  let dir: Vec2 | null;
  if (toPrev && toNext) dir = unit(sub(toNext, toPrev)) ?? { x: -toNext.y, y: toNext.x };
  else dir = toNext ?? (toPrev && scale(toPrev, -1));
  if (!dir) return null;
  const out: PathNode = { x: n.x, y: n.y };
  if (next && toNext) out.out = add(n, scale(dir, distance(next, n) / 3));
  if (prev && toPrev) out.in = sub(n, scale(dir, distance(prev, n) / 3));
  return out;
}

/** Where along a segment a bend acts from, at most: nearer an end, its handles would shoot off. */
const BEND_RANGE = [0.2, 0.8] as const;

/** True if two points are (to rounding) the same. */
const sameSpot = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/** See `VertexAccess.join`. */
function join(g: PathGeometry, i: number): VertexEdit<PathGeometry> {
  const s = g.subpaths[i];
  // The merged piece loses a point and must still have enough to close.
  if (!s || s.closed || s.nodes.length - 1 < minNodes(true)) return unchanged(g);
  const last = s.nodes[s.nodes.length - 1];
  const nodes = s.nodes.slice(0, -1);
  // The first point takes over the last one's incoming curve.
  const first = withoutHandle(nodes[0], "in");
  if (last.in) first.in = add(first, sub(last.in, last));
  nodes[0] = first;
  return recentered(
    g,
    withSubpath(g, i, () => ({ nodes, closed: true })),
  );
}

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
  // Closed pieces enclose an area. With a fill, so do open ones: a browser
  // fills them as if a straight line closed them.
  outline: (g, filled) => {
    const pieces = g.subpaths.flatMap((s) => {
      if (s.closed) return [s];
      if (!filled) return [];
      const closed = { ...openSubpath(s.nodes), closed: true };
      const curved = closed.nodes.some((n) => n.in || n.out);
      return closed.nodes.length >= 3 || curved ? [closed] : [];
    });
    return pieces.length > 0 ? { subpaths: pieces, fillRule: g.fillRule } : null;
  },
  supportsDraw: true,
  // A path with no closed piece is a line, so it has no fill.
  defaultStyle: (g) => (g.subpaths.some((s) => s.closed) ? {} : { fill: "none" }),
  params: [],
  vertices: {
    subpaths: (g) => g.subpaths,

    move(g, ref, part, p, linked = false) {
      if (!exists(g, ref)) return unchanged(g);
      return recentered(
        g,
        withSubpath(g, ref.subpath, (s) => ({
          ...s,
          nodes: s.nodes.map((n, j) => {
            if (j !== ref.index) return n;
            if (part !== "anchor") return withHandle(n, part, p, linked);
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

    setSmooth(g, ref, smooth) {
      if (!exists(g, ref)) return unchanged(g);
      const s = g.subpaths[ref.subpath];
      const n = s.nodes[ref.index];
      if (hasHandles(n) === smooth) return unchanged(g);
      const changed = smooth ? smoothNode(s, ref.index) : { x: n.x, y: n.y };
      if (!changed) return unchanged(g);
      return recentered(
        g,
        withSubpath(g, ref.subpath, () => ({
          ...s,
          nodes: s.nodes.map((m, j) => (j === ref.index ? changed : m)),
        })),
      );
    },

    bend(g, ref, t, d) {
      if (!exists(g, ref)) return unchanged(g);
      const s = g.subpaths[ref.subpath];
      if (!s.closed && ref.index === s.nodes.length - 1) return unchanged(g);
      // Moving both handles by `m` moves the point at `t` by 3t(1-t)·m.
      const at = Math.min(Math.max(t, BEND_RANGE[0]), BEND_RANGE[1]);
      const m = scale(d, 1 / (3 * at * (1 - at)));
      const next = (ref.index + 1) % s.nodes.length;
      const { from, to } = segmentAt(s, ref.index);
      const nodes = [...s.nodes];
      // A smooth end stays smooth: its other handle turns with the moved one.
      nodes[ref.index] = withHandle(from, "out", add(from.out ?? from, m), isSmooth(from));
      nodes[next] = withHandle(to, "in", add(to.in ?? to, m), isSmooth(to));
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
        withSubpath(g, ref.subpath, (s) => {
          const nodes = s.nodes.filter((_, j) => j !== ref.index);
          // Removing an end of an open piece leaves a new end: drop its stray handle.
          return s.closed ? { ...s, nodes } : openSubpath(nodes);
        }),
      );
    },

    setClosed(g, i, closed) {
      const s = g.subpaths[i];
      if (!s || s.closed === closed) return unchanged(g);
      // Ends on the same spot (e.g. after a cut) merge, rather than leave a
      // zero-length closing segment and a duplicate point.
      if (closed && sameSpot(s.nodes[0], s.nodes[s.nodes.length - 1])) {
        const joined = join(g, i);
        if (joined.geometry !== g) return joined;
      }
      if (closed && s.nodes.length < minNodes(true)) return unchanged(g);
      return recentered(
        g,
        withSubpath(g, i, () => (closed ? { ...s, closed: true } : openSubpath(s.nodes))),
      );
    },

    cut(g, ref) {
      if (!exists(g, ref)) return unchanged(g);
      const s = g.subpaths[ref.subpath];
      const k = ref.index;
      let pieces: Subpath[];
      if (s.closed) {
        // Start at the cut point, go all the way round, and end on a copy of it.
        const nodes = [...s.nodes.slice(k), ...s.nodes.slice(0, k), s.nodes[k]];
        pieces = [openSubpath(nodes)];
      } else {
        if (k === 0 || k === s.nodes.length - 1) return unchanged(g);
        pieces = [openSubpath(s.nodes.slice(0, k + 1)), openSubpath(s.nodes.slice(k))];
      }
      const subpaths = [...g.subpaths];
      subpaths.splice(ref.subpath, 1, ...pieces);
      return recentered(g, subpaths);
    },

    join,
  },
});
