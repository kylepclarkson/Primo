import { num } from "./format";
import type { ExportIR, IRAnimation, IRTrack } from "./ir";
import { rootClassName } from "./names";

export interface CssOptions {
  /** Stop all animations for users who ask for reduced motion. Default true. */
  reducedMotion?: boolean;
}

/**
 * The stylesheet for an export. Output is deterministic: rules follow paint
 * order, and declarations always come in the same order.
 *
 * Animated elements pivot on their local origin, which is the node's center
 * (`transform-box: view-box; transform-origin: 0 0`). Every track is its own
 * `@keyframes`, so tracks never need merging and per-keyframe easing applies
 * to that property only.
 */
export function emitCss(ir: ExportIR, options: CssOptions = {}): string {
  const reducedMotion = options.reducedMotion ?? true;
  const blocks = [`/* Primo export: ${rootClassName(ir.projectId)} */`];
  for (const animation of ir.animations) {
    blocks.push(ruleFor(animation), ...animation.tracks.map(keyframesFor));
  }
  if (reducedMotion && ir.animations.length > 0) {
    const selectors = ir.animations.map((a) => `  .${a.className}`).join(",\n");
    blocks.push(
      `@media (prefers-reduced-motion: reduce) {\n${selectors} {\n    animation: none;\n  }\n}`,
    );
  }
  return `${blocks.join("\n\n")}\n`;
}

function ruleFor(a: IRAnimation): string {
  const t = a.timing;
  const declarations: [string, string][] = [
    ...(a.target === "node"
      ? ([
          ["transform-box", "view-box"],
          ["transform-origin", "0 0"],
        ] as [string, string][])
      : []),
    ...a.base,
    ["animation-name", a.tracks.map((track) => track.name).join(", ")],
    ["animation-duration", t.duration],
    ["animation-delay", t.delay],
    ["animation-timing-function", t.easing],
    ["animation-iteration-count", t.iterations],
    ["animation-direction", t.direction],
    ["animation-fill-mode", t.fillMode],
  ];
  return `.${a.className} {\n${declarations.map(([p, v]) => `  ${p}: ${v};`).join("\n")}\n}`;
}

function keyframesFor(track: IRTrack): string {
  const stops = track.stops.map((stop) => {
    const lines = stop.declarations.map(([p, v]) => `${p}: ${v};`);
    if (stop.easing) lines.push(`animation-timing-function: ${stop.easing};`);
    return `  ${num(stop.offset * 100)}% {\n${lines.map((l) => `    ${l}`).join("\n")}\n  }`;
  });
  return `@keyframes ${track.name} {\n${stops.join("\n")}\n}`;
}
