import { apply, applyLinear, invert } from "@/core/geometry/matrix";
import { add, sub, type Vec2 } from "@/core/geometry/vec";
import { ancestors, isAncestorOf, parentWorldMatrix } from "@/core/model/selectors";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { SELECT_TOOL } from "@/store/ui-store";
import type { Tool, ToolContext } from "./types";

/**
 * What a click on `hit` selects: its top-level ancestor (a click inside a
 * group selects the group), or null if that node or any node above it is
 * locked or hidden.
 */
export function selectableTarget(doc: PrimoDocument, hit: NodeId | null): NodeId | null {
  if (hit === null || !(hit in doc.nodes)) return null;
  const chain = [hit, ...ancestors(doc, hit)];
  if (chain.some((id) => doc.nodes[id].locked || !doc.nodes[id].visible)) return null;
  return chain[chain.length - 1];
}

/** The selected nodes that can be dragged: unlocked, and not inside another selected node. */
export function movableNodes(doc: PrimoDocument, selection: readonly NodeId[]): NodeId[] {
  const present = selection.filter((id) => id in doc.nodes);
  return present.filter(
    (id) =>
      !doc.nodes[id].locked &&
      !present.some((other) => other !== id && isAncestorOf(doc, other, id)),
  );
}

/** Move nodes by `delta` (artboard space), whatever group each one is in. */
export function moveBy(doc: PrimoDocument, ids: readonly NodeId[], delta: Vec2): PrimoDocument {
  return ids.reduce((d, id) => {
    const local = applyLinear(invert(parentWorldMatrix(d, id)), delta);
    const t = d.nodes[id].transform;
    return updateNode(d, id, { transform: { ...t, x: t.x + local.x, y: t.y + local.y } });
  }, doc);
}

interface Drag {
  startDoc: PrimoDocument;
  ids: NodeId[];
  /** Artboard position of the first node's origin at the start, the point that snaps. */
  anchor: Vec2;
  pointerStart: Vec2;
  applied: Vec2;
  /** On a click without movement, select only this node (clicking one of several selected nodes). */
  collapseTo: NodeId | null;
  moved: boolean;
}

/**
 * Select tool: click selects (a click inside a group selects the group),
 * Shift-click adds or removes, clicking empty canvas clears the selection, and
 * dragging moves the selection. A drag is one undo step. While dragging, the
 * first node's position snaps to the grid (Alt turns snapping off).
 */
export function createSelectTool(): Tool {
  let drag: Drag | null = null;

  return {
    id: SELECT_TOOL,

    onPointerDown(event, ctx) {
      const doc = ctx.doc();
      const target = selectableTarget(doc, event.hit);
      const selection = ctx.selection();

      if (target === null) {
        if (!event.shift) ctx.select([]);
        return;
      }
      if (event.shift) {
        const removing = selection.includes(target);
        ctx.select(removing ? selection.filter((id) => id !== target) : [...selection, target]);
        if (removing) return;
      } else if (!selection.includes(target)) {
        ctx.select([target]);
      }
      const collapseTo = !event.shift && ctx.selection().length > 1 ? target : null;

      const ids = movableNodes(doc, ctx.selection());
      if (ids.length === 0) return;
      const t = doc.nodes[ids[0]].transform;
      drag = {
        startDoc: doc,
        ids,
        anchor: apply(parentWorldMatrix(doc, ids[0]), { x: t.x, y: t.y }),
        pointerStart: event.point,
        applied: { x: 0, y: 0 },
        collapseTo,
        moved: false,
      };
      ctx.beginGesture();
    },

    onPointerMove(event, ctx) {
      if (!drag) return;
      // Something else (undo, delete) closed this drag's undo step: stop, so the
      // stale starting document can't overwrite what it did.
      if (!ctx.inGesture()) {
        drag = null;
        return;
      }
      if (event.point.x !== drag.pointerStart.x || event.point.y !== drag.pointerStart.y) {
        drag.moved = true;
      }
      const moved = add(drag.anchor, sub(event.point, drag.pointerStart));
      const delta = sub(ctx.snap(moved, event), drag.anchor);
      if (delta.x === drag.applied.x && delta.y === drag.applied.y) return;
      drag.applied = delta;
      const { startDoc, ids } = drag;
      ctx.apply(() => moveBy(startDoc, ids, delta));
    },

    onPointerUp(_event, ctx) {
      if (!drag) return;
      const { moved, collapseTo } = drag;
      drag = null;
      ctx.endGesture();
      if (!moved && collapseTo !== null) ctx.select([collapseTo]);
    },

    cancel(ctx: ToolContext) {
      if (!drag) return;
      const open = ctx.inGesture();
      drag = null;
      if (open) ctx.cancelGesture();
    },
  };
}
