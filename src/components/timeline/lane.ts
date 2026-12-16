import { MAX_TIMELINE_LENGTH } from "@/core/animation/sample";
import type { AnimationTiming } from "@/core/animation/types";

/** Where `time` sits along a lane, as a CSS percentage. */
export const timeToPercent = (time: number, length: number): number =>
  length > 0 ? Math.min(100, Math.max(0, (time / length) * 100)) : 0;

/** The time under a pointer at `clientX`, over a lane `box` showing `length` ms. */
export function timeAtPointer(box: DOMRect, clientX: number, length: number): number {
  if (box.width <= 0) return 0;
  const fraction = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  return fraction * length;
}

/** True if the first iteration plays backwards (offset 1 comes first). */
const firstReversed = (timing: AnimationTiming): boolean =>
  timing.direction === "reverse" || timing.direction === "alternate-reverse";

/**
 * Keyframe offset for a time on the timeline (first iteration, in its
 * direction), rounded to 0.1%.
 */
export function offsetForTime(timing: AnimationTiming, time: number): number {
  if (timing.duration <= 0) return 0;
  const progress = Math.min(1, Math.max(0, (time - timing.delay) / timing.duration));
  const offset = firstReversed(timing) ? 1 - progress : progress;
  return Math.round(offset * 1000) / 1000;
}

/** Time a keyframe offset plays at on the timeline (first iteration, in its direction). */
export const timeForOffset = (timing: AnimationTiming, offset: number): number =>
  timing.delay + (firstReversed(timing) ? 1 - offset : offset) * timing.duration;

/** Spacing between ruler ticks, in ms: the first step giving at most `maxTicks` ticks. */
export function tickStep(length: number, maxTicks = 10): number {
  const steps = [50, 100, 200, 250, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000];
  return (
    steps.find((s) => length / s <= maxTicks) ?? Math.ceil(length / maxTicks / 60_000) * 60_000
  );
}

/** Dragged delays and durations are rounded to this many ms. */
export const DRAG_ROUND = 10;
/** Shortest duration a drag gives, in ms. */
export const MIN_DRAG_DURATION = DRAG_ROUND;
/** Arrow keys change a delay or duration by this many ms, or 10× with Shift (the Inspector's step). */
export const RETIME_KEY_STEP = 50;

/** Milliseconds a pointer moved `dx` px along a lane `width` px wide showing `length` ms. */
export const pixelsToMs = (dx: number, width: number, length: number): number =>
  width > 0 ? (dx / width) * length : 0;

const roundTo = (t: number) => Math.round(t / DRAG_ROUND) * DRAG_ROUND;

/** The delay after moving a bar that started at `delay` by `delta` ms: rounded, never before 0. */
export const draggedDelay = (delay: number, delta: number): number =>
  Math.min(MAX_TIMELINE_LENGTH, Math.max(0, roundTo(delay + delta)));

/** The duration after moving a bar's end by `delta` ms: rounded, never below the minimum. */
export const draggedDuration = (duration: number, delta: number): number =>
  Math.min(MAX_TIMELINE_LENGTH, Math.max(MIN_DRAG_DURATION, roundTo(duration + delta)));
