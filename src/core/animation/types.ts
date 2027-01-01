import type { Vec2 } from "../geometry/vec";
import type { StopPaint } from "../model/paint";

/**
 * Animatable properties. Values are offsets from the node's static pose:
 * - translate: `{x, y}` in px
 * - rotate: degrees
 * - scale: `{x, y}` factors (1 = unchanged), so a shape can squash along one axis
 * - opacity: multiplier from 0 to 1 (applied to the static opacity)
 * - fill / stroke: CSS colors; for a gradient fill or stroke, one
 *   `{color, opacity}` per stop, in stop order
 * - draw: fraction of the stroke revealed, from 0 to 1
 */
export type AnimProp = "translate" | "rotate" | "scale" | "opacity" | "fill" | "stroke" | "draw";

export const ANIM_PROPS: readonly AnimProp[] = [
  "translate",
  "rotate",
  "scale",
  "opacity",
  "fill",
  "stroke",
  "draw",
];

/** Properties that groups can animate (groups have no paint of their own). */
export const GROUP_ANIM_PROPS: readonly AnimProp[] = ["translate", "rotate", "scale", "opacity"];

export type NamedEasing = "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out";

export type Easing =
  { kind: "named"; name: NamedEasing } | { kind: "bezier"; p: [number, number, number, number] };

export type KeyValue = number | string | Vec2 | StopPaint[];

export interface Keyframe {
  id: string;
  /** Position in the animation, from 0 to 1 (a fraction of the duration). */
  offset: number;
  value: KeyValue;
  /** Easing for the segment that starts at this keyframe. Overrides the timing default. */
  easing?: Easing;
}

export interface Track {
  prop: AnimProp;
  /** Sorted by offset. */
  keyframes: Keyframe[];
}

export interface AnimationTiming {
  /** Milliseconds. */
  duration: number;
  /** Milliseconds. */
  delay: number;
  easing: Easing;
  iterations: number | "infinite";
  direction: "normal" | "reverse" | "alternate" | "alternate-reverse";
  fillMode: "none" | "forwards" | "backwards" | "both";
}

export interface Animation {
  timing: AnimationTiming;
  /** At most one track per property. Empty means the node is not animated. */
  tracks: Track[];
}
