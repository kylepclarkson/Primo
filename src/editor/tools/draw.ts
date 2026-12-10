import { add, sub, type Vec2 } from "@/core/geometry/vec";
import { createShapeNode } from "@/core/model/defaults";
import { addNode } from "@/core/model/tree";
import type { RegisteredTool } from "@/core/shapes/registry";
import { SELECT_TOOL, type Draft } from "@/store/ui-store";
import type { Tool, ToolContext } from "./types";

/** A drag shorter than this (artboard units, on both axes) counts as a click. */
export const CLICK_SLOP = 2;

/**
 * The shape for a drag from `start` to `end`: geometry from the shape's
 * `fromDrag`, centered on the dragged box. With Shift the shape may be smaller
 * than the box (square, circle, 45° line), so it grows from `start` toward
 * the pointer.
 */
export function draftFromDrag(
  registered: RegisteredTool,
  ctx: Pick<ToolContext, "registry">,
  start: Vec2,
  end: Vec2,
  shift: boolean,
): Draft {
  const def = ctx.registry.get(registered.shape);
  const drag = sub(end, start);
  const geometry = { ...def.fromDrag!(drag.x, drag.y, { shift }), ...registered.tool.defaults };
  const box = def.bounds(geometry);
  // Grow toward the pointer. On an axis with no movement (Shift-dragging straight
  // down still makes a square), grow right or down.
  const dir = (n: number) => Math.sign(n) || 1;
  const half = { x: (dir(drag.x) * box.width) / 2, y: (dir(drag.y) * box.height) / 2 };
  return { shape: registered.shape, geometry, center: add(start, half) };
}

/** A click without a drag makes a shape of the default size, centered on the click. */
function draftFromClick(registered: RegisteredTool, ctx: ToolContext, at: Vec2): Draft {
  const def = ctx.registry.get(registered.shape);
  return {
    shape: registered.shape,
    geometry: { ...def.example(), ...registered.tool.defaults },
    center: at,
  };
}

/**
 * Draw tool for one registry entry: drag out a box, release to add the shape,
 * then switch back to the select tool with the new shape selected. Points
 * snap to the grid; Shift constrains the shape (square, circle, 45° line).
 */
export function createDrawTool(registered: RegisteredTool): Tool {
  let start: Vec2 | null = null;

  const isClick = (end: Vec2) =>
    start !== null &&
    Math.abs(end.x - start.x) < CLICK_SLOP &&
    Math.abs(end.y - start.y) < CLICK_SLOP;

  return {
    id: registered.tool.id,

    onPointerDown(event, ctx) {
      start = ctx.snap(event.point, event);
    },

    onPointerMove(event, ctx) {
      if (!start) return;
      const end = ctx.snap(event.point, event);
      ctx.setDraft(isClick(end) ? null : draftFromDrag(registered, ctx, start, end, event.shift));
    },

    onPointerUp(event, ctx) {
      if (!start) return;
      const end = ctx.snap(event.point, event);
      const draft = isClick(end)
        ? draftFromClick(registered, ctx, start)
        : draftFromDrag(registered, ctx, start, end, event.shift);
      start = null;
      ctx.setDraft(null);

      const def = ctx.registry.get(draft.shape);
      if (!def.schema.safeParse(draft.geometry).success) return; // e.g. a zero-height ellipse
      const node = createShapeNode(draft.shape, draft.geometry, {
        id: ctx.newId(),
        name: registered.tool.label,
        transform: { x: draft.center.x, y: draft.center.y },
        registry: ctx.registry,
      });
      ctx.apply((doc) => addNode(doc, node));
      ctx.select([node.id]);
      ctx.setTool(SELECT_TOOL);
    },

    cancel(ctx) {
      start = null;
      ctx.setDraft(null);
    },
  };
}
