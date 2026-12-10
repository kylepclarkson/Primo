import type { AnyShapeDefinition, ShapeTool } from "./types";

export interface RegisteredTool {
  /** The shape type this tool draws. */
  shape: string;
  tool: ShapeTool<unknown>;
}

export interface ShapeRegistry {
  /** Throws for an unknown type: callers should validate imported data first. */
  get(type: string): AnyShapeDefinition;
  has(type: string): boolean;
  /** Definitions in registration order. */
  all(): readonly AnyShapeDefinition[];
  /** Every toolbar entry across all shapes, in registration order. */
  tools(): readonly RegisteredTool[];
}

export function createShapeRegistry(definitions: readonly AnyShapeDefinition[]): ShapeRegistry {
  const byType = new Map<string, AnyShapeDefinition>();
  const toolIds = new Set<string>();
  const tools: RegisteredTool[] = [];

  for (const def of definitions) {
    if (byType.has(def.type)) throw new Error(`Duplicate shape type "${def.type}"`);
    byType.set(def.type, def);
    for (const tool of def.tools) {
      if (toolIds.has(tool.id)) throw new Error(`Duplicate tool id "${tool.id}"`);
      if (!def.fromDrag) throw new Error(`Shape "${def.type}" has tools but no fromDrag`);
      toolIds.add(tool.id);
      tools.push({ shape: def.type, tool });
    }
  }

  const all = Object.freeze([...definitions]);
  const frozenTools = Object.freeze(tools);

  return {
    get(type) {
      const def = byType.get(type);
      if (!def) throw new Error(`Unknown shape type "${type}"`);
      return def;
    },
    has: (type) => byType.has(type),
    all: () => all,
    tools: () => frozenTools,
  };
}
