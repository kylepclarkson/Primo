import type { AnimationTiming } from "./types";

/**
 * Problems with a timing, empty if it's usable. CSS drops a negative duration
 * or iteration count without telling anyone, so these are caught up front.
 * (A negative delay is valid CSS: the animation starts part-way through.)
 */
export function timingProblems(t: AnimationTiming): string[] {
  const problems: string[] = [];
  if (!(Number.isFinite(t.duration) && t.duration >= 0)) {
    problems.push(`duration ${t.duration} must be a finite number ≥ 0`);
  }
  if (!Number.isFinite(t.delay)) problems.push(`delay ${t.delay} must be a finite number`);
  if (t.iterations !== "infinite" && !(Number.isFinite(t.iterations) && t.iterations >= 0)) {
    problems.push(`iterations ${t.iterations} must be "infinite" or a finite number ≥ 0`);
  }
  return problems;
}
