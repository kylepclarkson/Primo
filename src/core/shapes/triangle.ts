import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { formatPoints } from "../geometry/num";
import type { Vec2 } from "../geometry/vec";
import { dragSize, length, pointsOutline } from "./common";
import { defineShape } from "./types";

/** An isosceles triangle pointing up, filling its `width × height` box. */
export interface TriangleGeometry {
  width: number;
  height: number;
}

const trianglePoints = (g: TriangleGeometry): Vec2[] => [
  { x: 0, y: -g.height / 2 },
  { x: g.width / 2, y: g.height / 2 },
  { x: -g.width / 2, y: g.height / 2 },
];

export const triangle = defineShape<TriangleGeometry>({
  type: "triangle",
  label: "Triangle",
  icon: "M12 4l9 16H3z",
  schema: z.strictObject({ width: length(), height: length() }),
  tools: [{ id: "triangle", label: "Triangle", group: "shape" }],
  fixedAspect: false,
  example: () => ({ width: 70, height: 60 }),
  fromDrag: (dx, dy, { shift }) => dragSize(dx, dy, shift),
  bounds: (g) => centeredRect(g.width, g.height),
  resize: (_g, width, height) => ({ width, height }),
  toElement: (g) => ({ tag: "polygon", attrs: { points: formatPoints(trianglePoints(g)) } }),
  outline: (g) => pointsOutline(trianglePoints(g)),
  supportsDraw: true,
  params: [],
});
