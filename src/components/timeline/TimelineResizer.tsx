"use client";

import { useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useEditorStores, useUi } from "@/store/react";
import { TIMELINE_MAX_HEIGHT, TIMELINE_MIN_HEIGHT } from "@/store/ui-store";

/** Keyboard step for resizing, in px (Shift for larger steps). */
const KEY_STEP = 16;
/** The canvas keeps at least this much height (px) when the timeline grows. */
export const CANVAS_MIN_HEIGHT = 160;

/** The tallest the timeline may be in this window, leaving room for the canvas and toolbar. */
export const maxTimelineHeight = (windowHeight: number): number =>
  Math.max(
    TIMELINE_MIN_HEIGHT,
    Math.min(TIMELINE_MAX_HEIGHT, windowHeight - CANVAS_MIN_HEIGHT - 48),
  );

/**
 * The timeline's top edge. Drag it to resize; double-click it to collapse or
 * expand. With focus, ↑ and ↓ resize, Home and End go to the smallest and
 * largest size, and Enter collapses or expands.
 */
export function TimelineResizer() {
  const { ui } = useEditorStores();
  const height = useUi((s) => s.timelineHeight);
  const collapsed = useUi((s) => s.timelineCollapsed);
  /** Pointer y and height when the drag started, or null when not dragging. */
  const drag = useRef<{ y: number; height: number } | null>(null);

  const setHeight = (h: number) =>
    ui.getState().setTimelineHeight(Math.min(maxTimelineHeight(window.innerHeight), h));

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    // Dragging a collapsed timeline opens it from its header height.
    drag.current = { y: e.clientY, height: collapsed ? TIMELINE_MIN_HEIGHT : height };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // Dragging up (smaller y) makes the timeline taller.
    const next = drag.current.height + (drag.current.y - e.clientY);
    if (collapsed && Math.abs(drag.current.y - e.clientY) < 4) return;
    setHeight(next);
  };
  const end = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    const base = collapsed ? TIMELINE_MIN_HEIGHT : height;
    const next: Record<string, () => void> = {
      ArrowUp: () => setHeight(base + step),
      ArrowDown: () => setHeight(base - step),
      Home: () => setHeight(TIMELINE_MIN_HEIGHT),
      End: () => setHeight(TIMELINE_MAX_HEIGHT),
      Enter: () => ui.getState().setTimelineCollapsed(!collapsed),
    };
    if (!(e.key in next)) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows mustn't also nudge the selection
    next[e.key]();
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="Resize timeline"
      aria-orientation="horizontal"
      aria-valuemin={TIMELINE_MIN_HEIGHT}
      aria-valuemax={TIMELINE_MAX_HEIGHT}
      aria-valuenow={collapsed ? 0 : height}
      title="Drag to resize the timeline; double-click to collapse or expand"
      className="absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize touch-none hover:bg-accent/30 focus:bg-accent/40 focus:outline-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => ui.getState().setTimelineCollapsed(!collapsed)}
    />
  );
}
