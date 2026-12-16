import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { ClosedSubpathBuilder, KAPPA, type Outline } from "../geometry/path-data";
import { dragSize, length } from "./common";
import { defineShape } from "./types";

export interface RectGeometry {
  width: number;
  height: number;
  /** Corner radius. 0 is a plain rectangle. Clamped to half the shorter side when drawn. */
  rx: number;
}

/** The corner radius as drawn: at most half the shorter side. */
const cornerRadius = (g: RectGeometry) => Math.min(g.rx, g.width / 2, g.height / 2);

/** Clockwise from the end of the top-left corner, with a quarter curve at each rounded corner. */
function rectOutline(g: RectGeometry): Outline | null {
  const w = g.width / 2;
  const h = g.height / 2;
  const r = cornerRadius(g);
  const k = r * (1 - KAPPA);
  const subpath = new ClosedSubpathBuilder({ x: -w + r, y: -h })
    .lineTo({ x: w - r, y: -h })
    .curveTo({ x: w - k, y: -h }, { x: w, y: -h + k }, { x: w, y: -h + r })
    .lineTo({ x: w, y: h - r })
    .curveTo({ x: w, y: h - k }, { x: w - k, y: h }, { x: w - r, y: h })
    .lineTo({ x: -w + r, y: h })
    .curveTo({ x: -w + k, y: h }, { x: -w, y: h - k }, { x: -w, y: h - r })
    .lineTo({ x: -w, y: -h + r })
    .curveTo({ x: -w, y: -h + k }, { x: -w + k, y: -h }, { x: -w + r, y: -h })
    .close();
  return subpath ? { subpaths: [subpath], fillRule: "nonzero" } : null;
}

export const rect = defineShape<RectGeometry>({
  type: "rect",
  label: "Rectangle",
  icon: "M4 6h16v12H4z",
  schema: z.strictObject({ width: length(), height: length(), rx: length() }),
  tools: [
    { id: "rect", label: "Rectangle", shortcut: "r", group: "shape" },
    {
      id: "rounded-rect",
      label: "Rounded rectangle",
      group: "shape",
      icon: "M8 6h8a4 4 0 014 4v4a4 4 0 01-4 4H8a4 4 0 01-4-4v-4a4 4 0 014-4z",
      defaults: { rx: 12 },
    },
  ],
  fixedAspect: false,
  example: () => ({ width: 80, height: 50, rx: 0 }),
  fromDrag: (dx, dy, { shift }) => ({ ...dragSize(dx, dy, shift), rx: 0 }),
  bounds: (g) => centeredRect(g.width, g.height),
  resize: (g, width, height) => ({ ...g, width, height }),
  toElement: (g) => {
    const rx = cornerRadius(g);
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
  outline: rectOutline,
  supportsDraw: true,
  params: [{ key: "rx", label: "Corner radius", min: 0, step: 1 }],
});
