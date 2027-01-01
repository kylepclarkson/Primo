/**
 * Auto-key: posing nodes on the canvas (and editing their colours and
 * opacity in the Inspector) at the playhead writes keyframes instead of
 * changing the resting pose. Pure: each function takes a document and returns
 * a new one, so a drag can recompute its keys from the document it started
 * with, and the whole gesture is one undo step.
 *
 * The animated transform applies on top of the resting one, about the node's
 * origin (its center, for shapes), in the parent's axes turned by the
 * animated rotation (see `core/animation/pose.ts`):
 *
 *   position · translate(t) · rotate(r) · scale(s) · resting rotate · resting scale
 *
 * So on a shape with a resting rotation, an animated scale stretches along
 * those axes, not the shape's own: the handles show the box it stretches.
 */
import { authoringOffsetAtTime, nodeValueAtOffset, restValue } from "@/core/animation/sample";
import { getTrack, SAME_OFFSET, setValueAt } from "@/core/animation/tracks";
import type { AnimProp, KeyValue } from "@/core/animation/types";
import { transformRect, type Rect } from "@/core/geometry/bbox";
import { HANDLE_DIRECTIONS, type HandleId } from "@/core/geometry/handles";
import {
  apply,
  applyLinear,
  fromTransform,
  IDENTITY,
  invert,
  multiply,
  rotation,
  scaling,
  translation,
  type Mat2D,
} from "@/core/geometry/matrix";
import { add, rotate as rotateVec, sub, type Vec2 } from "@/core/geometry/vec";
import { posedWorldMatrix } from "@/core/animation/pose";
import type { IdGenerator } from "@/core/model/ids";
import { isGradient, PAINT_PROPS, type PaintProp } from "@/core/model/paint";
import { getNode } from "@/core/model/selectors";
import { localBounds } from "@/core/model/transform-node";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument, SceneNode } from "@/core/model/types";
import { shapes, type ShapeRegistry } from "@/core/shapes";

/**
 * Set `prop` of node `id` to `value` at the keyframe offset the playhead is
 * at (`authoringOffsetAtTime`: the end of a cycle counts as 100%, and before
 * the delay or after the end it keys the first or last frame, the one the
 * canvas shows). A new track also gets a 0% key holding the resting value, so
 * the motion starts from the resting pose.
 */
export function keyAt(
  doc: PrimoDocument,
  id: NodeId,
  prop: AnimProp,
  value: KeyValue,
  time: number,
  newId: IdGenerator,
): PrimoDocument {
  const node = doc.nodes[id];
  if (!node) return doc;
  const offset = authoringOffsetAtTime(node.animation.timing, time);
  let animation = node.animation;
  if (!getTrack(animation, prop) && offset >= SAME_OFFSET) {
    animation = setValueAt(animation, prop, 0, restValue(node, prop), newId()).animation;
  }
  animation = setValueAt(animation, prop, offset, value, newId()).animation;
  return updateNode(doc, id, { animation });
}

/**
 * `prop`'s value where auto-key writes it: at `authoringOffsetAtTime`. That
 * differs from the frame drawn only right at a boundary between cycles, which
 * shows the next cycle's 0% while keys go to the finished one's 100%: reading
 * here too makes a drag add to the value it replaces.
 */
const authoringValue = (node: SceneNode, prop: AnimProp, time: number): KeyValue =>
  nodeValueAtOffset(node, prop, authoringOffsetAtTime(node.animation.timing, time));

/** A node's animated transform at a moment, and what it applies to. */
export interface Pose {
  /** The parent's space to the artboard, posed (groups above animate too). */
  parent: Mat2D;
  /** The resting position, in the parent's space. */
  position: Vec2;
  move: Vec2;
  rotate: number;
  scale: Vec2;
  /**
   * The node's local bounds through its resting rotation and scale: the box
   * the animated scale stretches, about the origin. Null for an empty group.
   */
  box: Rect | null;
}

/**
 * Where node `id` is drawn at `time` (its own values read where auto-key
 * writes them; see `authoringValue`).
 */
export function poseOf(
  doc: PrimoDocument,
  id: NodeId,
  time: number,
  registry: ShapeRegistry = shapes,
): Pose {
  const node = getNode(doc, id);
  const t = node.transform;
  const bounds = localBounds(doc, id, registry);
  return {
    parent: node.parent === null ? IDENTITY : posedWorldMatrix(doc, node.parent, time),
    position: { x: t.x, y: t.y },
    move: authoringValue(node, "translate", time) as Vec2,
    rotate: authoringValue(node, "rotate", time) as number,
    scale: authoringValue(node, "scale", time) as Vec2,
    box: bounds && transformRect(bounds, fromTransform({ ...t, x: 0, y: 0 })),
  };
}

/** Maps the pose's box to the artboard: where its handles are drawn. */
export const poseFrame = (p: Pose): Mat2D =>
  [
    p.parent,
    translation(p.position.x + p.move.x, p.position.y + p.move.y),
    rotation(p.rotate),
    scaling(p.scale.x, p.scale.y),
  ].reduce(multiply);

/** The pose's origin (what turns and scales stay about) on the artboard. */
export const poseOrigin = (p: Pose): Vec2 => apply(p.parent, add(p.position, p.move));

/**
 * Move nodes by `delta` (artboard space) at `time`, by keying their
 * translate tracks. `start` is the document the gesture started from.
 */
export function keyMove(
  start: PrimoDocument,
  ids: readonly NodeId[],
  delta: Vec2,
  time: number,
  newId: IdGenerator,
): PrimoDocument {
  return ids.reduce((doc, id) => {
    const pose = poseOf(start, id, time);
    const local = applyLinear(invert(pose.parent), delta);
    return keyAt(doc, id, "translate", add(pose.move, local), time, newId);
  }, start);
}

/** Smallest size (in artboard units, before groups above) a keyed resize shrinks a side to. */
const MIN_SIZE = 1;

export interface KeyResizeInput {
  handle: HandleId;
  /** Pointer position on the artboard. */
  pointer: Vec2;
  keepAspect?: boolean;
}

/**
 * Resize a node from handle `handle` at `time`, by keying its scale track.
 * The animated scale works about the node's origin, so the box grows on both
 * sides of it (with the handle under the pointer) and its position doesn't
 * change. Returns `start` unchanged for a node with no size along the handle.
 */
export function keyResize(
  start: PrimoDocument,
  id: NodeId,
  input: KeyResizeInput,
  time: number,
  newId: IdGenerator,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const pose = poseOf(start, id, time, registry);
  const { box, scale } = pose;
  if (!box) return start;
  const h = HANDLE_DIRECTIONS[input.handle];
  // The pointer in the box's frame: from the origin, turned back by the animated rotation.
  const p = rotateVec(
    sub(apply(invert(pose.parent), input.pointer), add(pose.position, pose.move)),
    -pose.rotate,
  );
  /** The new scale along one axis, so the handle's edge lands on the pointer. */
  const along = (dir: number, lo: number, size: number, s: number, q: number): number | null => {
    // The handles sit on the box's edges (a negative scale shows them mirrored).
    const edge = dir > 0 ? lo + size : lo;
    if (dir === 0 || edge === 0) return null;
    const raw = q / edge;
    const min = MIN_SIZE / Math.max(size, MIN_SIZE);
    // Never through zero: the shape doesn't flip.
    return Math.sign(s || 1) * Math.max(min, raw * Math.sign(s || 1));
  };
  let sx = along(h.x, box.x, box.width, scale.x, p.x);
  let sy = along(h.y, box.y, box.height, scale.y, p.y);
  if (sx === null && sy === null) return start;
  const fixedAspect = (() => {
    const node = getNode(start, id);
    return node.kind === "shape" && registry.get(node.shape).fixedAspect;
  })();
  if ((input.keepAspect || fixedAspect) && scale.x !== 0 && scale.y !== 0) {
    const kx = sx === null ? null : sx / scale.x;
    const ky = sy === null ? null : sy / scale.y;
    const k = Math.max(kx ?? -Infinity, ky ?? -Infinity);
    sx = scale.x * k;
    sy = scale.y * k;
  }
  const next = { x: sx ?? scale.x, y: sy ?? scale.y };
  return keyAt(start, id, "scale", next, time, newId);
}

/** The colour and opacity edits the Inspector keys instead of setting. */
export interface KeyedStyle {
  fill?: string;
  stroke?: string;
  /** The opacity as shown: the resting opacity times the animated one. */
  opacity?: number;
}

/**
 * Key shapes' fill, stroke or opacity at `time`. The animated opacity
 * multiplies the resting one, so it can only lower it: the key is the shown
 * opacity over the resting one, at most 1. A shape whose resting opacity is
 * 0 shows nothing whatever the key, so its opacity is set instead. Shapes
 * with a gradient fill or stroke keep it (its stops are keyed in the
 * timeline).
 */
export function keyStyle(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  style: KeyedStyle,
  time: number,
  newId: IdGenerator,
): PrimoDocument {
  return ids.reduce((d, id) => {
    const node = d.nodes[id];
    if (node?.kind !== "shape") return d;
    let next = d;
    for (const prop of PAINT_PROPS) {
      const color = style[prop];
      if (color !== undefined && !isGradient(node.style[prop])) {
        next = keyAt(next, id, prop, color, time, newId);
      }
    }
    if (style.opacity !== undefined) {
      const rest = node.style.opacity;
      next =
        rest > 0
          ? keyAt(next, id, "opacity", Math.min(1, Math.max(0, style.opacity / rest)), time, newId)
          : updateNode(next, id, { style: { opacity: style.opacity } });
    }
    return next;
  }, doc);
}

/** The colour and opacity a shape shows at `time`, for the Inspector's fields. */
export function shownStyle(
  doc: PrimoDocument,
  id: NodeId,
  time: number,
): { fill: string | null; stroke: string | null; opacity: number } | null {
  const node = doc.nodes[id];
  if (node?.kind !== "shape") return null;
  // A gradient shows its own editor, so it has no color here.
  const color = (prop: PaintProp) =>
    isGradient(node.style[prop]) ? null : (authoringValue(node, prop, time) as string);
  return {
    fill: color("fill"),
    stroke: color("stroke"),
    opacity: node.style.opacity * (authoringValue(node, "opacity", time) as number),
  };
}
