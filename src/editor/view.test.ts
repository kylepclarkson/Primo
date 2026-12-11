import { describe, expect, it } from "vitest";
import { panScroll, pasteboard, scrollToCenter, viewCenter } from "./view";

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
});
