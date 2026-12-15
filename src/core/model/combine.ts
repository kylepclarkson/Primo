/**
 * Combining shapes into one outline (union, subtract, intersect, exclude).
 * Destructive: the shapes are replaced by one custom path, and their
 * parameters and animations are gone.
 */
import { combineOutlines, type BooleanOp } from "../geometry/boolean";
import { apply, invert, multiply } from "../geometry/matrix";
import { mapSubpaths, type Outline } from "../geometry/path-data";
import { shapes, type ShapeRegistry } from "../shapes";
import { centeredPath } from "../shapes/path";
import { createShapeNode } from "./defaults";
import {
  ancestors,
  drawOrder,
  getNode,
  parentWorldMatrix,
  siblingList,
  TreeError,
  worldMatrix,
} from "./selectors";
import { addNode, removeNodes } from "./tree";
import type { NodeId, PrimoDocument, ShapeNode } from "./types";

/** Layer names for the result. */
export const BOOLEAN_LABELS: Record<BooleanOp, string> = {
  union: "Union",
  subtract: "Subtract",
  intersect: "Intersect",
  exclude: "Exclude",
};

/** The shape's outline in its own frame, or null if it has no area (or isn't valid). */
function outlineOf(node: ShapeNode, registry: ShapeRegistry): Outline | null {
  if (!registry.has(node.shape)) return null;
  const def = registry.get(node.shape);
  if (!def.outline || !def.schema.safeParse(node.geometry).success) return null;
  const outline = def.outline(node.geometry, node.style.fill !== "none");
  return outline && outline.subpaths.length > 0 ? outline : null;
}

/**
 * Shapes the selection reaches, in no particular order: selected shapes, and
 * the shapes inside selected groups that can be seen and edited (hidden or
 * locked ones, or ones in a hidden or locked group inside, are left alone).
 */
function* reachedShapes(doc: PrimoDocument, ids: readonly NodeId[]): Generator<ShapeNode> {
  const usable = (id: NodeId) => doc.nodes[id].visible && !doc.nodes[id].locked;
  function* inside(id: NodeId): Generator<ShapeNode> {
    const node = doc.nodes[id];
    if (node.kind === "shape") {
      yield node;
      return;
    }
    for (const child of node.children) if (usable(child)) yield* inside(child);
  }
  for (const id of ids) if (id in doc.nodes) yield* inside(id);
}

/**
 * The shapes a combine would use, bottom to top: the selected shapes and the
 * visible, unlocked shapes inside selected groups, leaving out those with no
 * area (lines, text, unfilled paths with no closed piece).
 */
export function combinableShapes(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): NodeId[] {
  const picked = new Set<NodeId>();
  for (const node of reachedShapes(doc, ids)) {
    if (!picked.has(node.id) && outlineOf(node, registry)) picked.add(node.id);
  }
  return drawOrder(doc).filter((id) => picked.has(id));
}

/** True if the selection reaches two shapes to combine. Stops looking once it has. */
export function canCombine(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): boolean {
  const found = new Set<NodeId>();
  for (const node of reachedShapes(doc, ids)) {
    if (found.has(node.id) || !outlineOf(node, registry)) continue;
    found.add(node.id);
    if (found.size === 2) return true;
  }
  return false;
}

/** The group (or null, the top level) that receives the result: the topmost shape's. */
const receivingGroup = (doc: PrimoDocument, used: readonly NodeId[]): NodeId | null =>
  getNode(doc, used[used.length - 1]).parent;

/**
 * Groups that would be left empty once `removed` are gone (and so are removed
 * too). `keep`, the group that receives the result, is never empty.
 */
function emptiedGroups(
  doc: PrimoDocument,
  removed: ReadonlySet<NodeId>,
  keep: NodeId | null,
): NodeId[] {
  const gone = new Set(removed);
  const emptied: NodeId[] = [];
  // Children come after their group in draw order, so check from the end.
  for (const id of [...drawOrder(doc)].reverse()) {
    const node = doc.nodes[id];
    if (node.kind !== "group" || node.children.length === 0 || id === keep) continue;
    if (node.children.every((c) => gone.has(c))) {
      gone.add(id);
      emptied.push(id);
    }
  }
  return emptied;
}

/**
 * Nodes whose animation combining would drop: the shapes it uses, and groups
 * it would leave empty.
 */
export function animationsLostByCombine(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): NodeId[] {
  const used = combinableShapes(doc, ids, registry);
  if (used.length === 0) return [];
  return [...used, ...emptiedGroups(doc, new Set(used), receivingGroup(doc, used))].filter(
    (id) => doc.nodes[id].animation.tracks.length > 0,
  );
}

/** Animated groups above `id`. */
const animatedAncestors = (doc: PrimoDocument, id: NodeId): NodeId[] =>
  ancestors(doc, id).filter((g) => doc.nodes[g].animation.tracks.length > 0);

/**
 * Animated groups whose animation would start or stop applying to part of
 * the result: the result moves into the topmost shape's group, so a piece
 * from another group leaves that group's animation behind, or picks up the
 * receiving group's. Groups combining leaves empty aren't listed (see
 * `animationsLostByCombine`).
 */
export function animatedGroupsChangedByCombine(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): NodeId[] {
  const used = combinableShapes(doc, ids, registry);
  if (used.length === 0) return [];
  const receiving = new Set(animatedAncestors(doc, used[used.length - 1]));
  const emptied = new Set(emptiedGroups(doc, new Set(used), receivingGroup(doc, used)));
  const changed = new Set<NodeId>();
  for (const id of used) {
    const own = animatedAncestors(doc, id);
    for (const g of own) if (!receiving.has(g)) changed.add(g);
    for (const g of receiving) if (!own.includes(g)) changed.add(g);
  }
  return drawOrder(doc).filter((id) => changed.has(id) && !emptied.has(id));
}

export interface CombineOptions {
  id?: NodeId;
  registry?: ShapeRegistry;
}

/**
 * Replace shapes with one custom path: their union, the bottom one minus the
 * rest, their intersection, or where an odd number overlap. The path lands
 * in the topmost shape's place (its group, just below where it was), takes
 * the bottom shape's style, and is visible and unlocked. Groups left empty
 * are removed.
 *
 * Throws a `TreeError` if fewer than two of the shapes have an area, if the
 * receiving group is scaled to 0, or if `options.id` is taken. Returns
 * null if nothing would be left (e.g. no overlap to intersect).
 */
export function combineShapes(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  op: BooleanOp,
  options: CombineOptions = {},
): { doc: PrimoDocument; id: NodeId } | null {
  const registry = options.registry ?? shapes;
  const used = combinableShapes(doc, ids, registry);
  if (used.length < 2) throw new TreeError("Combining needs at least two shapes with an area");

  const topmost = used[used.length - 1];
  const bottom = getNode(doc, used[0]) as ShapeNode;
  const target = receivingGroup(doc, used);
  const targetWorld = parentWorldMatrix(doc, topmost);
  const det = targetWorld.a * targetWorld.d - targetWorld.b * targetWorld.c;
  if (det === 0 || !Number.isFinite(det)) {
    throw new TreeError("These shapes are in a group scaled to 0, so they can't be combined.");
  }
  const toTarget = invert(targetWorld);

  // Every outline in the target group's space. Affine maps keep curves exact.
  const outlines = used.map((id) => {
    const outline = outlineOf(getNode(doc, id) as ShapeNode, registry)!;
    const m = multiply(toTarget, worldMatrix(doc, id));
    return { ...outline, subpaths: mapSubpaths(outline.subpaths, (p) => apply(m, p)) };
  });
  const subpaths = combineOutlines(op, outlines);
  if (subpaths.length === 0) return null;
  const { geometry, center } = centeredPath(subpaths, "evenodd");

  const removed = new Set(used);
  const siblings = siblingList(doc, target);
  const index = siblings
    .slice(0, siblings.indexOf(topmost))
    .filter((id) => !removed.has(id)).length;
  const emptied = emptiedGroups(doc, removed, target);

  // Checked here, not left to addNode: by then the shapes (and their ids) are gone.
  if (options.id !== undefined && options.id in doc.nodes) {
    throw new TreeError(`Node "${options.id}" already exists`);
  }
  const node = createShapeNode("path", geometry, {
    id: options.id,
    name: BOOLEAN_LABELS[op],
    transform: { x: center.x, y: center.y },
    style: bottom.style,
    registry,
  });
  let next = removeNodes(doc, used);
  next = addNode(next, node, { parent: target, index });
  next = removeNodes(next, emptied);
  return { doc: next, id: node.id };
}
