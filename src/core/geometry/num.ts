/**
 * Round to 3 decimal places for serialized output (path data, attributes).
 * Keeps exports stable and diffs small. Never returns -0.
 */
export function round3(n: number): number {
  const r = Math.round(n * 1000) / 1000;
  return r === 0 ? 0 : r;
}

/** Format a list of points as an SVG `points` attribute: `"x1,y1 x2,y2 …"`. */
export const formatPoints = (points: readonly { x: number; y: number }[]): string =>
  points.map((p) => `${round3(p.x)},${round3(p.y)}`).join(" ");
