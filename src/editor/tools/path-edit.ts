import { apply, invert, shiftOrigin } from "@/core/geometry/matrix";
import { hasHandles, isSmooth } from "@/core/geometry/path-data";
import { add, distance, sub, type Vec2 } from "@/core/geometry/vec";
import { editablePath, worldMatrix } from "@/core/model/selectors";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument, ShapeNode } from "@/core/model/types";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import type { VertexEdit, VertexPart, VertexRef } from "@/core/shapes/types";
import { PATH_EDIT_TOOL } from "@/store/ui-store";
import { withinClickSlop } from "./draw";
import { CLOSE_RADIUS } from "./pen";
import type { Tool, ToolContext } from "./types";

export { editablePath };

/** Apply a vertex edit to the node, moving its origin by the edit's shift so nothing else moves on screen. */
function applyEdit(doc: PrimoDocument, node: ShapeNode, edit: VertexEdit<unknown>): PrimoDocument {
  if (edit.geometry === node.geometry) return doc;
  return updateNode(doc, node.id, {
    geometry: edit.geometry,
    transform: shiftOrigin(node.transform, edit.shift),
  });
}

/** Artboard point → the node's local frame (through every group above it). */
const toLocal = (doc: PrimoDocument, id: NodeId, p: Vec2): Vec2 =>
  apply(invert(worldMatrix(doc, id)), p);

/**
 * Move a point or handle of path `id` to `point` (artboard space). With
 * `linked`, a handle's partner turns to stay opposite it (see `VertexAccess.move`).
 */
export function moveVertex(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  part: VertexPart,
  point: Vec2,
  registry: ShapeRegistry = shapes,
  linked = false,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  const local = toLocal(doc, id, point);
  const edit = path.vertices.move(path.node.geometry, ref, part, local, linked);
  return applyEdit(doc, path.node, edit);
}

/** The anchor `ref` of path `id`, if it exists. */
function anchorOf(doc: PrimoDocument, id: NodeId, ref: VertexRef, registry: ShapeRegistry) {
  const path = editablePath(doc, id, registry);
  return path?.vertices.subpaths(path.node.geometry)[ref.subpath]?.nodes[ref.index];
}

/**
 * Turn a point of path `id` from a corner (no handles) into a smooth point,
 * or from a point with handles into a corner (see `VertexAccess.setSmooth`).
 */
export function togglePointSmooth(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  const n = anchorOf(doc, id, ref, registry);
  if (!path || !n) return doc;
  return applyEdit(
    doc,
    path.node,
    path.vertices.setSmooth(path.node.geometry, ref, !hasHandles(n)),
  );
}

/**
 * Bend segment `segment` of path `id` so the spot on it nearest `grab` moves
 * to `to` (both artboard space), by moving both its handles.
 */
export function bendSegment(
  doc: PrimoDocument,
  id: NodeId,
  segment: VertexRef,
  grab: Vec2,
  to: Vec2,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  const g = path.node.geometry;
  const from = toLocal(doc, id, grab);
  const t = path.vertices.nearest(g, segment, from);
  const edit = path.vertices.bend(g, segment, t, sub(toLocal(doc, id, to), from));
  return applyEdit(doc, path.node, edit);
}

/**
 * Add a point on segment `segment` of path `id`, at the spot nearest `point`
 * (artboard space). The outline doesn't change. Returns the new point's ref.
 */
export function splitSegment(
  doc: PrimoDocument,
  id: NodeId,
  segment: VertexRef,
  point: Vec2,
  registry: ShapeRegistry = shapes,
): { doc: PrimoDocument; ref: VertexRef | null } {
  const path = editablePath(doc, id, registry);
  if (!path) return { doc, ref: null };
  const g = path.node.geometry;
  const t = path.vertices.nearest(g, segment, toLocal(doc, id, point));
  const edit = path.vertices.split(g, segment, t);
  if (edit.geometry === g) return { doc, ref: null };
  return {
    doc: applyEdit(doc, path.node, edit),
    ref: { subpath: segment.subpath, index: segment.index + 1 },
  };
}

/** Remove a point of path `id`, unless its piece would be left with too few. */
export function removeVertex(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  return applyEdit(doc, path.node, path.vertices.remove(path.node.geometry, ref));
}

/** Open or close piece `subpath` of path `id` (see `VertexAccess.setClosed`). */
export function setPathClosed(
  doc: PrimoDocument,
  id: NodeId,
  subpath: number,
  closed: boolean,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  return applyEdit(doc, path.node, path.vertices.setClosed(path.node.geometry, subpath, closed));
}

/** Cut path `id` at a point: a closed piece opens there, an open one splits in two. */
export function cutPath(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  return applyEdit(doc, path.node, path.vertices.cut(path.node.geometry, ref));
}

/** Close open piece `subpath` of path `id`, merging its last point into its first. */
export function joinPath(
  doc: PrimoDocument,
  id: NodeId,
  subpath: number,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  return applyEdit(doc, path.node, path.vertices.join(path.node.geometry, subpath));
}

/**
 * If `ref` is an end of an open piece that can be closed by dragging it onto
 * its other end, that other end (and where it is, in artboard space).
 */
function joinTarget(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  registry: ShapeRegistry,
): { ref: VertexRef; point: Vec2 } | null {
  const path = editablePath(doc, id, registry);
  const g = path?.node.geometry;
  const s = path?.vertices.subpaths(g)[ref.subpath];
  if (!path || !s || s.closed) return null;
  const last = s.nodes.length - 1;
  if (ref.index !== 0 && ref.index !== last) return null;
  // The two ends merge, so one point fewer must still be enough to close.
  if (path.vertices.join(g, ref.subpath).geometry === g) return null;
  const other = { subpath: ref.subpath, index: ref.index === 0 ? last : 0 };
  const point = vertexPosition(doc, id, other, "anchor", registry);
  return point && { ref: other, point };
}

/** Artboard position of a point or handle, or null if it doesn't exist. */
export function vertexPosition(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  part: VertexPart,
  registry: ShapeRegistry = shapes,
): Vec2 | null {
  const path = editablePath(doc, id, registry);
  const n = path?.vertices.subpaths(path.node.geometry)[ref.subpath]?.nodes[ref.index];
  const local = part === "anchor" ? n : n?.[part];
  return local ? apply(worldMatrix(doc, id), local) : null;
}

/** The end of segment `segment` (its first or last point) nearer `point` (artboard space). */
function segmentEnd(
  doc: PrimoDocument,
  id: NodeId,
  segment: VertexRef,
  point: Vec2,
  registry: ShapeRegistry,
): VertexRef | null {
  const path = editablePath(doc, id, registry);
  const count = path?.vertices.subpaths(path.node.geometry)[segment.subpath]?.nodes.length;
  if (!count) return null;
  const ends = [segment, { subpath: segment.subpath, index: (segment.index + 1) % count }];
  const near = (ref: VertexRef) => {
    const p = vertexPosition(doc, id, ref, "anchor", registry);
    return p ? distance(p, point) : Infinity;
  };
  return near(ends[1]) < near(ends[0]) ? ends[1] : ends[0];
}

interface Drag {
  startDoc: PrimoDocument;
  ref: VertexRef;
  part: VertexPart;
  /** Where the dragged point was, and where the pointer went down, in artboard space. */
  origin: Vec2;
  pointerStart: Vec2;
  moved: boolean;
  /** The other end of the dragged piece, when the drag has reached it. */
  join: VertexRef | null;
  /** A handle of a smooth point: its partner turns with it (unless Alt is held). */
  linked: boolean;
}

/** An Alt-drag on a segment, bending it. */
interface Bend {
  startDoc: PrimoDocument;
  segment: VertexRef;
  pointerStart: Vec2;
  moved: boolean;
}

/** Longest gap (ms) between two Alt-clicks on a point that still counts as a double-click. */
export const DOUBLE_CLICK_MS = 500;

const sameRef = (a: VertexRef | null | undefined, b: VertexRef) =>
  a?.subpath === b.subpath && a.index === b.index;

/**
 * Path edit tool, for the path in `ui.pathEdit`: drag a point (snapped to the
 * grid) or a curve handle to move it; click a segment to add a point there
 * (and drag to move it on); Delete or Backspace removes the selected point,
 * and X cuts the outline there. Dragging an open piece's end onto its other
 * end closes it. Double-clicking a point, or Alt-clicking it, turns a corner
 * smooth or a smooth point (or any point with handles) into a corner.
 * Dragging a handle of a smooth point turns its partner with it; Alt-drag
 * moves it alone. Alt-dragging a segment bends it (Alt-clicking one adds no point).
 * Each drag, insert, removal or toggle is one undo step, and works whatever the
 * path's rotation, scale or groups. Esc or Enter goes back to the select
 * tool; a press away from the path does too, and the select tool takes over
 * that press (see Canvas), so it can select and drag what was pressed.
 */
export function createPathEditTool(now: () => number = () => performance.now()): Tool {
  let drag: Drag | null = null;
  let bend: Bend | null = null;
  /**
   * The point the last press on a segment added, and how many presses since.
   * A double-click on a segment adds a point with its first press, and its
   * second lands on that point: the double-click mustn't toggle it.
   */
  let added: { ref: VertexRef; presses: number } | null = null;
  /** The last point an Alt-click toggled, and when, so a double-click's second Alt-click doesn't toggle it back. */
  let altToggle: { ref: VertexRef; at: number } | null = null;

  const startDrag = (
    ctx: ToolContext,
    id: NodeId,
    ref: VertexRef,
    part: VertexPart,
    pointer: Vec2,
  ) => {
    const doc = ctx.doc();
    const origin = vertexPosition(doc, id, ref, part, ctx.registry);
    const n = anchorOf(doc, id, ref, ctx.registry);
    if (!origin || !n) return;
    const linked = part !== "anchor" && isSmooth(n);
    drag = {
      startDoc: doc,
      ref,
      part,
      origin,
      pointerStart: pointer,
      moved: false,
      join: null,
      linked,
    };
  };

  return {
    id: PATH_EDIT_TOOL,

    onPointerDown(event, ctx) {
      const edit = ctx.pathEdit();
      const doc = ctx.doc();
      if (!edit || !editablePath(doc, edit.id, ctx.registry)) {
        ctx.exitPathEdit();
        return "pass";
      }
      const { id } = edit;
      if (added) added.presses++;
      if (event.vertex) {
        ctx.setPathVertex(event.vertex.ref);
        ctx.beginGesture();
        startDrag(ctx, id, event.vertex.ref, event.vertex.part, event.point);
        return;
      }
      if (event.segment && event.alt) {
        ctx.beginGesture();
        ctx.setPathVertex(null);
        bend = { startDoc: doc, segment: event.segment, pointerStart: event.point, moved: false };
        return;
      }
      if (event.segment) {
        ctx.beginGesture();
        const split = splitSegment(doc, id, event.segment, event.point, ctx.registry);
        // At a segment's end there's already a point: take that one instead.
        const ref = split.ref ?? segmentEnd(doc, id, event.segment, event.point, ctx.registry);
        if (!ref) return;
        if (split.ref) {
          ctx.apply(() => split.doc);
          added = { ref: split.ref, presses: 0 };
        }
        ctx.setPathVertex(ref);
        startDrag(ctx, id, ref, "anchor", event.point);
        return;
      }
      if (event.hit === id) {
        ctx.setPathVertex(null);
        return;
      }
      // A press away from the path: stop editing, and let the select tool
      // take the press, to select (and drag, or marquee) from there.
      ctx.exitPathEdit();
      return "pass";
    },

    onPointerMove(event, ctx) {
      const edit = ctx.pathEdit();
      if (!ctx.inGesture()) {
        drag = null;
        bend = null;
        return;
      }
      if (bend && edit) {
        // A wobble during an Alt-click doesn't bend anything.
        if (!bend.moved && withinClickSlop(bend.pointerStart, event.point, ctx.zoom())) return;
        bend.moved = true;
        const { startDoc, segment, pointerStart } = bend;
        ctx.apply(() =>
          bendSegment(startDoc, edit.id, segment, pointerStart, event.point, ctx.registry),
        );
        return;
      }
      if (!drag || !edit) return;
      if (!drag.moved && withinClickSlop(drag.pointerStart, event.point, ctx.zoom())) return;
      drag.moved = true;
      const { startDoc, ref, part, origin, pointerStart } = drag;
      const moved = add(origin, sub(event.point, pointerStart));
      // Points snap to the grid; curve handles move freely.
      let point = part === "anchor" ? ctx.snap(moved, event) : moved;
      // An open piece's end dragged onto its other end snaps there, to join them.
      const target = part === "anchor" ? joinTarget(startDoc, edit.id, ref, ctx.registry) : null;
      const joins = target !== null && distance(moved, target.point) * ctx.zoom() <= CLOSE_RADIUS;
      if (joins) point = target.point;
      drag.join = joins ? target.ref : null;
      ctx.setPathJoin(drag.join);
      const linked = drag.linked && !event.alt;
      ctx.apply(() => moveVertex(startDoc, edit.id, ref, part, point, ctx.registry, linked));
    },

    onPointerUp(event, ctx) {
      const finished = drag;
      drag = null;
      bend = null;
      ctx.setPathJoin(null);
      if (!ctx.inGesture()) return;
      const edit = ctx.pathEdit();
      if (finished && !finished.moved && finished.part === "anchor" && event.alt && edit) {
        // Alt-click: toggle the point between corner and smooth, unless it's
        // the second click of a double-click, which would only toggle it back.
        const at = now();
        const second =
          altToggle !== null &&
          sameRef(altToggle.ref, finished.ref) &&
          at - altToggle.at <= DOUBLE_CLICK_MS;
        altToggle = second ? null : { ref: finished.ref, at };
        if (!second) {
          ctx.apply((doc) => togglePointSmooth(doc, edit.id, finished.ref, ctx.registry));
        }
      }
      if (finished?.join && edit) {
        const { subpath } = finished.join;
        ctx.apply((doc) => joinPath(doc, edit.id, subpath, ctx.registry));
        // The two ends are now the piece's first point.
        ctx.setPathVertex({ subpath, index: 0 });
      }
      ctx.endGesture();
    },

    onDoubleClick(event, ctx) {
      const edit = ctx.pathEdit();
      const fresh = added;
      added = null;
      // With Alt, the double-click's first click has already toggled the point.
      if (!edit || event.alt || event.vertex?.part !== "anchor") return;
      const { ref } = event.vertex;
      // Its first click added this point on a segment: leave its curve as it is.
      if (fresh && fresh.presses <= 1 && sameRef(fresh.ref, ref)) return;
      ctx.apply((doc) => togglePointSmooth(doc, edit.id, ref, ctx.registry));
    },

    onKey(key, ctx) {
      const edit = ctx.pathEdit();
      if (!edit) return false;
      if (key === "Escape" || key === "Enter") {
        ctx.exitPathEdit();
        return true;
      }
      if (key === "Delete" || key === "Backspace") {
        // Always used here, so Delete never removes the whole shape while editing its points.
        const { vertex } = edit;
        if (vertex) {
          ctx.apply((doc) => removeVertex(doc, edit.id, vertex, ctx.registry));
          ctx.setPathVertex(null);
        }
        return true;
      }
      if (key === "x" || key === "X") {
        // Cut the outline at the selected point.
        const { vertex } = edit;
        if (!vertex) return false;
        ctx.apply((doc) => cutPath(doc, edit.id, vertex, ctx.registry));
        ctx.setPathVertex(null);
        return true;
      }
      return false;
    },

    cancel(ctx) {
      if (!drag && !bend) return;
      drag = null;
      bend = null;
      ctx.setPathJoin(null);
      if (ctx.inGesture()) ctx.cancelGesture();
    },
  };
}

/** True if a double-click on `hit` should start editing its points: it's the only selected node, and a path. */
export function entersPathEdit(
  doc: PrimoDocument,
  hit: NodeId | null,
  selection: readonly NodeId[],
  registry: ShapeRegistry = shapes,
): hit is NodeId {
  return (
    hit !== null &&
    selection.length === 1 &&
    selection[0] === hit &&
    editablePath(doc, hit, registry) !== null
  );
}
