import { z } from "zod";
import { center, fromPoints } from "../geometry/bbox";
import { formatPoints } from "../geometry/num";
import type { Vec2 } from "../geometry/vec";
import { defineShape, type VertexEdit } from "./types";

/** A custom polygon (closed) or polyline (open) made with the pen tool. */
export interface PathGeometry {
  points: Vec2[];
  closed: boolean;
}

export const minPathPoints = (closed: boolean): number => (closed ? 3 : 2);

const point = z.strictObject({ x: z.number().finite(), y: z.number().finite() });

/**
 * Shift points so their bounding box is centered on (0,0). Returns the shift
 * applied as `center`: callers add it to the node's position (through the
 * node's transform) so the path doesn't move on screen.
 */
export function centerPoints(points: readonly Vec2[]): { points: Vec2[]; center: Vec2 } {
  const c = center(fromPoints(points));
  return { points: points.map((p) => ({ x: p.x - c.x, y: p.y - c.y })), center: c };
}

/** New geometry with `points`, re-centered on (0,0); `shift` is how far the center moved. */
function recentered(g: PathGeometry, points: readonly Vec2[]): VertexEdit<PathGeometry> {
  const { points: centered, center: shift } = centerPoints(points);
  return { geometry: { ...g, points: centered }, shift };
}

export const path = defineShape<PathGeometry>({
  type: "path",
  label: "Custom shape",
  icon: "M4 18L9 5l6 9l5-6",
  schema: z
    .strictObject({ points: z.array(point), closed: z.boolean() })
    .refine((g) => g.points.length >= minPathPoints(g.closed), {
      message: "A closed path needs at least 3 points, an open one at least 2",
      path: ["points"],
    }),
  // Created with the pen tool (M8), not by dragging out a box.
  tools: [],
  fixedAspect: false,
  example: () => ({
    points: [
      { x: 0, y: -30 },
      { x: 35, y: 30 },
      { x: -10, y: 10 },
      { x: -35, y: 20 },
    ],
    closed: true,
  }),
  bounds: (g) => fromPoints(g.points),
  /** Stretch the points to the new size, centered on (0,0). */
  resize: (g, width, height) => {
    const bb = fromPoints(g.points);
    return {
      ...g,
      points: g.points.map((p) => ({
        x: bb.width === 0 ? 0 : ((p.x - bb.x) / bb.width - 0.5) * width,
        y: bb.height === 0 ? 0 : ((p.y - bb.y) / bb.height - 0.5) * height,
      })),
    };
  },
  toElement: (g) => ({
    tag: g.closed ? "polygon" : "polyline",
    attrs: { points: formatPoints(g.points) },
  }),
  supportsDraw: true,
  // An open path is a line, so it has no fill.
  defaultStyle: (g) => (g.closed ? {} : { fill: "none" }),
  params: [],
  vertices: {
    get: (g) => g.points,
    set: (g, i, p) =>
      recentered(
        g,
        g.points.map((q, j) => (j === i ? { ...p } : q)),
      ),
    insert: (g, i, p) => recentered(g, [...g.points.slice(0, i), { ...p }, ...g.points.slice(i)]),
    remove: (g, i) =>
      g.points.length <= minPathPoints(g.closed)
        ? { geometry: g, shift: { x: 0, y: 0 } }
        : recentered(
            g,
            g.points.filter((_, j) => j !== i),
          ),
    minPoints: (g) => minPathPoints(g.closed),
  },
});
