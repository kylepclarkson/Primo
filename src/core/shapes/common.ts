import { z } from "zod";
import { fromPoints } from "../geometry/bbox";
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
