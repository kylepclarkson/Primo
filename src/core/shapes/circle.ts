import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { ellipseOutline, length } from "./common";
import { defineShape } from "./types";

export interface CircleGeometry {
  r: number;
}

export const circle = defineShape<CircleGeometry>({
  type: "circle",
  label: "Circle",
  icon: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z",
  schema: z.strictObject({ r: length() }),
  tools: [{ id: "circle", label: "Circle", group: "shape" }],
  fixedAspect: true,
  example: () => ({ r: 30 }),
  // A circle fits inside the drag box (Shift has no extra effect).
  fromDrag: (dx, dy) => ({ r: Math.min(Math.abs(dx), Math.abs(dy)) / 2 }),
  bounds: (g) => centeredRect(g.r * 2, g.r * 2),
  resize: (_g, width, height) => ({ r: Math.min(width, height) / 2 }),
  toElement: (g) => ({ tag: "circle", attrs: { cx: 0, cy: 0, r: g.r } }),
  outline: (g) => ellipseOutline(g.r, g.r),
  supportsDraw: true,
  params: [],
});
