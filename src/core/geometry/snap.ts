import type { Vec2 } from "./vec";

/** Round `value` to the nearest multiple of `grid`. A grid of 0 or less disables snapping. */
export function snap(value: number, grid: number): number {
  if (!(grid > 0)) return value;
  const snapped = Math.round(value / grid) * grid;
  return snapped === 0 ? 0 : snapped; // avoid -0
}

export const snapPoint = (p: Vec2, grid: number): Vec2 => ({
  x: snap(p.x, grid),
  y: snap(p.y, grid),
});

/** Snap an angle in degrees to multiples of `step` (default 15°). */
export const snapAngle = (deg: number, step = 15): number => snap(deg, step);
