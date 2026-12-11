import type { Vec2 } from "@/core/geometry/vec";

/**
 * The canvas view: the artboard sits in a scrolling viewport, with a
 * pasteboard of empty space around it so the view can move even when the
 * artboard fits the window. Everything here is in screen (CSS) pixels except
 * the view center, which is in artboard units so it survives zooming. None of
 * it is document state.
 */

/** The size of the viewport's visible area, in CSS pixels. */
export interface ViewportSize {
  width: number;
  height: number;
}

/** A scroll position, in CSS pixels. */
export interface Scroll {
  left: number;
  top: number;
}

/** Empty space on each side of the artboard: half the viewport, so an edge can reach the middle. */
export function pasteboard(size: ViewportSize): Vec2 {
  return { x: Math.round(size.width / 2), y: Math.round(size.height / 2) };
}

/** The artboard point at the middle of the view. */
export function viewCenter(scroll: Scroll, size: ViewportSize, zoom: number): Vec2 {
  const pad = pasteboard(size);
  return {
    x: (scroll.left + size.width / 2 - pad.x) / zoom,
    y: (scroll.top + size.height / 2 - pad.y) / zoom,
  };
}

/** The scroll position that puts artboard point `center` in the middle of the view. */
export function scrollToCenter(center: Vec2, size: ViewportSize, zoom: number): Scroll {
  const pad = pasteboard(size);
  return {
    left: center.x * zoom + pad.x - size.width / 2,
    top: center.y * zoom + pad.y - size.height / 2,
  };
}

/** Where a pan drag started: the pointer (client pixels) and the scroll position. */
export interface PanStart {
  x: number;
  y: number;
  scroll: Scroll;
}

/**
 * The scroll position for a pan drag now at client point (`x`, `y`): the view
 * follows the pointer one screen pixel per pixel, at any zoom.
 */
export function panScroll(start: PanStart, x: number, y: number): Scroll {
  return { left: start.scroll.left - (x - start.x), top: start.scroll.top - (y - start.y) };
}
