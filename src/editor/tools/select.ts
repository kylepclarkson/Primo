import { fromPoints, intersects, type Rect } from "@/core/geometry/bbox";
import { rotateFromPointer, type HandleId } from "@/core/geometry/handles";
import { apply, applyLinear, invert, normalizeDegrees } from "@/core/geometry/matrix";
import { add, sub, type Vec2 } from "@/core/geometry/vec";
import {
  ancestors,
  boundsIn,
  isAncestorOf,
  isClickable,
  parentWorldMatrix,
  textEditable,
} from "@/core/model/selectors";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import { posedBounds } from "@/core/animation/pose";
import { resizeNode, rotateNode, rotationPivot } from "@/core/model/transform-node";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { SELECT_TOOL } from "@/store/ui-store";
import { keyAt, keyMove, keyResize, poseOf, poseOrigin } from "../auto-key";
import { withinClickSlop } from "./draw";
import { entersPathEdit } from "./path-edit";
import type { Tool, ToolContext, ToolPointerEvent } from "./types";

export { isClickable };

/** The node and its ancestors, outermost first. */
const chainOf = (doc: PrimoDocument, id: NodeId): NodeId[] => [...ancestors(doc, id).reverse(), id];

/**
 * What a click on `hit` selects: its top-level ancestor (a click inside a
 * group selects the group), or null if that node or any node above it is
 * locked or hidden. If a node on the way down is already selected (one picked
 * by double-click or in the Layers panel), that node is kept instead, so it
 * can be dragged; a sibling of a selected nested node is picked at the same
 * depth.
 */
export function selectableTarget(
  doc: PrimoDocument,
  hit: NodeId | null,
  selection: readonly NodeId[] = [],
): NodeId | null {
  if (hit === null || !(hit in doc.nodes) || !isClickable(doc, hit)) return null;
  const chain = chainOf(doc, hit);
  const selected = chain.findLast((id) => selection.includes(id));
  if (selected) return selected;
  // Inside a group entered by double-click, a click on a sibling of the
  // selected node picks that sibling, not the whole group.
  const parents = new Set(
    selection.filter((id) => id in doc.nodes).map((id) => doc.nodes[id].parent),
  );
  const sibling = chain.findLast(
    (id) => doc.nodes[id].parent !== null && parents.has(doc.nodes[id].parent),
  );
  return sibling ?? chain[0];
}

/**
 * What a double-click on `hit` selects: one level deeper than the selected
 * node on the way down to it (entering a group), or the top-level node if
 * nothing on the way is selected.
 */
export function enterTarget(
  doc: PrimoDocument,
  hit: NodeId | null,
  selection: readonly NodeId[],
): NodeId | null {
  if (hit === null || !(hit in doc.nodes) || !isClickable(doc, hit)) return null;
  const chain = chainOf(doc, hit);
  const level = chain.findLastIndex((id) => selection.includes(id));
  return chain[Math.min(level + 1, chain.length - 1)];
}

/** True if `hit` is the only selected node and its text can be edited on the canvas. */
export function entersTextEdit(
  doc: PrimoDocument,
  hit: NodeId | null,
  selection: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): hit is NodeId {
  return (
    hit !== null &&
    selection.length === 1 &&
    selection[0] === hit &&
    textEditable(doc, hit, registry) !== null
  );
}

/** False if the node sits inside a group scaled to zero, where pointer positions can't be mapped. */
export function hasUsableParent(doc: PrimoDocument, id: NodeId): boolean {
  const m = parentWorldMatrix(doc, id);
  const det = m.a * m.d - m.b * m.c;
  return det !== 0 && Number.isFinite(det);
}

/**
 * The selected nodes that can be dragged: unlocked, not inside another
 * selected node, and not inside a group scaled to zero.
 */
export function movableNodes(doc: PrimoDocument, selection: readonly NodeId[]): NodeId[] {
  const present = selection.filter((id) => id in doc.nodes && hasUsableParent(doc, id));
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

/**
 * Top-level, visible, unlocked nodes whose artboard bounds touch `rect` (the
 * marquee). With `time` (auto-key), their bounds as drawn at that moment.
 */
export function nodesInRect(doc: PrimoDocument, rect: Rect, time: number | null = null): NodeId[] {
  return doc.root.filter((id) => {
    if (!isClickable(doc, id)) return false;
    const bounds = time === null ? boundsIn(doc, id) : posedBounds(doc, id, time);
    return bounds !== null && intersects(bounds, rect);
  });
}

/** The node that shows handles: a single, clickable selection that isn't inside a group scaled to zero. */
export function handleTarget(doc: PrimoDocument, selection: readonly NodeId[]): NodeId | null {
  if (selection.length !== 1) return null;
  const id = selection[0];
  return id in doc.nodes && isClickable(doc, id) && hasUsableParent(doc, id) ? id : null;
}

type Drag =
  | {
      kind: "move";
      startDoc: PrimoDocument;
      ids: NodeId[];
      /** Artboard position of the first node's origin at the start, the point that snaps. */
      anchor: Vec2;
      pointerStart: Vec2;
      applied: Vec2;
      /** On a click without movement, select only this node (clicking one of several selected nodes). */
      collapseTo: NodeId | null;
      moved: boolean;
      /** With auto-key, the playhead time the drag keys; null to move the resting pose. */
      time: number | null;
    }
  | { kind: "resize"; startDoc: PrimoDocument; id: NodeId; handle: HandleId; time: number | null }
  | {
      kind: "rotate";
      startDoc: PrimoDocument;
      id: NodeId;
      /**
       * Pivot, start pointer and start rotation (as drawn: with auto-key, the
       * resting rotation plus the animated one), in the node's (posed) parent space.
       */
      pivot: Vec2;
      pointerStart: Vec2;
      rotation: number;
      time: number | null;
      /**
       * With auto-key, the rotation keyed last, not wrapped to ±180°: a key
       * is a turn to animate through, so 190° must not become -170°.
       */
      turned: number;
      /** The resting rotation, which auto-key leaves alone (0 without auto-key). */
      rest: number;
    }
  | { kind: "marquee"; start: Vec2; base: NodeId[] };

/** Pointer position in the parent space of node `id`. */
const toParent = (doc: PrimoDocument, id: NodeId, p: Vec2): Vec2 =>
  apply(invert(parentWorldMatrix(doc, id)), p);

/**
 * Select tool:
 * - click selects (a click inside a group selects the group; double-click
 *   goes one level into it), Shift-click adds or removes;
 * - dragging a node moves the selection, with its first node snapping to the grid;
 * - dragging on empty canvas draws a marquee that selects every top-level node
 *   it touches (Shift adds to the selection);
 * - on a single selection, the 8 handles resize (Shift keeps the aspect
 *   ratio) and the knob rotates (Shift snaps to 15°).
 * Alt turns snapping off. Each drag is one undo step. Double-clicking a
 * selected path (or pressing Enter) switches to editing its points.
 *
 * With auto-key on (`ToolContext.autoKeyTime`), the same gestures work on
 * the pose at the playhead and key it: moving keys translate, the knob keys
 * rotate and the handles key scale (about the node's origin, as the
 * animation scales), each drag one undo step with any track it creates.
 */
export function createSelectTool(): Tool {
  let drag: Drag | null = null;

  const startTransform = (event: ToolPointerEvent, ctx: ToolContext): boolean => {
    const doc = ctx.doc();
    const id = event.handle ? handleTarget(doc, ctx.selection()) : null;
    if (!event.handle || id === null) return false;
    const time = ctx.autoKeyTime();
    if (event.handle === "rotate" && time !== null) {
      // The animated rotation turns about the node's origin, in its posed parent's space.
      const pose = poseOf(doc, id, time, ctx.registry);
      drag = {
        kind: "rotate",
        startDoc: doc,
        id,
        pivot: add(pose.position, pose.move),
        pointerStart: apply(invert(pose.parent), event.point),
        // Shift snaps the angle drawn, so the resting rotation counts.
        rotation: doc.nodes[id].transform.rotation + pose.rotate,
        time,
        turned: pose.rotate,
        rest: doc.nodes[id].transform.rotation,
      };
    } else if (event.handle === "rotate") {
      drag = {
        kind: "rotate",
        startDoc: doc,
        id,
        pivot: rotationPivot(doc, id),
        pointerStart: toParent(doc, id, event.point),
        rotation: doc.nodes[id].transform.rotation,
        time,
        turned: 0,
        rest: 0,
      };
    } else {
      drag = { kind: "resize", startDoc: doc, id, handle: event.handle, time };
    }
    ctx.beginGesture();
    return true;
  };

  const startMarquee = (event: ToolPointerEvent, ctx: ToolContext) => {
    const base = event.shift ? [...ctx.selection()] : [];
    if (!event.shift) ctx.select([]);
    drag = { kind: "marquee", start: event.point, base };
  };

  return {
    id: SELECT_TOOL,

    onPointerDown(event, ctx) {
      if (startTransform(event, ctx)) return;
      const doc = ctx.doc();
      const selection = ctx.selection();
      const target = selectableTarget(doc, event.hit, selection);

      if (target === null) {
        startMarquee(event, ctx);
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
      const time = ctx.autoKeyTime();
      drag = {
        kind: "move",
        startDoc: doc,
        ids,
        // With auto-key, the origin where it's drawn at the playhead snaps.
        anchor:
          time === null
            ? apply(parentWorldMatrix(doc, ids[0]), { x: t.x, y: t.y })
            : poseOrigin(poseOf(doc, ids[0], time, ctx.registry)),
        pointerStart: event.point,
        applied: { x: 0, y: 0 },
        collapseTo,
        moved: false,
        time,
      };
      ctx.beginGesture();
    },

    onPointerMove(event, ctx) {
      if (!drag) return;
      if (drag.kind === "marquee") {
        const { start, base } = drag;
        const rect = fromPoints([start, event.point]);
        ctx.setMarquee(rect);
        const hits = nodesInRect(ctx.doc(), rect, ctx.autoKeyTime()).filter(
          (id) => !base.includes(id),
        );
        ctx.select([...base, ...hits]);
        return;
      }
      // Something else (undo, delete) closed this drag's undo step: stop, so the
      // stale starting document can't overwrite what it did.
      if (!ctx.inGesture()) {
        drag = null;
        return;
      }
      const { startDoc } = drag;

      if (drag.kind === "resize") {
        const { id, handle, time } = drag;
        const snapped = ctx.snap(event.point, event);
        const keepAspect = event.shift;
        if (time !== null) {
          const input = { handle, pointer: snapped, keepAspect };
          ctx.apply(() => keyResize(startDoc, id, input, time, ctx.newId, ctx.registry));
          return;
        }
        const pointer = toParent(startDoc, id, snapped);
        ctx.apply(() => resizeNode(startDoc, id, { handle, pointer, keepAspect }));
        return;
      }
      if (drag.kind === "rotate") {
        const { id, pivot, pointerStart, rotation, time } = drag;
        const pointer =
          time === null
            ? toParent(startDoc, id, event.point)
            : apply(invert(poseOf(startDoc, id, time, ctx.registry).parent), event.point);
        const angle = rotateFromPointer(pivot, pointerStart, pointer, rotation, {
          snap: event.shift,
        });
        if (time !== null) {
          // The turn nearest the last one: the pointer sweeps round continuously.
          const turned = drag.turned + normalizeDegrees(angle - drag.rest - drag.turned);
          drag.turned = turned;
          ctx.apply(() => keyAt(startDoc, id, "rotate", turned, time, ctx.newId));
          return;
        }
        ctx.apply(() => rotateNode(startDoc, id, angle));
        return;
      }

      if (event.point.x !== drag.pointerStart.x || event.point.y !== drag.pointerStart.y) {
        drag.moved = true;
      }
      const moved = add(drag.anchor, sub(event.point, drag.pointerStart));
      const delta = sub(ctx.snap(moved, event), drag.anchor);
      if (delta.x === drag.applied.x && delta.y === drag.applied.y) return;
      drag.applied = delta;
      const { ids, time } = drag;
      ctx.apply(() =>
        time === null
          ? moveBy(startDoc, ids, delta)
          : keyMove(startDoc, ids, delta, time, ctx.newId),
      );
    },

    onPointerUp(event, ctx) {
      if (!drag) return;
      const finished = drag;
      drag = null;
      if (finished.kind === "marquee") {
        ctx.setMarquee(null);
        // A click on empty canvas (no real drag) selects nothing new.
        if (withinClickSlop(finished.start, event.point, ctx.zoom())) ctx.select(finished.base);
        return;
      }
      ctx.endGesture();
      if (finished.kind === "move" && !finished.moved && finished.collapseTo !== null) {
        ctx.select([finished.collapseTo]);
      }
    },

    onDoubleClick(event, ctx) {
      const doc = ctx.doc();
      const target = enterTarget(doc, event.hit, ctx.selection());
      // Double-clicking a selected path edits its points, and selected text its text.
      if (entersPathEdit(doc, target, ctx.selection(), ctx.registry)) ctx.enterPathEdit(target);
      else if (entersTextEdit(doc, target, ctx.selection(), ctx.registry))
        ctx.enterTextEdit(target);
      else if (target !== null) ctx.select([target]);
    },

    onKey(key, ctx) {
      const selection = ctx.selection();
      const one = selection[0] ?? null;
      if (key !== "Enter" || drag) return false;
      if (entersPathEdit(ctx.doc(), one, selection, ctx.registry)) ctx.enterPathEdit(one);
      else if (entersTextEdit(ctx.doc(), one, selection, ctx.registry)) ctx.enterTextEdit(one);
      else return false;
      return true;
    },

    cancel(ctx: ToolContext) {
      if (!drag) return;
      const cancelled = drag;
      drag = null;
      if (cancelled.kind === "marquee") {
        ctx.setMarquee(null);
        ctx.select(cancelled.base);
        return;
      }
      if (ctx.inGesture()) ctx.cancelGesture();
    },
  };
}
