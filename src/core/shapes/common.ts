import { z } from "zod";
import { fromPoints } from "../geometry/bbox";
import { ClosedSubpathBuilder, KAPPA, type Outline } from "../geometry/path-data";
import type { Vec2 } from "../geometry/vec";

/** A finite, non-negative length. */
export const length = () => z.number().finite().nonnegative();

/** Absolute drag size, squared up to the larger side when Shift is held. */
export function dragSize(
  dx: number,
  dy: number,
  shift: boolean,
): { width: number; height: number } {
  const width = Math.abs(dx);
  const height = Math.abs(dy);
  if (!shift) return { width, height };
  const side = Math.max(width, height);
  return { width: side, height: side };
}

/**
 * Stretch points so their bounding box is exactly `width × height`, centered
 * on (0,0). Used by polygon and star so their bounds match the drag box.
 */
export function fitToBox(points: readonly Vec2[], width: number, height: number): Vec2[] {
  const bb = fromPoints(points);
  return points.map((p) => ({
    x: bb.width === 0 ? 0 : ((p.x - bb.x) / bb.width) * width - width / 2,
    y: bb.height === 0 ? 0 : ((p.y - bb.y) / bb.height) * height - height / 2,
  }));
}

/** Points on a unit circle, starting at the top and going clockwise. */
export function unitCirclePoints(count: number, radiusAt: (i: number) => number = () => 1): Vec2[] {
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / count;
    const r = radiusAt(i);
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  });
}

/** An outline made of one closed subpath, or no outline if the subpath encloses nothing. */
const single = (b: ClosedSubpathBuilder): Outline | null => {
  const subpath = b.close();
  return subpath ? { subpaths: [subpath], fillRule: "nonzero" } : null;
};

/** The outline of a polygon through `points`. */
export function pointsOutline(points: readonly Vec2[]): Outline | null {
  if (points.length === 0) return null;
  const b = new ClosedSubpathBuilder(points[0]);
  for (const p of points.slice(1)) b.lineTo(p);
  return single(b);
}

/** The outline of an ellipse centered on (0,0): four quarter curves, clockwise from the right. */
export function ellipseOutline(rx: number, ry: number): Outline | null {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return single(
    new ClosedSubpathBuilder({ x: rx, y: 0 })
      .curveTo({ x: rx, y: ky }, { x: kx, y: ry }, { x: 0, y: ry })
      .curveTo({ x: -kx, y: ry }, { x: -rx, y: ky }, { x: -rx, y: 0 })
      .curveTo({ x: -rx, y: -ky }, { x: -kx, y: -ry }, { x: 0, y: -ry })
      .curveTo({ x: kx, y: -ry }, { x: rx, y: -ky }, { x: rx, y: 0 }),
  );
}
