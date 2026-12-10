import type { Rect } from "@/core/geometry/bbox";
import type { HandleId } from "@/core/geometry/handles";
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
  /** The selection handle under the pointer, if any. */
  handle?: HandleTarget | null;
}

/** A resize handle, or the rotate knob. */
export type HandleTarget = HandleId | "rotate";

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
  setMarquee(marquee: Rect | null): void;
  setTool(tool: string): void;
  /** Current zoom (CSS pixels per artboard unit), for distances measured on screen. */
  zoom(): number;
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
  /** A double-click. `hit` is the node under the first click's pointer down. */
  onDoubleClick?(event: ToolPointerEvent, ctx: ToolContext): void;
  /** Abandon the current interaction (Esc, lost pointer capture, tool change). */
  cancel(ctx: ToolContext): void;
}
