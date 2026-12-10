import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { dragSize, length } from "./common";
import { defineShape } from "./types";

export interface RectGeometry {
  width: number;
  height: number;
  /** Corner radius. 0 is a plain rectangle. Clamped to half the shorter side when drawn. */
  rx: number;
}

export const rect = defineShape<RectGeometry>({
  type: "rect",
  label: "Rectangle",
  icon: "M4 6h16v12H4z",
  schema: z.strictObject({ width: length(), height: length(), rx: length() }),
  tools: [
    { id: "rect", label: "Rectangle", shortcut: "r" },
    { id: "rounded-rect", label: "Rounded rectangle", defaults: { rx: 12 } },
  ],
  fixedAspect: false,
  example: () => ({ width: 80, height: 50, rx: 0 }),
  fromDrag: (dx, dy, { shift }) => ({ ...dragSize(dx, dy, shift), rx: 0 }),
  bounds: (g) => centeredRect(g.width, g.height),
  resize: (g, width, height) => ({ ...g, width, height }),
  toElement: (g) => {
    const rx = Math.min(g.rx, g.width / 2, g.height / 2);
    return {
      tag: "rect",
      attrs: {
        x: -g.width / 2,
        y: -g.height / 2,
        width: g.width,
        height: g.height,
        ...(rx > 0 ? { rx } : {}),
      },
    };
  },
  supportsDraw: true,
  params: [{ key: "rx", label: "Corner radius", min: 0, step: 1 }],
});
