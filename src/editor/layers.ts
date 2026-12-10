import { isAncestorOf, siblingList } from "@/core/model/selectors";
import type { NodeId, Placement, PrimoDocument } from "@/core/model/types";

/** One row of the Layers panel. */
export interface LayerRow {
  id: NodeId;
  /** 0 for top-level nodes. */
  depth: number;
  isGroup: boolean;
  /** A group with at least one child. */
  hasChildren: boolean;
  /** True if the group is collapsed (always false for shapes and empty groups). */
  collapsed: boolean;
  /** Hidden or locked through an ancestor (the row's own toggles are off). */
  hiddenByParent: boolean;
  lockedByParent: boolean;
}

/**
 * The Layers panel's rows: the tree listed top first (the layer painted on
 * top comes first), each group followed by its children unless collapsed.
 */
export function layerRows(doc: PrimoDocument, collapsed: ReadonlySet<NodeId>): LayerRow[] {
  const rows: LayerRow[] = [];
  const walk = (ids: readonly NodeId[], depth: number, hidden: boolean, locked: boolean) => {
    for (const id of [...ids].reverse()) {
      const node = doc.nodes[id];
      const isGroup = node.kind === "group";
      const hasChildren = isGroup && node.children.length > 0;
      const shut = hasChildren && collapsed.has(id);
      rows.push({
        id,
        depth,
        isGroup,
        hasChildren,
        collapsed: shut,
        hiddenByParent: hidden,
        lockedByParent: locked,
      });
      if (isGroup && !shut) {
        walk(node.children, depth + 1, hidden || !node.visible, locked || node.locked);
      }
    }
  };
  walk(doc.root, 0, false, false);
  return rows;
}

/** Where a dragged row is dropped, relative to the row under the pointer. */
export type DropZone = "above" | "below" | "inside";

/**
 * Which zone of a row the pointer is in. `ratio` is its height from the top
 * of the row (0 to 1). Group rows have an "inside" band in the middle; an
 * expanded group's lower half is also "inside", because the rows right below
 * it are its own children.
 */
export function dropZone(
  ratio: number,
  row: Pick<LayerRow, "isGroup" | "hasChildren" | "collapsed">,
): DropZone {
  if (!row.isGroup) return ratio < 0.5 ? "above" : "below";
  if (ratio < 0.25) return "above";
  const expanded = row.hasChildren && !row.collapsed;
  if (ratio > 0.75 && !expanded) return "below";
  return "inside";
}

/**
 * Where `dragged` goes when dropped on `target`'s row, as a `moveNode`
 * placement, or null if the drop isn't allowed (onto itself or into its own
 * descendants). "above" in the panel means painted above.
 */
export function dropPlacement(
  doc: PrimoDocument,
  dragged: NodeId,
  target: NodeId,
  zone: DropZone,
): Placement | null {
  if (!(dragged in doc.nodes) || !(target in doc.nodes)) return null;
  if (dragged === target || isAncestorOf(doc, dragged, target)) return null;
  if (zone === "inside") {
    if (doc.nodes[target].kind !== "group") return null;
    // On top of the group's existing children.
    const count = siblingList(doc, target).filter((id) => id !== dragged).length;
    return { parent: target, index: count };
  }
  const { parent } = doc.nodes[target];
  const list = siblingList(doc, parent).filter((id) => id !== dragged);
  const i = list.indexOf(target);
  return { parent, index: zone === "above" ? i + 1 : i };
}
