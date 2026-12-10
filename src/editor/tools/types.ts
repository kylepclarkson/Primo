import type { Vec2 } from "@/core/geometry/vec";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import type { ShapeRegistry } from "@/core/shapes";
import type { Draft } from "@/store/ui-store";

/** A pointer event, already converted to artboard coordinates (not snapped). */
export interface ToolPointerEvent {
  point: Vec2;
  shift: boolean;
  /** Alt (Option) turns snapping off while held. */
  alt: boolean;
  /** The node under the pointer (the innermost one), if any. */
  hit: NodeId | null;
}

/**
 * Everything a tool may read or change. Tools never touch the DOM or the
 * stores directly, so they can be tested with plain objects.
 */
export interface ToolContext {
  doc(): PrimoDocument;
  /** Apply a pure document operation (see `core/model/tree.ts`). */
  apply(recipe: (doc: PrimoDocument) => PrimoDocument): void;
  beginGesture(): void;
  endGesture(): void;
  cancelGesture(): void;
  /** Whether a gesture is open (something else may have closed the tool's). */
  inGesture(): boolean;
  selection(): readonly NodeId[];
  select(ids: readonly NodeId[]): void;
  setDraft(draft: Draft | null): void;
  setTool(tool: string): void;
  /** Snap an artboard point to the grid, unless snapping is off or Alt is held. */
  snap(point: Vec2, event: Pick<ToolPointerEvent, "alt">): Vec2;
  newId(): NodeId;
  registry: ShapeRegistry;
}

/**
 * A canvas tool. The canvas captures the pointer on pointerdown, so every
 * down is followed by moves and exactly one up or cancel.
 */
export interface Tool {
  id: string;
  onPointerDown(event: ToolPointerEvent, ctx: ToolContext): void;
  onPointerMove(event: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp(event: ToolPointerEvent, ctx: ToolContext): void;
  /** Abandon the current interaction (Esc, lost pointer capture, tool change). */
  cancel(ctx: ToolContext): void;
}
