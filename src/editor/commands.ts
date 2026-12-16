import {
  animatedGroupsChangedByCombine,
  animationsLostByCombine,
  BOOLEAN_LABELS,
  combinableShapes,
  combineShapes,
} from "@/core/model/combine";
import { alignNodes, canAlign, canDistribute, distributeNodes } from "@/core/model/align";
import {
  copyNodes,
  COPY_OFFSET,
  duplicate,
  group,
  pasteNodes,
  removeNodes,
  shiftZMany,
  TreeError,
  ungroup,
} from "@/core/model/tree";
import { posedBounds } from "@/core/animation/pose";
import { union } from "@/core/geometry/bbox";
import {
  ancestors,
  boundsIn,
  descendants,
  drawOrder,
  isClickable,
  placementOf,
} from "@/core/model/selectors";
import type { NodeId, Placement, PrimoDocument } from "@/core/model/types";
import { parseNodes, serializeNodes } from "@/core/persistence/project-file";
import type { EditorStores } from "@/store/editor-stores";
import { SELECT_TOOL } from "@/store/ui-store";
import type { EditorAction } from "./keymap";
import { goToStart, togglePlay } from "./animation";
import { hasUsableParent, movableNodes, moveBy } from "./tools/select";
import { keyMove } from "./auto-key";
import { newNodeId, type IdGenerator } from "@/core/model/ids";

/** Things commands need from outside the stores. Tests pass their own. */
export interface CommandEnv {
  /** Ask the user a yes/no question. Defaults to `window.confirm`. */
  confirm?: (message: string) => boolean;
  /** Ids for new keyframes (auto-key nudges). Defaults to `newNodeId`. */
  newId?: IdGenerator;
}

const defaultConfirm = (message: string): boolean =>
  typeof window === "undefined" || window.confirm(message);

/**
 * True if deleting the node would remove a locked layer: it is locked, it is
 * inside a locked group, or it is a group with a locked layer inside.
 */
export function isProtected(doc: PrimoDocument, id: NodeId): boolean {
  return [...ancestors(doc, id), id, ...descendants(doc, id)].some((i) => doc.nodes[i].locked);
}

/** Selected groups whose own animation ungrouping would drop. */
export function animatedGroups(doc: PrimoDocument, ids: readonly NodeId[]): NodeId[] {
  return ids.filter((id) => {
    const node = doc.nodes[id];
    return node?.kind === "group" && node.animation.tracks.length > 0;
  });
}

/**
 * What to ask before combining, if anything: animations it would drop, and
 * animated groups whose animation would start or stop applying to a piece.
 */
export function combineQuestion(doc: PrimoDocument, ids: readonly NodeId[]): string | null {
  const names = (list: NodeId[]) => list.map((id) => `"${doc.nodes[id].name}"`).join(", ");
  const lost = animationsLostByCombine(doc, ids);
  const changed = animatedGroupsChangedByCombine(doc, ids);
  if (lost.length === 0 && changed.length === 0) return null;
  const parts: string[] = [];
  if (lost.length > 0) parts.push(`Combining drops the animation on ${names(lost)}.`);
  if (changed.length > 0) {
    parts.push(
      `The result goes into the topmost shape's group, so the animation on ${names(changed)} ` +
        "will move different parts of it than before.",
    );
  }
  return `${parts.join(" ")} Combine anyway?`;
}

/**
 * Where pasted layers go: just above the topmost selected node, in its group
 * (if that group can be edited and isn't scaled to zero), else at the top of
 * the top level.
 */
export function pastePlacement(doc: PrimoDocument, selection: readonly NodeId[]): Placement {
  const top = { parent: null, index: doc.root.length };
  const chosen = new Set(selection);
  const topmost = drawOrder(doc).findLast((id) => chosen.has(id));
  if (topmost === undefined) return top;
  const { parent, index } = placementOf(doc, topmost);
  if (parent !== null && !(isClickable(doc, parent) && hasUsableParent(doc, topmost))) return top;
  return { parent, index: index + 1 };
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
      const doomed = selection.filter((id) => !isProtected(docs.doc, id));
      if (doomed.length > 0) docs.apply((doc) => removeNodes(doc, doomed));
      if (doomed.length < selection.length) {
        view.setNotice({
          kind: "info",
          message:
            doomed.length === 0
              ? "Locked layers, and groups with a locked layer inside, can't be deleted. Unlock them first."
              : "Locked layers, and groups with a locked layer inside, weren't deleted.",
        });
      }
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
      const delta = { x: action.dx, y: action.dy };
      if (view.autoKey) {
        // Key translate at the playhead; a run of nudges there is one undo step.
        // Key the frame on screen: stop there first, as a press on the canvas does.
        const playback = stores.playback.getState();
        if (playback.playing) playback.setPlaying(false);
        const time = stores.playback.getState().time;
        view.setMode("preview");
        const newId = env.newId ?? newNodeId;
        docs.applyMerged(`nudge:${time}:${ids.join(",")}`, (doc) =>
          keyMove(doc, ids, delta, time, newId),
        );
        return true;
      }
      docs.apply((doc) => moveBy(doc, ids, delta));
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
    case "zoomSelection": {
      // Where the layers are drawn: in preview, the frame at the playhead.
      const time = view.mode === "preview" ? stores.playback.getState().time : null;
      const bounds = (id: NodeId) =>
        time === null ? boundsIn(docs.doc, id) : posedBounds(docs.doc, id, time);
      const rect = union(selection.flatMap((id) => bounds(id) ?? []));
      if (!rect) return false;
      view.frameRect(rect);
      return true;
    }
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
    case "combine": {
      if (combinableShapes(docs.doc, selection).length < 2) return false;
      const question = combineQuestion(docs.doc, selection);
      if (question && !(env.confirm ?? defaultConfirm)(question)) return true;
      let result: ReturnType<typeof combineShapes>;
      try {
        result = combineShapes(docs.doc, selection, action.op);
      } catch (e) {
        // A group scaled to 0 (a TreeError, with its own message), or the
        // clipping library failing on unusual geometry.
        const message =
          e instanceof TreeError
            ? e.message
            : "These shapes couldn't be combined. Try moving or resizing them slightly.";
        if (!(e instanceof TreeError)) console.error(e);
        view.setNotice({ kind: "error", message });
        return true;
      }
      if (!result) {
        view.setNotice({
          kind: "info",
          message: `${BOOLEAN_LABELS[action.op]} would leave nothing, so the shapes are unchanged.`,
        });
        return true;
      }
      docs.apply(() => result.doc);
      view.select([result.id]);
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
    case "copy": {
      const nodes = copyNodes(docs.doc, selection);
      if (!nodes) return false;
      view.setClipboard({ nodes, text: serializeNodes(nodes), step: 1 });
      return true;
    }
    case "cut": {
      if (selection.length === 0) return false;
      const doomed = selection.filter((id) => !isProtected(docs.doc, id));
      const nodes = copyNodes(docs.doc, doomed);
      if (nodes) {
        view.setClipboard({ nodes, text: serializeNodes(nodes), step: 0 });
        docs.apply((doc) => removeNodes(doc, doomed));
      }
      if (doomed.length < selection.length) {
        view.setNotice({
          kind: "info",
          message:
            doomed.length === 0
              ? "Locked layers, and groups with a locked layer inside, can't be cut. Unlock them first."
              : "Locked layers, and groups with a locked layer inside, weren't cut.",
        });
      }
      // False when nothing was cut, so the clipboard is left alone.
      return nodes !== null;
    }
    case "paste": {
      let clip = view.clipboard;
      // Whatever is on the system clipboard is newer than this tab's copy:
      // layers (perhaps from another tab) are pasted, anything else means
      // there are no layers to paste. Without the text (no paste event came)
      // this tab's copy is used.
      if (action.text !== undefined && action.text !== clip?.text) {
        const nodes = parseNodes(action.text);
        if (!nodes) return false;
        clip = { nodes, text: action.text, step: 1 };
      }
      if (!clip) return false;
      const step = action.inPlace ? 0 : clip.step;
      const offset = { x: COPY_OFFSET.x * step, y: COPY_OFFSET.y * step };
      let result: ReturnType<typeof pasteNodes>;
      try {
        result = pasteNodes(docs.doc, clip.nodes, {
          ...pastePlacement(docs.doc, selection),
          offset,
        });
      } catch (e) {
        if (!(e instanceof TreeError)) throw e;
        view.setNotice({ kind: "error", message: e.message });
        return true;
      }
      docs.apply(() => result.doc);
      view.setClipboard({ ...clip, step: action.inPlace ? clip.step : clip.step + 1 });
      view.select(result.ids);
      return true;
    }
    case "align":
      if (!canAlign(docs.doc, selection)) return false;
      docs.apply((doc) => alignNodes(doc, selection, action.edge));
      return true;
    case "distribute":
      if (!canDistribute(docs.doc, selection)) return false;
      docs.apply((doc) => distributeNodes(doc, selection, action.axis));
      return true;
    case "togglePlay":
      togglePlay(stores);
      return true;
    case "goToStart":
      goToStart(stores);
      return true;
    case "showShortcuts":
      view.setShortcutsOpen(true);
      return true;
    case "layer": {
      if (selection.length === 0) return false;
      docs.apply((doc) => shiftZMany(doc, selection, action.delta));
      return true;
    }
  }
}
