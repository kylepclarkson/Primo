import { apply, invert, shiftOrigin } from "@/core/geometry/matrix";
import { add, distance, sub, type Vec2 } from "@/core/geometry/vec";
import { editablePath, worldMatrix } from "@/core/model/selectors";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument, ShapeNode } from "@/core/model/types";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import type { VertexEdit, VertexPart, VertexRef } from "@/core/shapes/types";
import { PATH_EDIT_TOOL } from "@/store/ui-store";
import { withinClickSlop } from "./draw";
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

/** Move a point or handle of path `id` to `point` (artboard space). */
export function moveVertex(
  doc: PrimoDocument,
  id: NodeId,
  ref: VertexRef,
  part: VertexPart,
  point: Vec2,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const path = editablePath(doc, id, registry);
  if (!path) return doc;
  const edit = path.vertices.move(path.node.geometry, ref, part, toLocal(doc, id, point));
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
}

/**
 * Path edit tool, for the path in `ui.pathEdit`: drag a point (snapped to the
 * grid) or a curve handle to move it; click a segment to add a point there
 * (and drag to move it on); Delete or Backspace removes the selected point.
 * Each drag, insert or removal is one undo step, and works whatever the
 * path's rotation, scale or groups. Esc or Enter goes back to the select
 * tool; a press away from the path does too, and the select tool takes over
 * that press (see Canvas), so it can select and drag what was pressed.
 */
export function createPathEditTool(): Tool {
  let drag: Drag | null = null;

  const startDrag = (
    ctx: ToolContext,
    id: NodeId,
    ref: VertexRef,
    part: VertexPart,
    pointer: Vec2,
  ) => {
    const doc = ctx.doc();
    const origin = vertexPosition(doc, id, ref, part, ctx.registry);
    if (!origin) return;
    drag = { startDoc: doc, ref, part, origin, pointerStart: pointer, moved: false };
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
      if (event.vertex) {
        ctx.setPathVertex(event.vertex.ref);
        ctx.beginGesture();
        startDrag(ctx, id, event.vertex.ref, event.vertex.part, event.point);
        return;
      }
      if (event.segment) {
        ctx.beginGesture();
        const split = splitSegment(doc, id, event.segment, event.point, ctx.registry);
        // At a segment's end there's already a point: take that one instead.
        const ref = split.ref ?? segmentEnd(doc, id, event.segment, event.point, ctx.registry);
        if (!ref) return;
        if (split.ref) ctx.apply(() => split.doc);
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
      if (!drag || !edit) return;
      if (!ctx.inGesture()) {
        drag = null;
        return;
      }
      if (!drag.moved && withinClickSlop(drag.pointerStart, event.point, ctx.zoom())) return;
      drag.moved = true;
      const { startDoc, ref, part, origin, pointerStart } = drag;
      const moved = add(origin, sub(event.point, pointerStart));
      // Points snap to the grid; curve handles move freely.
      const point = part === "anchor" ? ctx.snap(moved, event) : moved;
      ctx.apply(() => moveVertex(startDoc, edit.id, ref, part, point, ctx.registry));
    },

    onPointerUp(_event, ctx) {
      drag = null;
      if (ctx.inGesture()) ctx.endGesture();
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
      return false;
    },

    cancel(ctx) {
      if (!drag) return;
      drag = null;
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
