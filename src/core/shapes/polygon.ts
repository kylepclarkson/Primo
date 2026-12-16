import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { formatPoints } from "../geometry/num";
import type { Vec2 } from "../geometry/vec";
import { dragSize, fitToBox, length, pointsOutline, unitCirclePoints } from "./common";
import { defineShape } from "./types";

/** A regular polygon stretched to fill its `width × height` box. */
export interface PolygonGeometry {
  width: number;
  height: number;
  sides: number;
}

export const MIN_SIDES = 3;
export const MAX_SIDES = 64;

export const polygonPoints = (g: PolygonGeometry): Vec2[] =>
  fitToBox(unitCirclePoints(g.sides), g.width, g.height);

export const polygon = defineShape<PolygonGeometry>({
  type: "polygon",
  label: "Polygon",
  icon: "M12 3l8.6 6.2l-3.3 10.1H6.7L3.4 9.2z",
  schema: z.strictObject({
    width: length(),
    height: length(),
    sides: z.int().min(MIN_SIDES).max(MAX_SIDES),
  }),
  tools: [{ id: "polygon", label: "Polygon", group: "shape" }],
  fixedAspect: false,
  example: () => ({ width: 70, height: 70, sides: 6 }),
  fromDrag: (dx, dy, { shift }) => ({ ...dragSize(dx, dy, shift), sides: 6 }),
  bounds: (g) => centeredRect(g.width, g.height),
  resize: (g, width, height) => ({ ...g, width, height }),
  toElement: (g) => ({ tag: "polygon", attrs: { points: formatPoints(polygonPoints(g)) } }),
  outline: (g) => pointsOutline(polygonPoints(g)),
  supportsDraw: true,
  params: [
    { key: "sides", label: "Sides", min: MIN_SIDES, max: MAX_SIDES, step: 1, integer: true },
  ],
});
