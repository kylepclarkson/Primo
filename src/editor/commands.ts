import { removeNodes } from "@/core/model/tree";
import type { EditorStores } from "@/store/editor-stores";
import { SELECT_TOOL } from "@/store/ui-store";
import type { EditorAction } from "./keymap";
import { movableNodes, moveBy } from "./tools/select";

/**
 * Carry out an editor action against the stores. Shortcuts and toolbar
 * buttons both come through here, so they always do the same thing. Returns
 * false if the action did nothing (so the key's default can run).
 */
export function runAction(action: EditorAction, { documents, ui }: EditorStores): boolean {
  const docs = documents.getState();
  const view = ui.getState();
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
      if (view.selection.length === 0) return false;
      docs.apply((doc) => removeNodes(doc, view.selection));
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
      const ids = movableNodes(docs.doc, view.selection);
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
  }
}
