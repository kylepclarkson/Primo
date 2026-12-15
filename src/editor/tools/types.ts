import type { Rect } from "@/core/geometry/bbox";
import type { HandleId } from "@/core/geometry/handles";
import type { Vec2 } from "@/core/geometry/vec";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import type { ShapeRegistry } from "@/core/shapes";
import type { VertexPart, VertexRef } from "@/core/shapes/types";
import type { Draft, PathEdit, PenDraft } from "@/store/ui-store";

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
  /** The path point or curve handle under the pointer (path editing), if any. */
  vertex?: { ref: VertexRef; part: VertexPart } | null;
  /** The path segment under the pointer (path editing), named by the point it starts from. */
  segment?: VertexRef | null;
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
  setPen(pen: PenDraft | null): void;
  pathEdit(): PathEdit | null;
  enterPathEdit(id: NodeId): void;
  exitPathEdit(): void;
  setPathVertex(vertex: VertexRef | null): void;
  /** Show (or clear) the end a drag would join onto. */
  setPathJoin(join: VertexRef | null): void;
  setMarquee(marquee: Rect | null): void;
  /** Edit a shape's text on the canvas (see `ShapeDefinition.textParam`). */
  enterTextEdit(id: NodeId): void;
  /** The active tool's id. */
  tool(): string;
  setTool(tool: string): void;
  /**
   * The playhead time while auto-key is on: the select tool then keys the
   * pose there instead of moving the resting pose. Null when it's off.
   */
  autoKeyTime(): number | null;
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
  /**
   * Return "pass" after switching tools to give this press to the new tool
   * (see `pointerDown`), which then gets its moves and up.
   */
  onPointerDown(event: ToolPointerEvent, ctx: ToolContext): void | "pass";
  onPointerMove(event: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp(event: ToolPointerEvent, ctx: ToolContext): void;
  /** A double-click. `hit` is the node under the first click's pointer down. */
  onDoubleClick?(event: ToolPointerEvent, ctx: ToolContext): void;
  /** The pointer moving with no button down (e.g. the pen's next segment following it). */
  onHover?(event: ToolPointerEvent, ctx: ToolContext): void;
  /**
   * A key press (no Ctrl or Cmd) while this tool is active and no field has
   * focus. Return true if the tool used it; the editor's shortcuts then skip it.
   */
  onKey?(key: string, ctx: ToolContext): boolean;
  /** Abandon the current interaction (Esc, lost pointer capture, tool change). */
  cancel(ctx: ToolContext): void;
}
