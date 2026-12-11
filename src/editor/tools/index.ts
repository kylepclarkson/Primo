import { shapes, type ShapeRegistry } from "@/core/shapes";
import { HAND_TOOL, PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
import { createDrawTool } from "./draw";
import { createHandTool, HAND_ICON } from "./hand";
import { createPathEditTool } from "./path-edit";
import { createPenTool, PEN_ICON } from "./pen";
import { createSelectTool } from "./select";
import type { Tool, ToolContext, ToolPointerEvent } from "./types";

/** Toolbar entry: select, the hand, one per registry tool, then the pen. */
export interface ToolInfo {
  id: string;
  label: string;
  shortcut?: string;
  /** SVG path data in a 24×24 box. */
  icon: string;
}

const SELECT_ICON = "M5 3l14 9-6 1.5L16 20l-2.5 1-3-6.5L6 18z";

export function toolList(registry: ShapeRegistry = shapes): ToolInfo[] {
  return [
    { id: SELECT_TOOL, label: "Select", shortcut: "v", icon: SELECT_ICON },
    { id: HAND_TOOL, label: "Hand", shortcut: "h", icon: HAND_ICON },
    ...registry.tools().map(({ shape, tool }) => ({
      id: tool.id,
      label: tool.label,
      shortcut: tool.shortcut,
      icon: tool.icon ?? registry.get(shape).icon,
    })),
    { id: PEN_TOOL, label: "Pen", shortcut: "p", icon: PEN_ICON },
  ];
}

/** One instance of every tool, keyed by id. */
export function createTools(registry: ShapeRegistry = shapes): Map<string, Tool> {
  const tools: Tool[] = [
    createSelectTool(),
    createHandTool(),
    ...registry.tools().map(createDrawTool),
    createPenTool(),
    createPathEditTool(),
  ];
  return new Map(tools.map((t) => [t.id, t]));
}

/**
 * Send a pointer down to the active tool (`ctx.tool()`), or on to the tool it
 * switched to if it passes the press on. Returns the tool that owns the
 * rest of the gesture: its moves, up or cancel.
 */
export function pointerDown(
  tools: Map<string, Tool>,
  event: ToolPointerEvent,
  ctx: ToolContext,
): Tool {
  const active = () => tools.get(ctx.tool()) ?? tools.get(SELECT_TOOL)!;
  const first = active();
  if (first.onPointerDown(event, ctx) !== "pass") return first;
  const next = active();
  if (next !== first) next.onPointerDown(event, ctx);
  return next;
}

export type { HandleTarget, Tool, ToolContext, ToolPointerEvent } from "./types";
export { createToolContext } from "./context";
