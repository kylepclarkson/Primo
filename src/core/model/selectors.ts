import { transformRect, union, type Rect } from "../geometry/bbox";
import { fromTransform, IDENTITY, multiply, type Mat2D } from "../geometry/matrix";
import { shapeBounds, shapes, type ShapeRegistry } from "../shapes";
import type { VertexAccess } from "../shapes/types";
import type { GroupNode, NodeId, Placement, PrimoDocument, SceneNode, ShapeNode } from "./types";

export class TreeError extends Error {
  override name = "TreeError";
}

export function getNode(doc: PrimoDocument, id: NodeId): SceneNode {
  const node = doc.nodes[id];
  if (!node) throw new TreeError(`Unknown node "${id}"`);
  return node;
}

export function getGroup(doc: PrimoDocument, id: NodeId): GroupNode {
  const node = getNode(doc, id);
  if (node.kind !== "group") throw new TreeError(`Node "${id}" is not a group`);
  return node;
}

/** The ordered list (bottom to top) that holds children of `parent` (null = top level). */
export const siblingList = (doc: PrimoDocument, parent: NodeId | null): readonly NodeId[] =>
  parent === null ? doc.root : getGroup(doc, parent).children;

export function placementOf(doc: PrimoDocument, id: NodeId): Placement {
  const { parent } = getNode(doc, id);
  return { parent, index: siblingList(doc, parent).indexOf(id) };
}

/** Ancestor group ids, nearest first. */
export function ancestors(doc: PrimoDocument, id: NodeId): NodeId[] {
  const result: NodeId[] = [];
  let current = getNode(doc, id).parent;
  while (current !== null) {
    result.push(current);
    current = getNode(doc, current).parent;
  }
  return result;
}

export const isAncestorOf = (doc: PrimoDocument, ancestor: NodeId, id: NodeId): boolean =>
  ancestors(doc, id).includes(ancestor);

/** All descendants of `id`, depth-first, bottom to top. */
export function descendants(doc: PrimoDocument, id: NodeId): NodeId[] {
  const node = getNode(doc, id);
  if (node.kind !== "group") return [];
  return node.children.flatMap((child) => [child, ...descendants(doc, child)]);
}

/** Every node in paint order: each group comes right before its children. */
export function drawOrder(doc: PrimoDocument): NodeId[] {
  return doc.root.flatMap((id) => [id, ...descendants(doc, id)]);
}

export const localMatrix = (node: SceneNode): Mat2D => fromTransform(node.transform);

/** Maps the node's parent space to artboard space. */
export function parentWorldMatrix(doc: PrimoDocument, id: NodeId): Mat2D {
  const { parent } = getNode(doc, id);
  return parent === null ? IDENTITY : worldMatrix(doc, parent);
}

/** Maps the node's local space to artboard space. */
export const worldMatrix = (doc: PrimoDocument, id: NodeId): Mat2D =>
  multiply(parentWorldMatrix(doc, id), localMatrix(getNode(doc, id)));

/**
 * Axis-aligned bounds of a node in some space. `toSpace` maps artboard space
 * into the target space (IDENTITY for artboard bounds). Groups use the union
 * of their descendants; empty groups have no bounds.
 */
export function boundsIn(
  doc: PrimoDocument,
  id: NodeId,
  toSpace: Mat2D = IDENTITY,
  registry: ShapeRegistry = shapes,
): Rect | null {
  const node = getNode(doc, id);
  if (node.kind === "shape") {
    return transformRect(shapeBounds(node, registry), multiply(toSpace, worldMatrix(doc, id)));
  }
  const childBounds = node.children
    .map((child) => boundsIn(doc, child, toSpace, registry))
    .filter((r): r is Rect => r !== null);
  return union(childBounds);
}

/** True if the node and every group above it are visible and unlocked (clickable on the canvas). */
export const isClickable = (doc: PrimoDocument, id: NodeId): boolean =>
  [id, ...ancestors(doc, id)].every((i) => doc.nodes[i].visible && !doc.nodes[i].locked);

/**
 * The shape and the param holding its text, if its text can be edited on the
 * canvas now (a registered shape with a `textParam`, clickable, valid, and not
 * scaled to nothing); else null.
 */
export function textEditable(
  doc: PrimoDocument,
  id: NodeId,
  registry: ShapeRegistry = shapes,
): { node: ShapeNode; key: string } | null {
  const node = doc.nodes[id];
  if (node?.kind !== "shape" || !isClickable(doc, id) || !registry.has(node.shape)) return null;
  const def = registry.get(node.shape);
  if (!def.textParam || !def.schema.safeParse(node.geometry).success) return null;
  const m = worldMatrix(doc, id);
  const det = m.a * m.d - m.b * m.c;
  if (det === 0 || !Number.isFinite(det)) return null;
  return { node, key: def.textParam };
}

/**
 * The shape's point-editing access, if its points can be edited on the canvas
 * now (a registered shape with `vertices`, clickable, valid, and not scaled to
 * nothing); else null.
 */
export function editablePath(
  doc: PrimoDocument,
  id: NodeId,
  registry: ShapeRegistry = shapes,
): { node: ShapeNode; vertices: VertexAccess<unknown> } | null {
  const node = doc.nodes[id];
  if (node?.kind !== "shape" || !isClickable(doc, id) || !registry.has(node.shape)) return null;
  const def = registry.get(node.shape);
  if (!def.vertices || !def.schema.safeParse(node.geometry).success) return null;
  // A shape scaled to zero (or inside a group that is) can't map the pointer back.
  const m = worldMatrix(doc, id);
  const det = m.a * m.d - m.b * m.c;
  if (det === 0 || !Number.isFinite(det)) return null;
  return { node, vertices: def.vertices };
}
