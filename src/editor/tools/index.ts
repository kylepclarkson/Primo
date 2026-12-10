import { shapes, type ShapeRegistry } from "@/core/shapes";
import { SELECT_TOOL } from "@/store/ui-store";
import { createDrawTool } from "./draw";
import { createSelectTool } from "./select";
import type { Tool } from "./types";

/** Toolbar entry: the select tool, then one per registry tool. */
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
    ...registry.tools().map(({ shape, tool }) => ({
      id: tool.id,
      label: tool.label,
      shortcut: tool.shortcut,
      icon: tool.icon ?? registry.get(shape).icon,
    })),
  ];
}

/** One instance of every tool, keyed by id. */
export function createTools(registry: ShapeRegistry = shapes): Map<string, Tool> {
  const tools: Tool[] = [createSelectTool(), ...registry.tools().map(createDrawTool)];
  return new Map(tools.map((t) => [t.id, t]));
}

export type { HandleTarget, Tool, ToolContext, ToolPointerEvent } from "./types";
export { createToolContext } from "./context";
