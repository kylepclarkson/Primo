/**
 * Pure document operations. Each takes a document and returns a new one; the
 * input is never modified (immer handles structural sharing and freezes the
 * result). Invalid operations throw a `TreeError`.
 *
 * Operations that move nodes between groups keep each node's world pose: the
 * node stays exactly where it is on the artboard. This is exact unless a
 * group combines rotation with non-uniform scale, which would need skew; the
 * skew is dropped (see plan §5.3).
 */
import { produce, type Draft } from "immer";
import { GROUP_ANIM_PROPS } from "../animation/types";
import { center, union } from "../geometry/bbox";
import {
  fromTransform,
  IDENTITY,
  invert,
  multiply,
  toTransform,
  translation,
  type Mat2D,
} from "../geometry/matrix";
import { shapes, type ShapeRegistry } from "../shapes";
import { clampName, emptyAnimation } from "./defaults";
import { newNodeId, type IdGenerator } from "./ids";
import {
  boundsIn,
  descendants,
  drawOrder,
  getGroup,
  getNode,
  isAncestorOf,
  parentWorldMatrix,
  TreeError,
  worldMatrix,
} from "./selectors";
import type { NodeId, Placement, PrimoDocument, SceneNode, Transform } from "./types";

export { TreeError } from "./selectors";

type DraftDoc = Draft<PrimoDocument>;

function listOf(draft: DraftDoc, parent: NodeId | null): NodeId[] {
  if (parent === null) return draft.root;
  const node = draft.nodes[parent];
  if (!node || node.kind !== "group") throw new TreeError(`Node "${parent}" is not a group`);
  return node.children;
}

const clampIndex = (index: number, length: number): number =>
  Math.max(0, Math.min(length, Math.trunc(index)));

function detach(draft: DraftDoc, id: NodeId): void {
  const list = listOf(draft, draft.nodes[id].parent);
  const i = list.indexOf(id);
  if (i !== -1) list.splice(i, 1);
}

function attach(draft: DraftDoc, id: NodeId, parent: NodeId | null, index: number): void {
  const list = listOf(draft, parent);
  list.splice(clampIndex(index, list.length), 0, id);
  draft.nodes[id].parent = parent;
}

/** Drop unknown and duplicate ids, and ids whose ancestor is also listed. */
function topLevelSelection(doc: PrimoDocument, ids: readonly NodeId[]): NodeId[] {
  const set = new Set(ids.filter((id) => id in doc.nodes));
  return [...set].filter(
    (id) => ![...set].some((other) => other !== id && isAncestorOf(doc, other, id)),
  );
}

/** Sort ids bottom to top in paint order. */
function byDrawOrder(doc: PrimoDocument, ids: readonly NodeId[]): NodeId[] {
  const order = new Map(drawOrder(doc).map((id, i) => [id, i]));
  return [...ids].sort((a, b) => order.get(a)! - order.get(b)!);
}

/**
 * Add a node. Defaults to the top of the top level. The node's `parent` field
 * is set from the placement; groups must be added empty.
 */
export function addNode(
  doc: PrimoDocument,
  node: SceneNode,
  placement: Partial<Placement> = {},
): PrimoDocument {
  if (node.id in doc.nodes) throw new TreeError(`Node "${node.id}" already exists`);
  if (node.kind === "group" && node.children.length > 0) {
    throw new TreeError("Add groups empty, then move nodes into them");
  }
  const parent = placement.parent ?? null;
  if (parent !== null) getGroup(doc, parent);
  return produce(doc, (draft) => {
    draft.nodes[node.id] = { ...structuredClone(node), parent } as Draft<SceneNode>;
    attach(draft, node.id, parent, placement.index ?? Infinity);
  });
}

/** Remove nodes and everything inside them. Unknown ids are ignored. */
export function removeNodes(doc: PrimoDocument, ids: readonly NodeId[]): PrimoDocument {
  const targets = topLevelSelection(doc, ids);
  if (targets.length === 0) return doc;
  return produce(doc, (draft) => {
    for (const id of targets) {
      const doomed = [id, ...descendants(doc, id)];
      detach(draft, id);
      for (const d of doomed) delete draft.nodes[d];
    }
  });
}

/** Fields that `updateNode` may change. Tree structure changes go through the other operations. */
export type NodePatch = Partial<
  Pick<SceneNode, "name" | "visible" | "locked" | "transform" | "animation">
> & { geometry?: unknown; style?: Partial<Extract<SceneNode, { kind: "shape" }>["style"]> };

/**
 * Patch a node's fields. Keys whose value is `undefined` are ignored, so a
 * patch can never blank out a required field.
 */
export function updateNode(doc: PrimoDocument, id: NodeId, patch: NodePatch): PrimoDocument {
  const node = getNode(doc, id);
  if (node.kind === "group" && (patch.geometry !== undefined || patch.style !== undefined)) {
    throw new TreeError("Groups have no geometry or style");
  }
  const groupOnly = new Set<string>(GROUP_ANIM_PROPS);
  const paintTrack = patch.animation?.tracks.find((t) => !groupOnly.has(t.prop));
  if (node.kind === "group" && paintTrack) {
    throw new TreeError(`Groups can't animate "${paintTrack.prop}"`);
  }
  return produce(doc, (draft) => {
    const target = draft.nodes[id];
    const { style, geometry, ...rest } = structuredClone(patch);
    Object.assign(target, definedOnly(rest));
    if (target.kind === "shape") {
      if (geometry !== undefined) target.geometry = geometry;
      if (style) Object.assign(target.style, definedOnly(style));
    }
  });
}

/** Copy of `obj` without the keys whose value is `undefined`. */
const definedOnly = <T extends object>(obj: T): Partial<T> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Invert a parent-space matrix, or explain why nodes can't be placed in it. */
function invertSpace(m: Mat2D): Mat2D {
  try {
    return invert(m);
  } catch {
    throw new TreeError("Can't place nodes inside a group that is scaled to zero");
  }
}

/** Transform that keeps a node's world matrix when its parent space becomes `newParentWorld`. */
const rebase = (oldWorld: Mat2D, newParentWorld: Mat2D): Transform =>
  toTransform(multiply(invertSpace(newParentWorld), oldWorld));

/**
 * Move a node to `index` in `parent`'s child list (counted after the node is
 * taken out of its current list), keeping its world pose.
 */
export function moveNode(
  doc: PrimoDocument,
  id: NodeId,
  parent: NodeId | null,
  index: number,
): PrimoDocument {
  const node = getNode(doc, id);
  if (parent !== null) {
    getGroup(doc, parent);
    if (parent === id || isAncestorOf(doc, id, parent)) {
      throw new TreeError("Can't move a group into itself");
    }
  }
  const transform =
    parent === node.parent
      ? node.transform
      : rebase(worldMatrix(doc, id), parent === null ? IDENTITY : worldMatrix(doc, parent));
  return produce(doc, (draft) => {
    detach(draft, id);
    attach(draft, id, parent, index);
    draft.nodes[id].transform = transform;
  });
}

/** Move a node within its own list (z-order). */
export const reorder = (doc: PrimoDocument, id: NodeId, index: number): PrimoDocument =>
  moveNode(doc, id, getNode(doc, id).parent, index);

/** Move a node `delta` places up (+) or down (−) within its list, clamped to the ends. */
export function shiftZ(doc: PrimoDocument, id: NodeId, delta: number): PrimoDocument {
  const { parent } = getNode(doc, id);
  const list = parent === null ? doc.root : getGroup(doc, parent).children;
  const index = clampIndex(list.indexOf(id) + delta, list.length - 1);
  return index === list.indexOf(id) ? doc : reorder(doc, id, index);
}

/**
 * Move several nodes one place up (+1) or down (−1) within their own lists.
 * Selected neighbours move together: a node blocked by the end of its list,
 * or by a selected node that couldn't move, stays put, so the selection
 * never reorders among itself.
 */
export function shiftZMany(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  delta: 1 | -1,
): PrimoDocument {
  const selected = new Set(topLevelSelection(doc, ids));
  const ordered = byDrawOrder(doc, [...selected]);
  if (delta > 0) ordered.reverse();
  return ordered.reduce((d, id) => {
    const { parent } = d.nodes[id];
    const list = parent === null ? d.root : getGroup(d, parent).children;
    const j = list.indexOf(id) + delta;
    if (j < 0 || j >= list.length || selected.has(list[j])) return d;
    return reorder(d, id, j);
  }, doc);
}

export interface GroupOptions {
  id?: NodeId;
  name?: string;
  registry?: ShapeRegistry;
}

/**
 * Put nodes in a new group. The group goes where the topmost selected node
 * was, is centered on the selection's bounds, and keeps the nodes' paint
 * order. Every node keeps its world pose.
 */
export function group(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  options: GroupOptions = {},
): { doc: PrimoDocument; groupId: NodeId } {
  const members = byDrawOrder(doc, topLevelSelection(doc, ids));
  if (members.length === 0) throw new TreeError("Nothing to group");
  const groupId = options.id ?? newNodeId();
  if (groupId in doc.nodes) throw new TreeError(`Node "${groupId}" already exists`);

  const topmost = members[members.length - 1];
  const target = getNode(doc, topmost).parent;
  const targetWorld = parentWorldMatrix(doc, topmost);

  // Center the group on the selection's bounds, measured in the target space.
  const toTarget = invertSpace(targetWorld);
  const bounds = union(
    members
      .map((id) => boundsIn(doc, id, toTarget, options.registry ?? shapes))
      .filter((r) => r !== null),
  );
  const c = bounds ? center(bounds) : { x: 0, y: 0 };
  const groupWorld = multiply(targetWorld, translation(c.x, c.y));

  // Where the group lands: the topmost member's slot, ignoring members taken out.
  const targetList = target === null ? doc.root : getGroup(doc, target).children;
  const memberSet = new Set(members);
  const insertAt = targetList
    .slice(0, targetList.indexOf(topmost))
    .filter((id) => !memberSet.has(id)).length;

  const newTransforms = new Map(
    members.map((id) => [id, rebase(worldMatrix(doc, id), groupWorld)]),
  );

  const next = produce(doc, (draft) => {
    for (const id of members) detach(draft, id);
    draft.nodes[groupId] = {
      kind: "group",
      id: groupId,
      name: options.name ?? "Group",
      parent: null,
      visible: true,
      locked: false,
      transform: { x: c.x, y: c.y, rotation: 0, scaleX: 1, scaleY: 1 },
      animation: emptyAnimation(),
      children: [],
    };
    attach(draft, groupId, target, insertAt);
    for (const id of members) {
      attach(draft, id, groupId, Infinity);
      draft.nodes[id].transform = newTransforms.get(id)!;
    }
  });
  return { doc: next, groupId };
}

/**
 * Dissolve a group: its children take its place in its parent, in the same
 * order, keeping their world pose. A hidden or locked group passes that state
 * on to its children, so nothing appears or becomes editable. The group's own
 * animation is dropped (the editor asks for confirmation first).
 */
export function ungroup(
  doc: PrimoDocument,
  groupId: NodeId,
): { doc: PrimoDocument; childIds: NodeId[] } {
  const g = getGroup(doc, groupId);
  const groupLocal = fromTransform(g.transform);
  const childIds = [...g.children];
  const transforms = new Map(
    childIds.map((id) => [
      id,
      toTransform(multiply(groupLocal, fromTransform(getNode(doc, id).transform))),
    ]),
  );
  const index = (g.parent === null ? doc.root : getGroup(doc, g.parent).children).indexOf(groupId);

  const next = produce(doc, (draft) => {
    detach(draft, groupId);
    childIds.forEach((id, i) => {
      attach(draft, id, g.parent, index + i);
      const child = draft.nodes[id];
      child.transform = transforms.get(id)!;
      if (!g.visible) child.visible = false;
      if (g.locked) child.locked = true;
    });
    delete draft.nodes[groupId];
  });
  return { doc: next, childIds };
}

export interface DuplicateOptions {
  newId?: IdGenerator;
  /** Added to each copy's position, in its parent's space. Default 10, 10. */
  offset?: { x: number; y: number };
}

/**
 * Copy nodes (with everything inside them). Each copy gets new ids, including
 * keyframe ids, and goes directly above its original. Returns the copies'
 * ids in the same order as the originals, bottom to top.
 */
export function duplicate(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  options: DuplicateOptions = {},
): { doc: PrimoDocument; ids: NodeId[] } {
  const newId = options.newId ?? newNodeId;
  const offset = options.offset ?? { x: 10, y: 10 };
  const originals = byDrawOrder(doc, topLevelSelection(doc, ids));
  const copies: NodeId[] = [];

  const next = produce(doc, (draft) => {
    const cloneSubtree = (id: NodeId, parent: NodeId | null): NodeId => {
      const source = getNode(doc, id);
      const copyId = newId();
      if (copyId in draft.nodes) throw new TreeError(`Node "${copyId}" already exists`);
      const copy = structuredClone(source) as Draft<SceneNode>;
      copy.id = copyId;
      copy.parent = parent;
      copy.animation.tracks.forEach((track) => track.keyframes.forEach((kf) => (kf.id = newId())));
      draft.nodes[copyId] = copy;
      if (copy.kind === "group" && source.kind === "group") {
        copy.children = source.children.map((child) => cloneSubtree(child, copyId));
      }
      return copyId;
    };

    for (const id of originals) {
      const source = getNode(doc, id);
      const copyId = cloneSubtree(id, source.parent);
      const copy = draft.nodes[copyId];
      copy.name = clampName(`${source.name} copy`);
      copy.transform.x += offset.x;
      copy.transform.y += offset.y;
      const list = listOf(draft, source.parent);
      list.splice(list.indexOf(id) + 1, 0, copyId);
      copies.push(copyId);
    }
  });
  return { doc: next, ids: copies };
}
