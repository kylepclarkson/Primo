import { emitCss } from "../css";
import { serializeSvg } from "../serialize-svg";
import type { Emitter } from "./types";

/** P0 format: an `.svg` to inline in HTML plus a `.css` to include in the app. */
export const svgCssEmitter: Emitter = {
  id: "svg-css",
  label: "SVG + CSS",
  emit: (ir, options) => [
    {
      name: `${options.fileBase}.svg`,
      mime: "image/svg+xml",
      content: `${serializeSvg(ir.svg)}\n`,
    },
    {
      name: `${options.fileBase}.css`,
      mime: "text/css",
      content: emitCss(ir, { reducedMotion: options.reducedMotion }),
    },
  ],
};
