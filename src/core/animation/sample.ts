/**
 * Reading an animation at a point in time, the way the browser plays the
 * exported CSS: which keyframe offset a node is at, the value a track has
 * there, and how long the whole timeline runs. Pure, so the editor can
 * work out "the property's current value" for a new keyframe without the DOM.
 */
import type { Vec2 } from "../geometry/vec";
import { mixColors } from "./color";
import { isGradient, stopPaints, type StopPaint } from "../model/paint";
import type { PrimoDocument, SceneNode } from "../model/types";
import type { ShapeRegistry } from "../shapes/registry";
import {
  ANIM_PROPS,
  GROUP_ANIM_PROPS,
  type AnimProp,
  type AnimationTiming,
  type Easing,
  type KeyValue,
  type NamedEasing,
  type Track,
} from "./types";

/** The cubic-bezier control points of each named CSS easing. */
export const NAMED_BEZIER: Record<NamedEasing, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

/** The control points of any easing (named ones converted). */
export const bezierPoints = (e: Easing): [number, number, number, number] =>
  e.kind === "named" ? [...NAMED_BEZIER[e.name]] : [...e.p];

/**
 * The easing as a function of progress (0 to 1), as CSS evaluates
 * `cubic-bezier(x1, y1, x2, y2)`: solve x(t) = progress for t, return y(t).
 */
export function easingFunction(e: Easing): (progress: number) => number {
  const [x1, y1, x2, y2] = bezierPoints(e).map((n, i) =>
    i % 2 === 0 ? Math.min(1, Math.max(0, n)) : n,
  );
  if (x1 === y1 && x2 === y2) return (p) => Math.min(1, Math.max(0, p));
  const curve = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  const slope = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t ** 2;
  return (progress) => {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    // Newton's method, falling back to bisection where the slope is flat.
    let t = progress;
    for (let i = 0; i < 8; i++) {
      const error = curve(x1, x2, t) - progress;
      if (Math.abs(error) < 1e-7) return curve(y1, y2, t);
      const d = slope(x1, x2, t);
      if (Math.abs(d) < 1e-6) break;
      t -= error / d;
    }
    let lo = 0;
    let hi = 1;
    t = progress;
    for (let i = 0; i < 40; i++) {
      const x = curve(x1, x2, t);
      if (Math.abs(x - progress) < 1e-7) break;
      if (x < progress) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return curve(y1, y2, t);
  };
}

/**
 * When a timing's useful run ends, in ms: delay plus every iteration. An
 * infinite one ends after one full loop: one cycle, or two when it alternates
 * (the second plays the first backwards). A negative delay starts it part way
 * into a cycle; it still gets one full loop.
 *
 * Loop playback then wraps that animation cleanly. Others of different
 * lengths may be cut part way through a cycle at the wrap.
 */
export function activeEnd(timing: AnimationTiming): number {
  if (timing.iterations === "infinite") {
    const alternates = timing.direction === "alternate" || timing.direction === "alternate-reverse";
    const loop = timing.duration * (alternates ? 2 : 1);
    return Math.max(loop, timing.delay + loop);
  }
  return Math.max(0, timing.delay + timing.duration * timing.iterations);
}

/** The keyframe offset for `progress` through cycle `iteration`, given the play direction. */
function directed(
  direction: AnimationTiming["direction"],
  iteration: number,
  progress: number,
): number {
  const odd = iteration % 2 === 1;
  const reversed =
    direction === "reverse" ||
    (direction === "alternate" && odd) ||
    (direction === "alternate-reverse" && !odd);
  return reversed ? 1 - progress : progress;
}

/**
 * The keyframe offset (0 to 1) an animation is at, `time` ms after it
 * started, following its delay, iteration count and direction. Before the
 * delay and after the end it holds the first or last frame (the editor shows
 * the frame a keyframe would affect, whatever the fill mode).
 */
export function offsetAtTime(timing: AnimationTiming, time: number): number {
  const { duration, direction } = timing;
  const iterations = timing.iterations === "infinite" ? Infinity : timing.iterations;
  const local = time - timing.delay;
  let iteration: number;
  let progress: number;
  if (duration <= 0 || iterations <= 0) {
    iteration = 0;
    progress = local < 0 ? 0 : 1;
  } else if (local <= 0) {
    iteration = 0;
    progress = 0;
  } else if (local >= duration * iterations) {
    // At the very end: the last iteration, finished (or part-way, for 2.5).
    const whole = Math.floor(iterations);
    const part = iterations - whole;
    iteration = part > 0 ? whole : whole - 1;
    progress = part > 0 ? part : 1;
  } else {
    iteration = Math.floor(local / duration);
    progress = local / duration - iteration;
  }
  return directed(direction, iteration, progress);
}

/** How close (as a fraction of the duration) the playhead must be to a cycle boundary to snap to it. */
export const CYCLE_SNAP = 0.005;

/**
 * The keyframe offset to author at `time`. Like `offsetAtTime`, except that a
 * time within `CYCLE_SNAP` of a cycle boundary snaps to it, and a boundary
 * between two cycles counts as the end of the one that just finished (100%
 * for a normal direction), not the start of the next (0%). Playback still
 * uses `offsetAtTime`.
 */
export function authoringOffsetAtTime(timing: AnimationTiming, time: number): number {
  const { duration, direction } = timing;
  const iterations = timing.iterations === "infinite" ? Infinity : timing.iterations;
  if (duration <= 0 || iterations <= 0) return offsetAtTime(timing, time);
  const cycles = (time - timing.delay) / duration;
  const boundary = Math.round(cycles);
  if (Math.abs(cycles - boundary) > CYCLE_SNAP || boundary < 0 || boundary > iterations) {
    return offsetAtTime(timing, time);
  }
  // The start of the first cycle, or the end of the cycle before the boundary.
  const iteration = Math.max(0, boundary - 1);
  const progress = boundary === 0 ? 0 : 1;
  return directed(direction, iteration, progress);
}

/** A property's value when it isn't animated: the node's resting pose. */
export function restValue(node: SceneNode, prop: AnimProp): KeyValue {
  switch (prop) {
    case "translate":
      return { x: 0, y: 0 };
    case "scale":
      return { x: 1, y: 1 };
    case "rotate":
      return 0;
    case "opacity":
    case "draw":
      return 1;
    case "fill": {
      if (node.kind !== "shape") return "none";
      const fill = node.style.fill;
      return isGradient(fill) ? stopPaints(fill) : fill;
    }
    case "stroke":
      return node.kind === "shape" ? node.style.stroke : "none";
  }
}

const isVec = (v: KeyValue): v is Vec2 => typeof v === "object" && v !== null && !Array.isArray(v);

/** Per-stop values of a gradient fill blend stop by stop, color and opacity apart (as CSS animates them). */
const mixStops = (a: StopPaint[], b: StopPaint[], t: number): StopPaint[] =>
  a.map((s, i) => ({
    color: mixColors(s.color, b[i].color, t),
    opacity: Math.min(1, Math.max(0, s.opacity + (b[i].opacity - s.opacity) * t)),
  }));

function mix(a: KeyValue, b: KeyValue, t: number): KeyValue {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * t;
  if (isVec(a) && isVec(b)) return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  if (typeof a === "string" && typeof b === "string") return mixColors(a, b, t);
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return mixStops(a, b, t);
  // Mismatched values can't be blended; like CSS's discrete animation, they switch half-way.
  return t < 0.5 ? a : b;
}

/**
 * A track's value at `offset`. Like CSS, a missing 0% or 100% keyframe takes
 * the resting value, and each segment uses its starting keyframe's easing
 * (or `defaultEasing`).
 */
export function valueAt(
  track: Track,
  offset: number,
  defaultEasing: Easing,
  rest: KeyValue,
): KeyValue {
  const stops: { offset: number; value: KeyValue; easing?: Easing }[] = [...track.keyframes];
  if (stops.length === 0) return rest;
  if (stops[0].offset > 0) stops.unshift({ offset: 0, value: rest });
  if (stops[stops.length - 1].offset < 1) stops.push({ offset: 1, value: rest });
  // The last stop at or before `offset` starts the segment (the later of two at the same offset).
  let i = 0;
  while (i + 1 < stops.length && stops[i + 1].offset <= offset) i++;
  const a = stops[i];
  const b = stops[i + 1];
  if (!b || b.offset === a.offset) return structuredClone(a.value);
  const progress = (offset - a.offset) / (b.offset - a.offset);
  return mix(a.value, b.value, easingFunction(a.easing ?? defaultEasing)(progress));
}

/** The node's value for `prop` at `time` ms into the timeline. */
export function nodeValueAt(node: SceneNode, prop: AnimProp, time: number): KeyValue {
  const { timing, tracks } = node.animation;
  const track = tracks.find((t) => t.prop === prop);
  const rest = restValue(node, prop);
  if (!track) return rest;
  return valueAt(track, offsetAtTime(timing, time), timing.easing, rest);
}

/** The node's value for `prop` at keyframe offset `offset` (0–1). */
export function nodeValueAtOffset(node: SceneNode, prop: AnimProp, offset: number): KeyValue {
  const { timing, tracks } = node.animation;
  const track = tracks.find((t) => t.prop === prop);
  const rest = restValue(node, prop);
  return track ? valueAt(track, offset, timing.easing, rest) : rest;
}

/** The properties a node can animate: groups have no paint, and not every shape can draw on. */
export function animatableProps(node: SceneNode, registry: ShapeRegistry): readonly AnimProp[] {
  if (node.kind === "group") return GROUP_ANIM_PROPS;
  const draw = registry.get(node.shape).supportsDraw;
  return ANIM_PROPS.filter((p) => p !== "draw" || draw);
}

/** Timeline length when nothing is animated, in ms. */
export const DEFAULT_TIMELINE_LENGTH = 2000;
/** Shortest timeline, so the ruler never collapses. */
export const MIN_TIMELINE_LENGTH = 100;
/** Longest timeline the editor shows, in ms (10 minutes). */
export const MAX_TIMELINE_LENGTH = 600_000;

/**
 * How long the timeline runs: the latest end of any animation (infinite ones
 * count one full loop, see `activeEnd`), or `DEFAULT_TIMELINE_LENGTH` if
 * nothing is animated.
 */
export function timelineLength(doc: PrimoDocument): number {
  let end = 0;
  for (const node of Object.values(doc.nodes)) {
    if (node.animation.tracks.some((t) => t.keyframes.length > 0)) {
      end = Math.max(end, activeEnd(node.animation.timing));
    }
  }
  const length = end > 0 ? end : DEFAULT_TIMELINE_LENGTH;
  return Math.min(MAX_TIMELINE_LENGTH, Math.max(MIN_TIMELINE_LENGTH, length));
}

/** The timeline length in use: the user's override, or the automatic one. */
export const effectiveLength = (doc: PrimoDocument, override: number | null): number =>
  override ?? timelineLength(doc);
