import { describe, expect, it } from "vitest";
import {
  clampScroll,
  contentPadding,
  frameView,
  maxScroll,
  overflowOf,
  panScroll,
  pasteboard,
  scrollToCenter,
  viewCenter,
  wheelZoom,
  zoomAround,
} from "./view";

const size = { width: 800, height: 600 };

describe("canvas view", () => {
  it("pads the artboard with half a viewport on each side", () => {
    expect(pasteboard(size)).toEqual({ x: 400, y: 300 });
    expect(pasteboard({ width: 801, height: 0 })).toEqual({ x: 401, y: 0 });
  });

  it("finds the scroll that centers an artboard point, and back, at any zoom", () => {
    for (const zoom of [0.25, 1, 3]) {
      const center = { x: 120, y: 45 };
      const scroll = scrollToCenter(center, size, zoom);
      expect(viewCenter(scroll, size, zoom)).toEqual(center);
    }
    // The artboard's top-left corner in the middle: the scroll is right at the pasteboard's edge.
    expect(scrollToCenter({ x: 0, y: 0 }, size, 2)).toEqual({ left: 0, top: 0 });
    expect(scrollToCenter({ x: 200, y: 150 }, size, 2)).toEqual({ left: 400, top: 300 });
  });

  it("keeps the view's center when the zoom changes", () => {
    const before = { left: 250, top: 90 };
    const center = viewCenter(before, size, 1);
    const after = scrollToCenter(center, size, 2);
    expect(viewCenter(after, size, 2)).toEqual(center);
  });

  it("pans one screen pixel per pointer pixel, against the drag", () => {
    const start = { x: 500, y: 400, scroll: { left: 100, top: 80 } };
    expect(panScroll(start, 500, 400)).toEqual({ left: 100, top: 80 });
    // Dragging right and down shows what was to the left and above.
    expect(panScroll(start, 530, 410)).toEqual({ left: 70, top: 70 });
    expect(panScroll(start, 450, 460)).toEqual({ left: 150, top: 20 });
  });

  it("zooms around a point, keeping the artboard point under it in place", () => {
    const scroll = { left: 250, top: 90 };
    const anchor = { x: 130, y: 470 };
    /** The artboard point under the anchor. */
    const under = (s: typeof scroll, zoom: number) => ({
      x: (s.left + anchor.x - pasteboard(size).x) / zoom,
      y: (s.top + anchor.y - pasteboard(size).y) / zoom,
    });
    for (const next of [0.1, 0.8, 2.5, 8]) {
      const after = zoomAround(scroll, size, 1.25, next, anchor);
      const [a, b] = [under(scroll, 1.25), under(after, next)];
      expect(b.x).toBeCloseTo(a.x);
      expect(b.y).toBeCloseTo(a.y);
    }
    // Around the middle of the view, it keeps the view center.
    const middle = { x: size.width / 2, y: size.height / 2 };
    const after = zoomAround(scroll, size, 1, 2, middle);
    const [c1, c2] = [viewCenter(scroll, size, 1), viewCenter(after, size, 2)];
    expect(c2.x).toBeCloseTo(c1.x);
    expect(c2.y).toBeCloseTo(c1.y);
  });

  it("zooms smoothly with the wheel: up zooms in, down out, a step at most per event", () => {
    const px = (deltaY: number) => wheelZoom(2, { deltaY, deltaMode: 0 });
    expect(px(0)).toBe(2);
    expect(px(-10)).toBeGreaterThan(2);
    expect(px(10)).toBeLessThan(2);
    // Opposite moves cancel out.
    expect(wheelZoom(px(-10), { deltaY: 10, deltaMode: 0 })).toBeCloseTo(2);
    // A mouse wheel notch (100 px) is capped, the same as a 3-line Firefox notch.
    expect(px(100)).toBeCloseTo(px(25));
    expect(px(100)).toBeGreaterThan(1.5);
    expect(wheelZoom(2, { deltaY: 3, deltaMode: 1 })).toBeCloseTo(px(25));
    expect(wheelZoom(2, { deltaY: 1, deltaMode: 2 })).toBeCloseTo(px(25));
  });

  it("frames a rect: the zoom that fits it with a margin, centered on it", () => {
    expect(frameView({ x: 10, y: 20, width: 100, height: 50 }, size, 40)).toEqual({
      zoom: 7.6,
      center: { x: 60, y: 45 },
    });
    expect(frameView({ x: 0, y: 0, width: 100, height: 200 }, size, 0).zoom).toBe(3);
    expect(frameView({ x: 5, y: 5, width: 0, height: 10 }, size, 0).zoom).toBe(60);
    expect(frameView({ x: 5, y: 5, width: 0, height: 0 }, size, 0).zoom).toBe(Infinity);
  });

  it("stretches the scrolling area to take in layers outside the artboard", () => {
    const artboard = { width: 400, height: 300 };
    expect(overflowOf([], artboard)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
    expect(overflowOf([{ x: 10, y: 10, width: 50, height: 50 }], artboard)).toEqual({
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
    });
    const overflow = overflowOf(
      [
        { x: -3000, y: 20, width: 100, height: 10 },
        { x: 350, y: 280, width: 100, height: 70 },
      ],
      artboard,
    );
    expect(overflow).toEqual({ left: 3000, top: 0, right: 50, bottom: 50 });
    // Each side: half the viewport, plus the overflow at this zoom.
    expect(contentPadding(size, 2, overflow)).toEqual({
      top: 300,
      right: 500,
      bottom: 400,
      left: 6400,
    });
    // Content 6400 + 800 + 500 wide, 300 + 600 + 400 high, less the viewport.
    expect(maxScroll(size, 2, artboard, overflow)).toEqual({ left: 6900, top: 700 });
    expect(clampScroll({ left: -5, top: 900 }, { left: 6900, top: 700 })).toEqual({
      left: 0,
      top: 700,
    });

    // Any point within the layers can come to the middle of the view.
    for (const zoom of [0.5, 2]) {
      const far = { x: -2950, y: 25 };
      const scroll = scrollToCenter(far, size, zoom, overflow);
      expect(scroll.left).toBeGreaterThanOrEqual(0);
      expect(scroll.left).toBeLessThanOrEqual(maxScroll(size, zoom, artboard, overflow).left);
      expect(viewCenter(scroll, size, zoom, overflow)).toEqual(far);
    }

    // Zooming around a point still keeps it in place.
    const scroll = { left: 6000, top: 200 };
    const anchor = { x: 100, y: 100 };
    const under = (s: typeof scroll, zoom: number) => {
      const p = contentPadding(size, zoom, overflow);
      return { x: (s.left + anchor.x - p.left) / zoom, y: (s.top + anchor.y - p.top) / zoom };
    };
    const after = zoomAround(scroll, size, 2, 3, anchor, overflow);
    expect(under(after, 3).x).toBeCloseTo(under(scroll, 2).x);
    expect(under(after, 3).y).toBeCloseTo(under(scroll, 2).y);
  });

  it("frames even in a viewport smaller than the margin, without NaN", () => {
    const tiny = { width: 40, height: 40 };
    expect(frameView({ x: 0, y: 0, width: 0, height: 0 }, tiny, 64).zoom).toBe(Infinity);
    expect(frameView({ x: 0, y: 0, width: 10, height: 0 }, tiny, 64).zoom).toBe(0);
  });
});
