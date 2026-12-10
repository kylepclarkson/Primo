import { round3 } from "../geometry/num";
import type { Easing, NamedEasing } from "./types";

export const NAMED_EASINGS: readonly NamedEasing[] = [
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
];

export const named = (name: NamedEasing): Easing => ({ kind: "named", name });

type BezierPoints = [number, number, number, number];

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const clampBezier = ([x1, y1, x2, y2]: BezierPoints): BezierPoints => [
  clamp01(x1),
  y1,
  clamp01(x2),
  y2,
];

/** A cubic-bezier easing. x values are clamped to [0, 1], as CSS requires. */
export const bezier = (x1: number, y1: number, x2: number, y2: number): Easing => ({
  kind: "bezier",
  p: clampBezier([x1, y1, x2, y2]),
});

/** CSS `<easing-function>` text. Bezier x values are clamped to [0, 1]. */
export function easingToCss(e: Easing): string {
  if (e.kind === "named") return e.name;
  const [x1, y1, x2, y2] = clampBezier(e.p);
  return `cubic-bezier(${[x1, y1, x2, y2].map(round3).join(", ")})`;
}

const NUM = String.raw`(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)`;
const BEZIER = new RegExp(
  String.raw`^cubic-bezier\(\s*${NUM}\s*,\s*${NUM}\s*,\s*${NUM}\s*,\s*${NUM}\s*\)$`,
  "i",
);

/** Parse CSS easing text produced by `easingToCss`. Returns null for anything else. */
export function parseEasing(text: string): Easing | null {
  const t = text.trim();
  if ((NAMED_EASINGS as readonly string[]).includes(t)) return named(t as NamedEasing);
  const m = BEZIER.exec(t);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((n) => !Number.isFinite(n)) || p[0] < 0 || p[0] > 1 || p[2] < 0 || p[2] > 1) {
    return null;
  }
  return { kind: "bezier", p: [p[0], p[1], p[2], p[3]] };
}
