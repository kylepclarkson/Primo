"use client";

import { useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useEditorStores, useUi } from "@/store/react";
import { PANEL_LIMITS, type PanelId, type UiStore } from "@/store/ui-store";

/** Keyboard step for resizing, in px (Shift for larger steps). */
const KEY_STEP = 16;
/** How far (px) a collapsed panel's edge must be dragged before it opens. */
const OPEN_SLOP = 4;

/** Which edge of its panel the resizer sits on: the one facing the canvas. */
export type ResizeEdge = "top" | "left" | "right";

/** Per edge: the pointer axis, which way grows the panel, the keys that move the edge, and the look. */
const EDGES: Record<
  ResizeEdge,
  { axis: "x" | "y"; grow: 1 | -1; bigger: string; smaller: string; className: string }
> = {
  top: {
    axis: "y",
    grow: -1,
    bigger: "ArrowUp",
    smaller: "ArrowDown",
    className: "inset-x-0 -top-1 h-2 cursor-row-resize",
  },
  right: {
    axis: "x",
    grow: 1,
    bigger: "ArrowRight",
    smaller: "ArrowLeft",
    className: "inset-y-0 -right-1 w-2 cursor-col-resize",
  },
  left: {
    axis: "x",
    grow: -1,
    bigger: "ArrowLeft",
    smaller: "ArrowRight",
    className: "inset-y-0 -left-1 w-2 cursor-col-resize",
  },
};

/**
 * Collapse or expand a panel. A field being edited inside it is blurred first,
 * so its edit ends (and its undo step closes) as it would on any blur: the
 * panel's content is hidden, not removed, and hiding doesn't fire blur.
 */
export function setPanelCollapsed(ui: UiStore, panel: PanelId, collapsed: boolean): void {
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (collapsed && active instanceof HTMLElement && active.closest(`[data-panel="${panel}"]`)) {
    active.blur();
  }
  ui.getState().setPanelCollapsed(panel, collapsed);
}

/**
 * The edge of a panel that faces the canvas. Drag it to resize; double-click
 * it to collapse or expand. With focus, the arrow keys move it (Shift for
 * larger steps), Home and End go to the smallest and largest size, and Enter
 * collapses or expands. `maxSize` is the most the window has room for now;
 * `onResizeStart` runs as a drag or key press starts.
 */
export function PanelResizer({
  panel,
  edge,
  label,
  maxSize,
  onResizeStart,
}: {
  panel: PanelId;
  edge: ResizeEdge;
  label: string;
  maxSize: () => number;
  onResizeStart?: () => void;
}) {
  const { ui } = useEditorStores();
  const { size, collapsed } = useUi((s) => s.panels[panel]);
  const { min, max } = PANEL_LIMITS[panel];
  const { axis, grow, bigger, smaller, className } = EDGES[edge];
  /** Pointer position and size when the drag started, or null when not dragging. */
  const drag = useRef<{ at: number; size: number } | null>(null);

  const setSize = (next: number) => ui.getState().setPanelSize(panel, Math.min(maxSize(), next));
  const toggle = () => setPanelCollapsed(ui, panel, !collapsed);
  /** The size a resize starts from, read after `onResizeStart` may have changed it. */
  const startSize = () => {
    onResizeStart?.();
    const current = ui.getState().panels[panel];
    // A collapsed panel opens from its smallest size.
    return current.collapsed ? min : current.size;
  };
  const pointerAt = (e: ReactPointerEvent) => (axis === "x" ? e.clientX : e.clientY);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { at: pointerAt(e), size: startSize() };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const moved = (pointerAt(e) - drag.current.at) * grow;
    if (collapsed && Math.abs(moved) < OPEN_SLOP) return;
    setSize(drag.current.size + moved);
  };
  const end = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    const keys: Record<string, () => void> = {
      [bigger]: () => setSize(startSize() + step),
      [smaller]: () => setSize(startSize() - step),
      Home: () => setSize(min),
      End: () => setSize(max),
      Enter: toggle,
    };
    if (!(e.key in keys)) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows mustn't also nudge the selection
    keys[e.key]();
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === "y" ? "horizontal" : "vertical"}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={collapsed ? 0 : Math.min(size, maxSize())}
      title={`Drag to resize; double-click to collapse or expand`}
      className={`absolute z-20 touch-none hover:bg-accent/30 focus:bg-accent/40 focus:outline-none ${className}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onDoubleClick={toggle}
    />
  );
}

/**
 * The button in a panel's header that collapses it, or on a collapsed strip
 * that expands it. `side` is where the panel is, which sets the arrow.
 */
export function PanelToggle({
  panel,
  name,
  side,
  small = false,
}: {
  panel: PanelId;
  /** The panel's name in the button's label, e.g. "layers". */
  name: string;
  side: "left" | "right" | "bottom";
  /** A smaller button, to match a header's other icon buttons. */
  small?: boolean;
}) {
  const { ui } = useEditorStores();
  const collapsed = useUi((s) => s.panels[panel].collapsed);
  const label = `${collapsed ? "Expand" : "Collapse"} ${name}`;
  // The arrow points the way the panel's edge will move.
  const towardEdge = { left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6", bottom: "M6 9l6 6 6-6" }[
    side
  ];
  const awayFromEdge = { left: "M9 6l6 6-6 6", right: "M15 6l-6 6 6 6", bottom: "M6 15l6-6 6 6" }[
    side
  ];
  return (
    <button
      type="button"
      className={`grid ${small ? "h-6 w-6" : "h-7 w-7"} shrink-0 place-items-center rounded text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-accent`}
      aria-label={label}
      aria-expanded={!collapsed}
      title={label}
      onClick={() => setPanelCollapsed(ui, panel, !collapsed)}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
        <path
          d={collapsed ? awayFromEdge : towardEdge}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
