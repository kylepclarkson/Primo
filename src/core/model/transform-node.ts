/**
 * Resizing and rotating a node from the canvas handles. Pure: each function
 * takes a document and returns a new one.
 *
 * Shapes resize through their geometry (`ShapeDefinition.resize`), so stroke
 * width stays the same and paths move their points. Groups have no geometry,
 * so they resize by changing their scale.
 */
import { center, type Rect } from "../geometry/bbox";
import { resizeFromHandle, type HandleId } from "../geometry/handles";
import { apply, applyLinear, fromTransform, invert, type Transform } from "../geometry/matrix";
import { sub, type Vec2 } from "../geometry/vec";
import { shapes, type ShapeRegistry } from "../shapes";
import { boundsIn, getNode, worldMatrix } from "./selectors";
import { updateNode } from "./tree";
import type { NodeId, PrimoDocument } from "./types";

/**
 * A node's bounds in its own local space (before its transform), or null for
 * an empty group or one scaled to zero.
 */
export function localBounds(
  doc: PrimoDocument,
  id: NodeId,
  registry: ShapeRegistry = shapes,
): Rect | null {
  const node = getNode(doc, id);
  if (node.kind === "shape") return registry.get(node.shape).bounds(node.geometry);
  try {
    return boundsIn(doc, id, invert(worldMatrix(doc, id)), registry);
  } catch {
    return null;
  }
}

/** Where `transform` must put the origin so local point `local` lands on `target` (parent space). */
const originFor = (t: Transform, local: Vec2, target: Vec2): Vec2 =>
  sub(target, applyLinear(fromTransform({ ...t, x: 0, y: 0 }), local));

export interface ResizeNodeInput {
  handle: HandleId;
  /** Current pointer position in the node's parent space. */
  pointer: Vec2;
  /** Shift: keep the aspect ratio. Always on for fixed-aspect shapes (circle). */
  keepAspect?: boolean;
  /** Smallest local size on a resized axis. Default 1. */
  minSize?: number;
}

/**
 * Resize a node by dragging one of its 8 handles. The opposite edge or corner
 * stays fixed in parent space, including for rotated nodes and nodes inside
 * scaled groups. Returns `doc` unchanged if the node has no bounds or the
 * shape rejects the new geometry.
 */
export function resizeNode(
  doc: PrimoDocument,
  id: NodeId,
  input: ResizeNodeInput,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const node = getNode(doc, id);
  const bounds = localBounds(doc, id, registry);
  if (!bounds) return doc;
  const t = node.transform;
  const c = center(bounds);
  // Treat the bounds' center as the pivot: the handle math assumes centered bounds.
  const pivot = apply(fromTransform(t), c);
  const fixedAspect = node.kind === "shape" && registry.get(node.shape).fixedAspect;
  const result = resizeFromHandle({
    width: bounds.width,
    height: bounds.height,
    transform: { ...t, x: pivot.x, y: pivot.y },
    handle: input.handle,
    pointer: input.pointer,
    keepAspect: input.keepAspect || fixedAspect,
    minSize: input.minSize,
  });
  const newPivot = { x: result.x, y: result.y };

  if (node.kind === "shape") {
    const def = registry.get(node.shape);
    const geometry = def.resize(node.geometry, result.width, result.height);
    if (!def.schema.safeParse(geometry).success) return doc;
    const origin = originFor(t, center(def.bounds(geometry)), newPivot);
    return updateNode(doc, id, { geometry, transform: { ...t, ...origin } });
  }

  const kx = bounds.width > 0 ? result.width / bounds.width : 1;
  const ky = bounds.height > 0 ? result.height / bounds.height : 1;
  const scaled = { ...t, scaleX: t.scaleX * kx, scaleY: t.scaleY * ky };
  return updateNode(doc, id, { transform: { ...scaled, ...originFor(scaled, c, newPivot) } });
}

/**
 * The point a node rotates about, in its parent space: the center of its
 * bounds (for shapes this is the node's origin).
 */
export function rotationPivot(
  doc: PrimoDocument,
  id: NodeId,
  registry: ShapeRegistry = shapes,
): Vec2 {
  const t = getNode(doc, id).transform;
  const bounds = localBounds(doc, id, registry);
  return apply(fromTransform(t), bounds ? center(bounds) : { x: 0, y: 0 });
}

/** Set a node's rotation (degrees), turning it about the center of its bounds. */
export function rotateNode(
  doc: PrimoDocument,
  id: NodeId,
  rotation: number,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const t = getNode(doc, id).transform;
  const bounds = localBounds(doc, id, registry);
  const c = bounds ? center(bounds) : { x: 0, y: 0 };
  const rotated = { ...t, rotation };
  const origin = originFor(rotated, c, apply(fromTransform(t), c));
  return updateNode(doc, id, { transform: { ...rotated, ...origin } });
}
