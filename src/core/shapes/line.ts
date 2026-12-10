import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { snapAngle } from "../geometry/snap";
import { toDegrees, toRadians } from "../geometry/vec";
import { defineShape } from "./types";

/**
 * A straight line through the origin, from (-dx/2, -dy/2) to (dx/2, dy/2).
 * The signs of `dx`/`dy` keep the drag direction.
 */
export interface LineGeometry {
  dx: number;
  dy: number;
}

const finite = () => z.number().finite();

export const line = defineShape<LineGeometry>({
  type: "line",
  label: "Line",
  icon: "M4 20L20 4",
  schema: z.strictObject({ dx: finite(), dy: finite() }),
  tools: [{ id: "line", label: "Line", shortcut: "l" }],
  fixedAspect: false,
  example: () => ({ dx: 80, dy: -40 }),
  fromDrag: (dx, dy, { shift }) => {
    if (!shift) return { dx, dy };
    // Shift snaps the angle to 45° steps, keeping the length.
    const len = Math.hypot(dx, dy);
    const angle = toRadians(snapAngle(toDegrees(Math.atan2(dy, dx)), 45));
    const clean = (n: number) => (Math.abs(n) < 1e-9 ? 0 : n);
    return { dx: clean(len * Math.cos(angle)), dy: clean(len * Math.sin(angle)) };
  },
  bounds: (g) => centeredRect(Math.abs(g.dx), Math.abs(g.dy)),
  resize: (g, width, height) => ({
    dx: (g.dx < 0 ? -1 : 1) * width,
    dy: (g.dy < 0 ? -1 : 1) * height,
  }),
  toElement: (g) => ({
    tag: "line",
    attrs: { x1: -g.dx / 2, y1: -g.dy / 2, x2: g.dx / 2, y2: g.dy / 2 },
  }),
  supportsDraw: true,
  defaultStyle: () => ({ fill: "none", strokeWidth: 4 }),
  params: [],
});
