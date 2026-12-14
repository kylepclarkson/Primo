import type { PathNode } from "@/core/geometry/path-data";
import { add, distance, sub, type Vec2 } from "@/core/geometry/vec";
import { createShapeNode } from "@/core/model/defaults";
import { addNode } from "@/core/model/tree";
import { pathFromPoints } from "@/core/shapes/path";
import { PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
import { withinClickSlop } from "./draw";
import type { Tool, ToolContext, ToolPointerEvent } from "./types";

/** How close (screen pixels) a click must be to the first point to close the path. */
export const CLOSE_RADIUS = 8;

/** How far apart (screen pixels) a double-click's two presses can be. */
export const DOUBLE_CLICK_RADIUS = 6;

/** Toolbar icon: a pen nib. */
export const PEN_ICON = "M12 3l6 9-6 9-6-9zM12 12v4M12 3v6";

/** `p` moved onto the nearest 45° direction from `from`, keeping its distance along it. */
export function constrain45(from: Vec2, p: Vec2): Vec2 {
  const dx = p.x - from.x;
  const dy = p.y - from.y;
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = dx * Math.cos(angle) + dy * Math.sin(angle);
  return { x: from.x + len * Math.cos(angle), y: from.y + len * Math.sin(angle) };
}

/**
 * Anchor `n` with its outgoing handle at `handle` (pulled out by a drag). The
 * incoming handle mirrors it, unless `alone` (Alt), which leaves it where it
 * was, for a cusp. A handle dragged back onto its anchor is dropped.
 */
export function pullHandles(n: PathNode, handle: Vec2, alone: boolean, zoom: number): PathNode {
  const out: PathNode = { x: n.x, y: n.y };
  const onAnchor = withinClickSlop(n, handle, zoom);
  if (!onAnchor) out.out = { x: handle.x, y: handle.y };
  if (alone) {
    if (n.in) out.in = n.in;
  } else if (!onAnchor) {
    const back = sub(n, sub(handle, n));
    out.in = { x: back.x, y: back.y };
  }
  return out;
}

/**
 * Pen tool: each click adds a point (snapped to the grid; Shift keeps the
 * new segment at a multiple of 45°). Pressing and dragging pulls out curve
 * handles from the new point: the outgoing one follows the pointer (Shift
 * keeps it at a multiple of 45°, and it doesn't snap) and the incoming one
 * mirrors it, so the curve runs smoothly through the point; holding Alt
 * moves the outgoing one alone, for a sharp turn. Clicking the first point again, or
 * pressing Enter, closes the shape; double-clicking finishes an open line.
 * Backspace removes the last point (and never deletes shapes while the pen
 * is active); Esc discards the path. Nothing is
 * added to the document until the path is finished, so an abandoned path
 * leaves no undo step. The finished path is selected and the select tool
 * comes back, as after drawing any shape.
 */
export function createPenTool(): Tool {
  let points: PathNode[] = [];
  let cursor: Vec2 | null = null;
  /** The point whose handles the pointer is pulling out, and where the press was. */
  let pull: { index: number; start: Vec2; moved: boolean } | null = null;
  /** True if the last pointer down added a point. */
  let lastDownAdded = false;
  /** Where the last two pointer downs were, before snapping (most recent last). */
  let downs: Vec2[] = [];

  const target = (event: ToolPointerEvent, ctx: ToolContext): Vec2 => {
    const p = ctx.snap(event.point, event);
    const last = points[points.length - 1];
    return event.shift && last ? constrain45(last, p) : p;
  };

  /** True if `p` (artboard) is on the first point. */
  const onFirst = (p: Vec2, ctx: ToolContext): boolean =>
    points.length > 0 && distance(p, points[0]) * ctx.zoom() <= CLOSE_RADIUS;

  /** True if a click at `p` would close the path. */
  const closes = (p: Vec2, ctx: ToolContext): boolean => points.length >= 3 && onFirst(p, ctx);

  const show = (ctx: ToolContext) =>
    ctx.setPen(
      points.length === 0 && cursor === null
        ? null
        : { points: [...points], cursor, closing: cursor !== null && closes(cursor, ctx) },
    );

  const reset = (ctx: ToolContext) => {
    points = [];
    cursor = null;
    pull = null;
    lastDownAdded = false;
    downs = [];
    ctx.setPen(null);
  };

  const finish = (ctx: ToolContext, closed: boolean): boolean => {
    if (points.length < (closed ? 3 : 2)) return false;
    const { geometry, center } = pathFromPoints(points, closed);
    const def = ctx.registry.get("path");
    reset(ctx);
    if (!def.schema.safeParse(geometry).success) return true;
    const node = createShapeNode("path", geometry, {
      id: ctx.newId(),
      name: def.label,
      transform: { x: center.x, y: center.y },
      registry: ctx.registry,
    });
    ctx.apply((doc) => addNode(doc, node));
    ctx.select([node.id]);
    ctx.setTool(SELECT_TOOL);
    return true;
  };

  const follow = (event: ToolPointerEvent, ctx: ToolContext) => {
    cursor = target(event, ctx);
    // The first point attracts the pointer, so it shows where a click closes.
    if (closes(event.point, ctx)) cursor = points[0];
    show(ctx);
  };

  return {
    id: PEN_TOOL,

    onPointerDown(event, ctx) {
      lastDownAdded = false;
      downs = [...downs.slice(-1), event.point];
      if (onFirst(event.point, ctx)) {
        // Too few points to close: a click on the first point adds nothing.
        if (points.length >= 3) finish(ctx, true);
        return;
      }
      const p = target(event, ctx);
      const last = points[points.length - 1];
      // The second click of a double-click usually lands on the point just
      // added (if not, the double-click takes its point back).
      if (last && withinClickSlop(last, p, ctx.zoom())) return;
      points.push({ x: p.x, y: p.y });
      lastDownAdded = true;
      cursor = p;
      pull = { index: points.length - 1, start: event.point, moved: false };
      show(ctx);
    },

    onPointerMove(event, ctx) {
      if (!pull) return follow(event, ctx);
      if (!pull.moved && withinClickSlop(pull.start, event.point, ctx.zoom())) return;
      pull.moved = true;
      const anchor = points[pull.index];
      // Measured from the press, not the pointer: the anchor may have snapped
      // away from where it was pressed, and the handle goes the way of the drag.
      const pulled = add(anchor, sub(event.point, pull.start));
      const handle = event.shift ? constrain45(anchor, pulled) : pulled;
      points[pull.index] = pullHandles(anchor, handle, event.alt, ctx.zoom());
      // No segment follows the pointer while it is shaping this point's curve.
      cursor = null;
      show(ctx);
    },

    onPointerUp(event, ctx) {
      const pulled = pull?.moved;
      pull = null;
      if (pulled) follow(event, ctx);
    },
    onHover: follow,

    onDoubleClick(_event, ctx) {
      // Its second click added a point a little off the first one (a shaky
      // hand, or the two clicks snapping to different grid points): drop it.
      // Two quick clicks far apart are two points.
      const [a, b] = downs;
      const near = a && b && distance(a, b) * ctx.zoom() <= DOUBLE_CLICK_RADIUS;
      if (lastDownAdded && near && points.length > 1) points.pop();
      lastDownAdded = false;
      finish(ctx, false);
    },

    onKey(key, ctx) {
      // Backspace and Delete always belong to the pen, so pressing them once
      // too often never deletes the selected shapes.
      if (key === "Backspace" || key === "Delete") {
        points.pop();
        pull = null;
        lastDownAdded = false;
        show(ctx);
        return true;
      }
      if (points.length === 0) return false;
      switch (key) {
        case "Enter":
          return finish(ctx, points.length >= 3) || true;
        case "Escape":
          reset(ctx);
          return true;
        default:
          return false;
      }
    },

    cancel: reset,
  };
}
