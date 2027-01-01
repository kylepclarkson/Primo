import { apply, type Mat2D } from "./matrix";
import type { Vec2 } from "./vec";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A `width × height` rect centered on the origin: the local bounds of every shape. */
export const centeredRect = (width: number, height: number): Rect => ({
  x: -width / 2,
  y: -height / 2,
  width,
  height,
});

export function fromPoints(points: readonly Vec2[]): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export const corners = (r: Rect): Vec2[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x + r.width, y: r.y + r.height },
  { x: r.x, y: r.y + r.height },
];

export const center = (r: Rect): Vec2 => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/**
 * Axis-aligned bounds of `r` after transforming it by `m`. Uses the rect's
 * corners, so for rotated curves (circles, ellipses) the result is
 * conservative rather than tight.
 */
export const transformRect = (r: Rect, m: Mat2D): Rect =>
  fromPoints(corners(r).map((p) => apply(m, p)));

export function union(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  return fromPoints(rects.flatMap(corners));
}

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/** `r` grown by `by` on every side (a negative `by` shrinks it). */
export const inflate = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});
