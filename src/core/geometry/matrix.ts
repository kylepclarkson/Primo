import { toDegrees, toRadians, type Vec2 } from "./vec";

/**
 * 2D affine matrix in SVG order:
 *   x' = a·x + c·y + e
 *   y' = b·x + d·y + f
 */
export interface Mat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** Static pose of a node. Rotation is in degrees, about the node's local origin (its center). */
export interface Transform {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export const IDENTITY: Mat2D = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });

export const identityTransform = (): Transform => ({
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
});

/** `m · n`: applies `n` first, then `m`. */
export function multiply(m: Mat2D, n: Mat2D): Mat2D {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

export function invert(m: Mat2D): Mat2D {
  const det = m.a * m.d - m.b * m.c;
  if (det === 0 || !Number.isFinite(det)) throw new Error("Matrix is not invertible");
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

export const apply = (m: Mat2D, p: Vec2): Vec2 => ({
  x: m.a * p.x + m.c * p.y + m.e,
  y: m.b * p.x + m.d * p.y + m.f,
});

/** Applies only the linear part (for directions and deltas). */
export const applyLinear = (m: Mat2D, p: Vec2): Vec2 => ({
  x: m.a * p.x + m.c * p.y,
  y: m.b * p.x + m.d * p.y,
});

export const translation = (x: number, y: number): Mat2D => ({
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: x,
  f: y,
});

export function rotation(deg: number): Mat2D {
  const r = toRadians(deg);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
}

export const scaling = (sx: number, sy: number): Mat2D => ({
  a: sx,
  b: 0,
  c: 0,
  d: sy,
  e: 0,
  f: 0,
});

/**
 * Matrix for `translate(x y) rotate(r) scale(sx sy)`, the same order as the
 * exported SVG `transform` attribute.
 */
export function fromTransform(t: Transform): Mat2D {
  return multiply(
    multiply(translation(t.x, t.y), rotation(t.rotation)),
    scaling(t.scaleX, t.scaleY),
  );
}

/**
 * Decompose a matrix into translate · rotate · scale. Exact for matrices built
 * that way; any skew (from non-uniform scale under rotation) is dropped.
 */
export function toTransform(m: Mat2D): Transform {
  const scaleX = Math.hypot(m.a, m.b);
  const det = m.a * m.d - m.b * m.c;
  if (scaleX === 0) {
    // The x axis collapsed: read rotation and scaleY from the y axis instead,
    // which is R·(0, sy) = (-sin·sy, cos·sy).
    const scaleY = Math.hypot(m.c, m.d);
    const rotation = scaleY === 0 ? 0 : normalizeDegrees(toDegrees(Math.atan2(-m.c, m.d)));
    return { x: m.e, y: m.f, rotation, scaleX: 0, scaleY };
  }
  return {
    x: m.e,
    y: m.f,
    rotation: normalizeDegrees(toDegrees(Math.atan2(m.b, m.a))),
    scaleX,
    scaleY: det / scaleX,
  };
}

/**
 * Move a node's origin by `shift`, given in its own local frame, so its local
 * contents can be moved by `-shift` without moving on screen. Used when a
 * path's points are re-centered.
 */
export function shiftOrigin(t: Transform, shift: Vec2): Transform {
  const d = applyLinear(fromTransform(t), shift);
  return { ...t, x: t.x + d.x, y: t.y + d.y };
}

/** Map any angle into (-180, 180]. */
export function normalizeDegrees(deg: number): number {
  let r = deg % 360;
  if (r <= -180) r += 360;
  if (r > 180) r -= 360;
  return r === 0 ? 0 : r; // avoid -0
}

export function matricesClose(m: Mat2D, n: Mat2D, eps = 1e-6): boolean {
  return (
    Math.abs(m.a - n.a) <= eps &&
    Math.abs(m.b - n.b) <= eps &&
    Math.abs(m.c - n.c) <= eps &&
    Math.abs(m.d - n.d) <= eps &&
    Math.abs(m.e - n.e) <= eps &&
    Math.abs(m.f - n.f) <= eps
  );
}
