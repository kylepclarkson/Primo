import { fromPoints, type Rect } from "./bbox";
import type { Vec2 } from "./vec";

/** A cubic Bézier curve: start, two control points, end. */
export type Cubic = readonly [Vec2, Vec2, Vec2, Vec2];

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** The point at parameter `t` (0…1). */
export function cubicAt([p0, p1, p2, p3]: Cubic, t: number): Vec2 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Parameters in (0, 1) where one coordinate of the curve has a turning point. */
function extremaParams(p0: number, p1: number, p2: number, p3: number): number[] {
  // The derivative is a quadratic a·t² + b·t + c.
  const a = 3 * (-p0 + 3 * p1 - 3 * p2 + p3);
  const b = 6 * (p0 - 2 * p1 + p2);
  const c = 3 * (p1 - p0);
  const roots: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) roots.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      roots.push((-b + s) / (2 * a), (-b - s) / (2 * a));
    }
  }
  return roots.filter((t) => t > 0 && t < 1);
}

/** The tight bounding box of the curve (its end points and turning points). */
export function cubicBounds(c: Cubic): Rect {
  const [p0, p1, p2, p3] = c;
  const ts = [...extremaParams(p0.x, p1.x, p2.x, p3.x), ...extremaParams(p0.y, p1.y, p2.y, p3.y)];
  return fromPoints([p0, p3, ...ts.map((t) => cubicAt(c, t))]);
}

/** Split the curve at `t` into two curves that trace the same shape (de Casteljau). */
export function splitCubic([p0, p1, p2, p3]: Cubic, t: number): [Cubic, Cubic] {
  const a = lerp(p0, p1, t);
  const b = lerp(p1, p2, t);
  const c = lerp(p2, p3, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return [
    [p0, a, d, m],
    [m, e, c, p3],
  ];
}

/** The part of `c` from parameter `a` to `b` (reversed if `b` < `a`). */
export function subCubic(c: Cubic, a: number, b: number): Cubic {
  if (b < a) {
    const [p0, p1, p2, p3] = subCubic(c, b, a);
    return [p3, p2, p1, p0];
  }
  const tail = a > 0 ? splitCubic(c, a)[1] : c;
  if (b >= 1) return tail;
  const t = (b - a) / (1 - a);
  return splitCubic(tail, t)[0];
}

const dist2 = (a: Vec2, b: Vec2) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** The parameter of the point on segment `a`→`b` closest to `p`. */
export function nearestOnLine(a: Vec2, b: Vec2, p: Vec2): number {
  const len2 = dist2(a, b);
  if (len2 === 0) return 0;
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2;
  return Math.min(1, Math.max(0, t));
}

/** The parameter of the point on the curve closest to `p`: coarse samples, then refined. */
export function nearestOnCubic(c: Cubic, p: Vec2, samples = 64): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const d = dist2(cubicAt(c, t), p);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  // Narrow in around the best sample.
  let step = 1 / samples;
  for (let k = 0; k < 20; k++) {
    step /= 2;
    for (const t of [best - step, best + step]) {
      if (t < 0 || t > 1) continue;
      const d = dist2(cubicAt(c, t), p);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
  }
  return best;
}
