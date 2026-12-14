import { union, type Rect } from "@/core/geometry/bbox";
import type { Vec2 } from "@/core/geometry/vec";
import { boundsIn } from "@/core/model/selectors";
import type { PrimoDocument } from "@/core/model/types";

/**
 * The canvas view: the artboard sits in a scrolling viewport, with a
 * pasteboard of empty space around it so the view can move even when the
 * artboard fits the window. The scrolling area also stretches to take in
 * layers outside the artboard (its `Overflow`), so the view can reach them.
 * Everything here is in screen (CSS) pixels except the view center and the
 * overflow, which are in artboard units so they survive zooming. None of it
 * is document state.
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

/** How far layers reach past each edge of the artboard, in artboard units (0 where they don't). */
export interface Overflow {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const NO_OVERFLOW: Overflow = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 });

/** How far `rects` (in artboard units) reach past the artboard's edges. */
export function overflowOf(
  rects: readonly Rect[],
  artboard: { width: number; height: number },
): Overflow {
  const all = union(rects);
  if (!all) return NO_OVERFLOW;
  return {
    left: Math.max(0, -all.x),
    top: Math.max(0, -all.y),
    right: Math.max(0, all.x + all.width - artboard.width),
    bottom: Math.max(0, all.y + all.height - artboard.height),
  };
}

/** The bounds of every layer on the artboard (null with none), by document. */
const layerBoundsCache = new WeakMap<PrimoDocument, Rect | null>();
export function layerBounds(doc: PrimoDocument): Rect | null {
  if (!layerBoundsCache.has(doc)) {
    layerBoundsCache.set(doc, union(doc.root.flatMap((id) => boundsIn(doc, id) ?? [])));
  }
  return layerBoundsCache.get(doc)!;
}

/** The space around the artboard in the scrolling area, in CSS pixels: the pasteboard, plus room for overflow. */
export function contentPadding(
  size: ViewportSize,
  zoom: number,
  overflow: Overflow = NO_OVERFLOW,
): { top: number; right: number; bottom: number; left: number } {
  const pad = pasteboard(size);
  return {
    top: pad.y + overflow.top * zoom,
    right: pad.x + overflow.right * zoom,
    bottom: pad.y + overflow.bottom * zoom,
    left: pad.x + overflow.left * zoom,
  };
}

/** The furthest the viewport scrolls. */
export function maxScroll(
  size: ViewportSize,
  zoom: number,
  artboard: { width: number; height: number },
  overflow: Overflow = NO_OVERFLOW,
): Scroll {
  const p = contentPadding(size, zoom, overflow);
  return {
    left: Math.max(0, p.left + artboard.width * zoom + p.right - size.width),
    top: Math.max(0, p.top + artboard.height * zoom + p.bottom - size.height),
  };
}

/** A scroll position the browser can actually take: within 0 and `max`. */
export const clampScroll = (scroll: Scroll, max: Scroll): Scroll => ({
  left: Math.min(max.left, Math.max(0, scroll.left)),
  top: Math.min(max.top, Math.max(0, scroll.top)),
});

/** The artboard point at the middle of the view. */
export function viewCenter(
  scroll: Scroll,
  size: ViewportSize,
  zoom: number,
  overflow: Overflow = NO_OVERFLOW,
): Vec2 {
  const p = contentPadding(size, zoom, overflow);
  return {
    x: (scroll.left + size.width / 2 - p.left) / zoom,
    y: (scroll.top + size.height / 2 - p.top) / zoom,
  };
}

/** The scroll position that puts artboard point `center` in the middle of the view. */
export function scrollToCenter(
  center: Vec2,
  size: ViewportSize,
  zoom: number,
  overflow: Overflow = NO_OVERFLOW,
): Scroll {
  const p = contentPadding(size, zoom, overflow);
  return {
    left: center.x * zoom + p.left - size.width / 2,
    top: center.y * zoom + p.top - size.height / 2,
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

/**
 * The scroll position after zooming from `zoom` to `next` around `anchor` (a
 * point in the viewport's visible area, in CSS pixels from its top left), so
 * the artboard point under it stays under it.
 */
export function zoomAround(
  scroll: Scroll,
  size: ViewportSize,
  zoom: number,
  next: number,
  anchor: Vec2,
  overflow: Overflow = NO_OVERFLOW,
): Scroll {
  const from = contentPadding(size, zoom, overflow);
  const to = contentPadding(size, next, overflow);
  const x = (scroll.left + anchor.x - from.left) / zoom;
  const y = (scroll.top + anchor.y - from.top) / zoom;
  return { left: x * next + to.left - anchor.x, top: y * next + to.top - anchor.y };
}

/** CSS pixels per wheel line (Firefox reports some wheels in lines). */
const WHEEL_LINE = 16;
/** The most one wheel event zooms by, so a mouse wheel notch is one smooth step. */
const WHEEL_MAX = 25;
/** Zoom factor per pixel of wheel movement: e^0.01 is about 1% per pixel. */
const WHEEL_RATE = 0.01;

/**
 * The zoom after a Ctrl/⌘ + wheel event (a trackpad pinch arrives as one):
 * scrolling up (negative `deltaY`) zooms in. Not clamped.
 */
export function wheelZoom(
  zoom: number,
  wheel: { deltaY: number; deltaMode: number },
  pageHeight = 800,
): number {
  const px =
    wheel.deltaY * (wheel.deltaMode === 1 ? WHEEL_LINE : wheel.deltaMode === 2 ? pageHeight : 1);
  const delta = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, px));
  return zoom * Math.exp(-delta * WHEEL_RATE);
}

/**
 * The zoom and view center that fit `rect` (in artboard units) in the
 * viewport, leaving `margin` CSS pixels in all (per axis). The zoom isn't
 * clamped (it may be 0 in a viewport smaller than the margin); a rect with no
 * width and height gets an infinite one.
 */
export function frameView(
  rect: { x: number; y: number; width: number; height: number },
  size: ViewportSize,
  margin: number,
): { zoom: number; center: Vec2 } {
  const fit = (room: number, length: number) =>
    length > 0 ? Math.max(0, room - margin) / length : Infinity;
  const zoom = Math.min(fit(size.width, rect.width), fit(size.height, rect.height));
  return { zoom, center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } };
}
