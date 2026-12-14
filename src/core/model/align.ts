/**
 * Align and distribute. Everything is measured by visual bounds on the
 * artboard (`boundsIn`), so rotated shapes, groups and nodes nested in
 * transformed groups line up by what you see. Nodes move by translation only,
 * converted into each one's parent space.
 */
import { union, type Rect } from "../geometry/bbox";
import { applyLinear, invert } from "../geometry/matrix";
import { shapes, type ShapeRegistry } from "../shapes";
import { boundsIn, isAncestorOf, parentWorldMatrix } from "./selectors";
import { updateNode } from "./tree";
import type { NodeId, PrimoDocument } from "./types";

export type AlignEdge = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type Axis = "x" | "y";

export const ALIGN_EDGES: readonly AlignEdge[] = [
  "left",
  "center",
  "right",
  "top",
  "middle",
  "bottom",
];

/** The axis an edge lines up along, and where on a rect it sits (0 = start, 0.5 = middle, 1 = end). */
const EDGE: Record<AlignEdge, { axis: Axis; at: number }> = {
  left: { axis: "x", at: 0 },
  center: { axis: "x", at: 0.5 },
  right: { axis: "x", at: 1 },
  top: { axis: "y", at: 0 },
  middle: { axis: "y", at: 0.5 },
  bottom: { axis: "y", at: 1 },
};

const start = (r: Rect, axis: Axis) => (axis === "x" ? r.x : r.y);
const size = (r: Rect, axis: Axis) => (axis === "x" ? r.width : r.height);

interface Item {
  id: NodeId;
  bounds: Rect;
  movable: boolean;
}

/**
 * The selected nodes that have bounds (empty groups have none), without ones
 * inside another selected node. A node is movable unless it or a group above
 * it is locked, or a group above it is scaled to zero.
 */
function items(doc: PrimoDocument, ids: readonly NodeId[], registry: ShapeRegistry): Item[] {
  const present = [...new Set(ids)].filter((id) => id in doc.nodes);
  return present.flatMap((id) => {
    if (present.some((other) => other !== id && isAncestorOf(doc, other, id))) return [];
    const bounds = boundsIn(doc, id, undefined, registry);
    if (!bounds) return [];
    const m = parentWorldMatrix(doc, id);
    const det = m.a * m.d - m.b * m.c;
    const movable =
      !doc.nodes[id].locked && !isLockedInside(doc, id) && det !== 0 && Number.isFinite(det);
    return [{ id, bounds, movable }];
  });
}

function isLockedInside(doc: PrimoDocument, id: NodeId): boolean {
  for (let p = doc.nodes[id].parent; p !== null; p = doc.nodes[p].parent) {
    if (doc.nodes[p].locked) return true;
  }
  return false;
}

/** Move a node by `distance` along `axis`, measured on the artboard. */
function shift(doc: PrimoDocument, id: NodeId, axis: Axis, distance: number): PrimoDocument {
  if (Math.abs(distance) < 1e-9) return doc;
  const delta = axis === "x" ? { x: distance, y: 0 } : { x: 0, y: distance };
  const local = applyLinear(invert(parentWorldMatrix(doc, id)), delta);
  const t = doc.nodes[id].transform;
  return updateNode(doc, id, { transform: { ...t, x: t.x + local.x, y: t.y + local.y } });
}

/** True if `alignNodes` would move something: at least one unlocked node with bounds. */
export const canAlign = (
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): boolean => items(doc, ids, registry).some((i) => i.movable);

/**
 * True if `alignNodes` lines the nodes up with the artboard: only one of them
 * counts (a node inside another selected node, or an empty group, doesn't).
 */
export const alignsToArtboard = (
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): boolean => items(doc, ids, registry).length === 1;

/**
 * Line nodes up on one edge or middle. Two or more nodes align to their
 * combined bounds (locked ones count there, but stay put); a single node
 * aligns to the artboard.
 */
export function alignNodes(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  edge: AlignEdge,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const list = items(doc, ids, registry);
  if (list.length === 0) return doc;
  const { axis, at } = EDGE[edge];
  const target: Rect =
    list.length === 1
      ? { x: 0, y: 0, width: doc.artboard.width, height: doc.artboard.height }
      : union(list.map((i) => i.bounds))!;
  const line = start(target, axis) + size(target, axis) * at;
  return list
    .filter((i) => i.movable)
    .reduce(
      (d, i) => shift(d, i.id, axis, line - (start(i.bounds, axis) + size(i.bounds, axis) * at)),
      doc,
    );
}

/** The fewest unlocked nodes `distributeNodes` works on. */
export const DISTRIBUTE_MIN = 3;

/** True if `distributeNodes` has enough unlocked nodes to work on. */
export const canDistribute = (
  doc: PrimoDocument,
  ids: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): boolean => items(doc, ids, registry).filter((i) => i.movable).length >= DISTRIBUTE_MIN;

/**
 * Space nodes so the gaps between their bounds are equal along `axis`. They
 * keep their order (by center); the first and last stay where they are.
 * Locked nodes are left out. Needs `DISTRIBUTE_MIN` nodes.
 */
export function distributeNodes(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  axis: Axis,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const mid = (r: Rect) => start(r, axis) + size(r, axis) / 2;
  const list = items(doc, ids, registry)
    .filter((i) => i.movable)
    .sort((a, b) => mid(a.bounds) - mid(b.bounds));
  if (list.length < DISTRIBUTE_MIN) return doc;
  const first = list[0].bounds;
  const last = list[list.length - 1].bounds;
  const inner = list.slice(1, -1);
  const free =
    start(last, axis) -
    (start(first, axis) + size(first, axis)) -
    inner.reduce((sum, i) => sum + size(i.bounds, axis), 0);
  const gap = free / (list.length - 1);
  let at = start(first, axis) + size(first, axis) + gap;
  return inner.reduce((d, i) => {
    const moved = shift(d, i.id, axis, at - start(i.bounds, axis));
    at += size(i.bounds, axis) + gap;
    return moved;
  }, doc);
}
