import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { dragSize, ellipseOutline, length } from "./common";
import { defineShape } from "./types";

export interface EllipseGeometry {
  rx: number;
  ry: number;
}

export const ellipse = defineShape<EllipseGeometry>({
  type: "ellipse",
  label: "Ellipse",
  icon: "M12 6c5 0 9 2.7 9 6s-4 6-9 6s-9-2.7-9-6s4-6 9-6z",
  schema: z.strictObject({ rx: length(), ry: length() }),
  tools: [{ id: "ellipse", label: "Ellipse", shortcut: "o", group: "shape" }],
  fixedAspect: false,
  example: () => ({ rx: 40, ry: 25 }),
  fromDrag: (dx, dy, { shift }) => {
    const { width, height } = dragSize(dx, dy, shift);
    return { rx: width / 2, ry: height / 2 };
  },
  bounds: (g) => centeredRect(g.rx * 2, g.ry * 2),
  resize: (_g, width, height) => ({ rx: width / 2, ry: height / 2 }),
  toElement: (g) => ({ tag: "ellipse", attrs: { cx: 0, cy: 0, rx: g.rx, ry: g.ry } }),
  outline: (g) => ellipseOutline(g.rx, g.ry),
  supportsDraw: true,
  params: [],
});
