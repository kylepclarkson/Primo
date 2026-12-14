import { emitCss } from "../css";
import type { SvgNode } from "../ir";
import { serializeSvg } from "../serialize-svg";
import type { Emitter } from "./types";

/**
 * The SVG root with the stylesheet in a `<style>` after its `<title>` (which
 * stays first, where assistive tech looks for the name), before everything
 * else. The CSS is indented to sit inside the element; `serializeSvg`
 * XML-escapes it like any text. Export CSS has no `&`, `<`, `>` or quotes
 * today, and if it ever does the file stays valid: character references are
 * decoded in an `<svg><style>` both as XML and inline in HTML.
 */
export function withStyle(svg: SvgNode, css: string): SvgNode {
  const indented = css
    .trimEnd()
    .split("\n")
    .map((line) => (line ? `    ${line}` : line))
    .join("\n");
  const style: SvgNode = { tag: "style", attrs: {}, children: [], text: `\n${indented}\n  ` };
  const at = svg.children[0]?.tag === "title" ? 1 : 0;
  const children = [...svg.children.slice(0, at), style, ...svg.children.slice(at)];
  return { ...svg, children };
}

/**
 * One `.svg` that animates on its own: opened directly, in `<img src>` or
 * `<object>`, or pasted inline. The same markup and CSS as `svg-css`; a
 * drawing with nothing animated gets no `<style>`.
 */
export const svgInlineEmitter: Emitter = {
  id: "svg-inline",
  label: "Animated SVG (single file)",
  emit: (ir, options) => {
    const svg =
      ir.animations.length === 0
        ? ir.svg
        : withStyle(ir.svg, emitCss(ir, { reducedMotion: options.reducedMotion }));
    return [
      { name: `${options.fileBase}.svg`, mime: "image/svg+xml", content: `${serializeSvg(svg)}\n` },
    ];
  },
};
