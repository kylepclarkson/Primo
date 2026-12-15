import {
  estimateText,
  FONT_STACKS,
  type TextFont,
  type TextMeasurer,
  type TextMetrics,
} from "@/core/shapes/text";

/** Measurements kept before the cache starts again. */
const CACHE_MAX = 2000;

/**
 * Measures text as the browser lays it out: `getBBox` of a hidden SVG
 * `<text>` with the same font and size, which gives the advance width and
 * the font's ascent and descent (the box Chromium and Firefox draw
 * selections around). It measures at the size asked for, since the browser
 * rounds the ascent and descent at the size it draws. Results are cached by
 * font, size and content, and dropped when web fonts finish loading. Falls
 * back to the estimate where there's no layout (jsdom).
 */
export function browserTextMeasurer(doc: Document = document): TextMeasurer {
  const cache = new Map<string, TextMetrics>();
  let text: SVGTextElement | null = null;
  doc.fonts?.addEventListener?.("loadingdone", () => cache.clear());

  const element = (): SVGTextElement => {
    if (text?.isConnected) return text;
    const ns = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(ns, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;overflow:hidden";
    text = doc.createElementNS(ns, "text");
    svg.append(text);
    doc.body.append(svg);
    return text;
  };

  return (font: TextFont) => {
    const key = `${font.fontFamily}|${font.fontWeight}|${font.fontSize}|${font.content}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const t = element();
    t.setAttribute("font-family", FONT_STACKS[font.fontFamily]);
    t.setAttribute("font-weight", font.fontWeight);
    t.setAttribute("font-size", String(font.fontSize));
    t.textContent = font.content;
    let box: DOMRect | SVGRect;
    try {
      box = t.getBBox();
    } catch {
      return estimateText(font);
    }
    // No layout engine: every box is empty.
    if (box.height === 0) return estimateText(font);
    const m = { width: box.width, ascent: -box.y, descent: box.y + box.height };
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, m);
    return m;
  };
}
