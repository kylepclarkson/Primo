import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { formatPoints } from "../geometry/num";
import type { Vec2 } from "../geometry/vec";
import { dragSize, fitToBox, length, pointsOutline, unitCirclePoints } from "./common";
import { defineShape } from "./types";

/** A star stretched to fill its `width × height` box. */
export interface StarGeometry {
  width: number;
  height: number;
  /** Number of outer points. */
  points: number;
  /** Inner radius as a fraction of the outer radius (before stretching). */
  innerRatio: number;
}

export const MIN_POINTS = 3;
export const MAX_POINTS = 64;

export const starPoints = (g: StarGeometry): Vec2[] =>
  fitToBox(
    unitCirclePoints(g.points * 2, (i) => (i % 2 === 0 ? 1 : g.innerRatio)),
    g.width,
    g.height,
  );

export const star = defineShape<StarGeometry>({
  type: "star",
  label: "Star",
  icon: "M12 3l2.6 5.9l6.4.6l-4.8 4.3l1.4 6.3L12 16.8l-5.6 3.3l1.4-6.3L3 9.5l6.4-.6z",
  schema: z.strictObject({
    width: length(),
    height: length(),
    points: z.int().min(MIN_POINTS).max(MAX_POINTS),
    innerRatio: z.number().min(0.05).max(0.95),
  }),
  tools: [{ id: "star", label: "Star", group: "shape" }],
  fixedAspect: false,
  example: () => ({ width: 70, height: 70, points: 5, innerRatio: 0.5 }),
  fromDrag: (dx, dy, { shift }) => ({ ...dragSize(dx, dy, shift), points: 5, innerRatio: 0.5 }),
  bounds: (g) => centeredRect(g.width, g.height),
  resize: (g, width, height) => ({ ...g, width, height }),
  toElement: (g) => ({ tag: "polygon", attrs: { points: formatPoints(starPoints(g)) } }),
  outline: (g) => pointsOutline(starPoints(g)),
  supportsDraw: true,
  params: [
    { key: "points", label: "Points", min: MIN_POINTS, max: MAX_POINTS, step: 1, integer: true },
    { key: "innerRatio", label: "Inner ratio", min: 0.05, max: 0.95, step: 0.05 },
  ],
});
