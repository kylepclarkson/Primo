import type { AnimProp } from "@/core/animation/types";

/** How each animated property is named in the timeline and Inspector. */
export const PROP_LABELS: Record<AnimProp, string> = {
  translate: "Move",
  rotate: "Rotate",
  scale: "Scale",
  opacity: "Opacity",
  fill: "Fill",
  stroke: "Stroke",
  draw: "Draw on",
};

/** Milliseconds as seconds for display, e.g. 1500 → "1.50 s". */
export const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(2)} s`;
