import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { round3 } from "../geometry/num";
import { ClosedSubpathBuilder, KAPPA, type Outline } from "../geometry/path-data";
import { dragSize, length } from "./common";
import { defineShape } from "./types";

/**
 * A 2D cylinder: a full top ellipse, two sides and a curved bottom, drawn as
 * one path that fills its `width × height` box.
 */
export interface CylinderGeometry {
  width: number;
  height: number;
  /** Height of the elliptical caps (2 × the ellipse's ry). At most `height`. */
  capHeight: number;
}

const defaultCap = (width: number, height: number) => Math.min(width * 0.3, height / 2);

/**
 * Path data. The top ellipse is two half-arcs; the body goes down the left
 * side, along the front of the bottom ellipse, and back up the right side. It
 * isn't closed with `Z`, so no line is stroked across the top ellipse.
 */
export function cylinderPath(g: CylinderGeometry): string {
  const rx = round3(g.width / 2);
  const ry = round3(Math.min(g.capHeight, g.height) / 2);
  const top = round3(-g.height / 2 + ry);
  const bottom = round3(g.height / 2 - ry);
  return [
    `M ${-rx} ${top}`,
    `A ${rx} ${ry} 0 1 0 ${rx} ${top}`,
    `A ${rx} ${ry} 0 1 0 ${-rx} ${top}`,
    `L ${-rx} ${bottom}`,
    `A ${rx} ${ry} 0 0 0 ${rx} ${bottom}`,
    `L ${rx} ${top}`,
  ].join(" ");
}

/**
 * The filled silhouette: the top half of the top ellipse, down the right side,
 * along the front of the bottom ellipse and up the left side. (The back of the
 * top ellipse lies inside it.)
 */
export function cylinderOutline(g: CylinderGeometry): Outline | null {
  const rx = g.width / 2;
  const ry = Math.min(g.capHeight, g.height) / 2;
  const top = -g.height / 2 + ry;
  const bottom = g.height / 2 - ry;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  const subpath = new ClosedSubpathBuilder({ x: -rx, y: top })
    .curveTo({ x: -rx, y: top - ky }, { x: -kx, y: top - ry }, { x: 0, y: top - ry })
    .curveTo({ x: kx, y: top - ry }, { x: rx, y: top - ky }, { x: rx, y: top })
    .lineTo({ x: rx, y: bottom })
    .curveTo({ x: rx, y: bottom + ky }, { x: kx, y: bottom + ry }, { x: 0, y: bottom + ry })
    .curveTo({ x: -kx, y: bottom + ry }, { x: -rx, y: bottom + ky }, { x: -rx, y: bottom })
    .close();
  return subpath ? { subpaths: [subpath], fillRule: "nonzero" } : null;
}

export const cylinder = defineShape<CylinderGeometry>({
  type: "cylinder",
  label: "Cylinder",
  icon: "M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3zM5 6c0 1.7 3.1 3 7 3s7-1.3 7-3",
  schema: z
    .strictObject({ width: length(), height: length(), capHeight: length() })
    .refine((g) => g.capHeight <= g.height, {
      message: "capHeight must not exceed height",
      path: ["capHeight"],
    }),
  tools: [{ id: "cylinder", label: "Cylinder", group: "shape" }],
  fixedAspect: false,
  example: () => ({ width: 60, height: 80, capHeight: 18 }),
  fromDrag: (dx, dy, { shift }) => {
    const { width, height } = dragSize(dx, dy, shift);
    return { width, height, capHeight: defaultCap(width, height) };
  },
  bounds: (g) => centeredRect(g.width, g.height),
  // The caps scale with the height, so the cylinder keeps its proportions.
  resize: (g, width, height) => ({
    width,
    height,
    capHeight:
      g.height > 0
        ? Math.min(height, g.capHeight * (height / g.height))
        : defaultCap(width, height),
  }),
  toElement: (g) => ({ tag: "path", attrs: { d: cylinderPath(g) } }),
  outline: cylinderOutline,
  supportsDraw: true,
  params: [{ key: "capHeight", label: "Cap height", min: 0, step: 1 }],
});
