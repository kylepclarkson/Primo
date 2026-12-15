// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { estimateText, type TextFont } from "@/core/shapes/text";
import { browserTextMeasurer } from "./text-measure";

const font: TextFont = {
  content: "Hello",
  fontFamily: "serif",
  fontWeight: "bold",
  fontSize: 20,
};

/** jsdom has no layout: give SVG elements a `getBBox` that returns `box`. */
function stubBBox(box: (el: SVGElement) => Partial<DOMRect>) {
  const getBBox = vi.fn(function (this: SVGElement) {
    return { x: 0, y: 0, width: 0, height: 0, ...box(this) } as DOMRect;
  });
  Object.defineProperty(SVGElement.prototype, "getBBox", { value: getBBox, configurable: true });
  return getBBox;
}

afterEach(() => {
  Reflect.deleteProperty(SVGElement.prototype, "getBBox");
  document.body.innerHTML = "";
});

describe("browserTextMeasurer", () => {
  it("measures a hidden <text> with the font, at its size, and caches the result", () => {
    const getBBox = stubBBox((el) => ({
      x: 0,
      y: -18,
      width: 10 * (el.textContent?.length ?? 0),
      height: 24,
    }));
    const measure = browserTextMeasurer();
    expect(measure(font)).toEqual({ width: 50, ascent: 18, descent: 6 });
    const text = document.querySelector("svg text")!;
    expect(text.getAttribute("font-family")).toBe("serif");
    expect(text.getAttribute("font-weight")).toBe("bold");
    expect(text.getAttribute("font-size")).toBe("20");
    expect(document.querySelector("svg")!.style.visibility).toBe("hidden");

    measure(font);
    expect(getBBox).toHaveBeenCalledTimes(1);
    measure({ ...font, fontSize: 21 });
    measure({ ...font, content: "Hi" });
    expect(getBBox).toHaveBeenCalledTimes(3);
  });

  it("forgets what it measured when web fonts finish loading", () => {
    const getBBox = stubBBox(() => ({ y: -18, width: 50, height: 24 }));
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
    const measure = browserTextMeasurer();
    measure(font);
    fonts.dispatchEvent(new Event("loadingdone"));
    measure(font);
    expect(getBBox).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(document, "fonts");
  });

  it("puts its element back if something removed it", () => {
    stubBBox(() => ({ y: -18, width: 50, height: 24 }));
    const measure = browserTextMeasurer();
    measure(font);
    document.body.innerHTML = "";
    measure({ ...font, content: "again" });
    expect(document.querySelector("svg text")?.textContent).toBe("again");
  });

  it("falls back to the estimate with no layout (no getBBox, or empty boxes)", () => {
    expect(browserTextMeasurer()(font)).toEqual(estimateText(font));
    stubBBox(() => ({}));
    expect(browserTextMeasurer()(font)).toEqual(estimateText(font));
  });
});
