import { duplicate, group, removeNodes, shiftZMany, ungroup } from "@/core/model/tree";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import type { EditorStores } from "@/store/editor-stores";
import { SELECT_TOOL } from "@/store/ui-store";
import type { EditorAction } from "./keymap";
import { goToStart, togglePlay } from "./animation";
import { movableNodes, moveBy } from "./tools/select";

/** Things commands need from outside the stores. Tests pass their own. */
export interface CommandEnv {
  /** Ask the user a yes/no question. Defaults to `window.confirm`. */
  confirm?: (message: string) => boolean;
}

const defaultConfirm = (message: string): boolean =>
  typeof window === "undefined" || window.confirm(message);

/** Selected groups whose own animation ungrouping would drop. */
export function animatedGroups(doc: PrimoDocument, ids: readonly NodeId[]): NodeId[] {
  return ids.filter((id) => {
    const node = doc.nodes[id];
    return node?.kind === "group" && node.animation.tracks.length > 0;
  });
}

/**
 * Carry out an editor action against the stores. Shortcuts and buttons both
 * come through here, so they always do the same thing. Returns false if the
 * action did nothing (so the key's default can run).
 */
export function runAction(
  action: EditorAction,
  stores: EditorStores,
  env: CommandEnv = {},
): boolean {
  const { documents, ui } = stores;
  const docs = documents.getState();
  const view = ui.getState();
  const selection = view.selection.filter((id) => id in docs.doc.nodes);
  switch (action.type) {
    case "tool":
      view.setTool(action.tool);
      return true;
    case "undo":
      docs.undo();
      return true;
    case "redo":
      docs.redo();
      return true;
    case "delete": {
      if (selection.length === 0) return false;
      docs.apply((doc) => removeNodes(doc, selection));
      return true;
    }
    case "selectAll": {
      const { root, nodes } = docs.doc;
      view.select(root.filter((id) => nodes[id].visible && !nodes[id].locked));
      return true;
    }
    case "escape":
      if (view.tool !== SELECT_TOOL) view.setTool(SELECT_TOOL);
      else view.select([]);
      return true;
    case "nudge": {
      const ids = movableNodes(docs.doc, selection);
      if (ids.length === 0) return false;
      docs.apply((doc) => moveBy(doc, ids, { x: action.dx, y: action.dy }));
      return true;
    }
    case "zoomIn":
      view.zoomIn();
      return true;
    case "zoomOut":
      view.zoomOut();
      return true;
    case "zoomFit":
      view.zoomFit();
      return true;
    case "group": {
      if (selection.length === 0) return false;
      let groupId: NodeId | null = null;
      docs.apply((doc) => {
        const result = group(doc, selection);
        groupId = result.groupId;
        return result.doc;
      });
      if (groupId) view.select([groupId]);
      return true;
    }
    case "ungroup": {
      const groups = selection.filter((id) => docs.doc.nodes[id].kind === "group");
      if (groups.length === 0) return false;
      const animated = animatedGroups(docs.doc, groups);
      if (animated.length > 0) {
        const names = animated.map((id) => `"${docs.doc.nodes[id].name}"`).join(", ");
        const ask = env.confirm ?? defaultConfirm;
        if (!ask(`Ungrouping drops the animation on ${names}. Ungroup anyway?`)) return true;
      }
      const freed: NodeId[] = [];
      docs.apply((doc) =>
        groups.reduce((d, id) => {
          if (!(id in d.nodes)) return d;
          const result = ungroup(d, id);
          freed.push(...result.childIds);
          return result.doc;
        }, doc),
      );
      // Ungrouping a group and a group inside it frees the inner group's id, then deletes it.
      const { nodes } = documents.getState().doc;
      view.select(
        [...selection.filter((id) => !groups.includes(id)), ...freed].filter((id) => id in nodes),
      );
      return true;
    }
    case "duplicate": {
      if (selection.length === 0) return false;
      let copies: NodeId[] = [];
      docs.apply((doc) => {
        const result = duplicate(doc, selection);
        copies = result.ids;
        return result.doc;
      });
      view.select(copies);
      return true;
    }
    case "togglePlay":
      togglePlay(stores);
      return true;
    case "goToStart":
      goToStart(stores);
      return true;
    case "layer": {
      if (selection.length === 0) return false;
      docs.apply((doc) => shiftZMany(doc, selection, action.delta));
      return true;
    }
  }
}
