import { normalizeDegrees, type Transform } from "./matrix";
import { snapAngle } from "./snap";
import { rotate, sub, toDegrees, type Vec2 } from "./vec";

/** The 8 resize handles, named by compass direction. */
export type HandleId = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const HANDLE_IDS: readonly HandleId[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

/** Unit direction of each handle in the node's local frame (y grows downwards). */
export const HANDLE_DIRECTIONS: Readonly<Record<HandleId, { x: -1 | 0 | 1; y: -1 | 0 | 1 }>> = {
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
  nw: { x: -1, y: -1 },
};

export interface ResizeInput {
  /** Local (unscaled) size of the node's bounds at the start of the drag. */
  width: number;
  height: number;
  /** The node's static transform at the start of the drag, in parent space. */
  transform: Transform;
  handle: HandleId;
  /** Current pointer position in the node's parent space. */
  pointer: Vec2;
  /** Shift: keep the aspect ratio. */
  keepAspect?: boolean;
  /** Alt: resize symmetrically about the center. */
  fromCenter?: boolean;
  /** Minimum local size on each resized axis. Default 1. */
  minSize?: number;
}

export interface ResizeResult {
  /** New local (unscaled) size. Shapes apply it with `ShapeDefinition.resize`. */
  width: number;
  height: number;
  /** New center (transform.x / transform.y) in parent space. */
  x: number;
  y: number;
}

/**
 * Resize a node from one of its handles. The opposite edge or corner stays
 * fixed in parent space (or the center, with `fromCenter`), including for
 * rotated and scaled nodes. The node never flips: both sides are clamped to
 * at least `minSize`, including when Shift keeps the aspect ratio.
 */
export function resizeFromHandle(input: ResizeInput): ResizeResult {
  const { width, height, transform: t, handle, pointer } = input;
  const minSize = input.minSize ?? 1;
  const h = HANDLE_DIRECTIONS[handle];
  const sx = Math.abs(t.scaleX);
  const sy = Math.abs(t.scaleY);

  // Work in the node's rotated (but unscaled) frame, centered on the node.
  const p = rotate(sub(pointer, { x: t.x, y: t.y }), -t.rotation);
  // A negative scale mirrors the local axes, so handles appear on the other side.
  const dir = { x: h.x * Math.sign(t.scaleX || 1), y: h.y * Math.sign(t.scaleY || 1) };

  const W = width * sx;
  const H = height * sy;
  const anchor = input.fromCenter ? { x: 0, y: 0 } : { x: (-dir.x * W) / 2, y: (-dir.y * H) / 2 };
  const span = input.fromCenter ? 2 : 1;

  let newW = h.x !== 0 ? Math.max(minSize * sx, span * dir.x * (p.x - anchor.x)) : W;
  let newH = h.y !== 0 ? Math.max(minSize * sy, span * dir.y * (p.y - anchor.y)) : H;

  if (input.keepAspect && W > 0 && H > 0) {
    let k: number;
    if (h.x !== 0 && h.y !== 0) k = Math.max(newW / W, newH / H);
    else if (h.x !== 0) k = newW / W;
    else k = newH / H;
    // Clamp after scaling, so neither side ends up below the minimum.
    k = Math.max(k, (minSize * sx) / W, (minSize * sy) / H);
    newW = W * k;
    newH = H * k;
  }

  // New center in the rotated frame. Axes the handle doesn't move stay centered.
  const c = input.fromCenter
    ? { x: 0, y: 0 }
    : {
        x: h.x !== 0 ? anchor.x + (dir.x * newW) / 2 : 0,
        y: h.y !== 0 ? anchor.y + (dir.y * newH) / 2 : 0,
      };
  const offset = rotate(c, t.rotation);

  return {
    width: sx === 0 ? width : newW / sx,
    height: sy === 0 ? height : newH / sy,
    x: t.x + offset.x,
    y: t.y + offset.y,
  };
}

/**
 * New rotation (degrees) while dragging the rotate knob: the start rotation
 * plus the angle swept by the pointer around `center`. With `snap`, the result
 * snaps to 15° steps.
 */
export function rotateFromPointer(
  center: Vec2,
  startPointer: Vec2,
  pointer: Vec2,
  startRotation: number,
  options: { snap?: boolean } = {},
): number {
  const a0 = Math.atan2(startPointer.y - center.y, startPointer.x - center.x);
  const a1 = Math.atan2(pointer.y - center.y, pointer.x - center.x);
  const deg = normalizeDegrees(startRotation + toDegrees(a1 - a0));
  return options.snap ? normalizeDegrees(snapAngle(deg)) : deg;
}
