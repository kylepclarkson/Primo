/**
 * Paint: what a shape's fill or stroke is made of. A CSS color string (the
 * default, as before), or a linear or radial gradient.
 *
 * Gradients are plain JSON, like the rest of the document. Their stops are
 * kept sorted by offset (stops at the same offset make a hard edge), so a
 * stop's index is its identity: the fill or stroke track's keyframes hold one
 * value per stop, in the same order. Every helper here returns new objects.
 */
import { formatColor, mixColors, parseColor } from "../animation/color";
import type { Rect } from "../geometry/bbox";
import type { Vec2 } from "../geometry/vec";

export type Spread = "pad" | "reflect" | "repeat";
export const SPREADS: readonly Spread[] = ["pad", "reflect", "repeat"];

/** The animatable part of a stop: its color and opacity. */
export interface StopPaint {
  color: string;
  /** From 0 to 1. */
  opacity: number;
}

export interface GradientStop extends StopPaint {
  /** Position along the gradient, from 0 to 1. */
  offset: number;
}

/**
 * A linear gradient at a true angle on the shape: 0° runs left to right, and
 * angles turn clockwise (90° runs top to bottom), like a shape's rotation.
 * Its ends touch the far corners of the shape's bounding box, as in CSS.
 */
export interface LinearGradient {
  kind: "linear";
  /** Degrees. */
  angle: number;
  stops: GradientStop[];
  spread: Spread;
}

/**
 * A radial gradient. `center` and `focus` are fractions of the shape's
 * bounding box (0.5, 0.5 is the middle), and `radius` is a fraction of its
 * longer side, so the gradient keeps its place when the shape is resized.
 * Without a `focus`, the gradient spreads from its center.
 */
export interface RadialGradient {
  kind: "radial";
  center: Vec2;
  radius: number;
  focus?: Vec2;
  stops: GradientStop[];
  spread: Spread;
}

export type Gradient = LinearGradient | RadialGradient;

/** A shape's fill or stroke: a CSS color (or `"none"`), or a gradient. */
export type Paint = string | Gradient;

/** The two style properties that hold a paint. Each is also an animation track of the same name. */
export type PaintProp = "fill" | "stroke";
export const PAINT_PROPS: readonly PaintProp[] = ["fill", "stroke"];
export const isPaintProp = (prop: string): prop is PaintProp =>
  prop === "fill" || prop === "stroke";

/** `{ fill: value }` or `{ stroke: value }`: a style patch or keyed edit for one paint. */
export const paintPatch = <T>(prop: PaintProp, value: T): Partial<Record<PaintProp, T>> =>
  prop === "fill" ? { fill: value } : { stroke: value };

export type PaintKind = "solid" | Gradient["kind"];

/** Fewest and most stops a gradient may have. */
export const MIN_STOPS = 2;
export const MAX_STOPS = 16;

/** The color a new gradient starts from when the shape has no usable color. */
const FALLBACK_COLOR = "#6366f1";

export const isGradient = (paint: Paint): paint is Gradient => typeof paint !== "string";

export const paintKind = (paint: Paint): PaintKind => (isGradient(paint) ? paint.kind : "solid");

/** The stops' colors and opacities, in order: the value a fill or stroke keyframe holds for a gradient. */
export const stopPaints = (gradient: Gradient): StopPaint[] =>
  gradient.stops.map(({ color, opacity }) => ({ color, opacity }));

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * The color and opacity at `offset` along stops sorted by offset, blended
 * the way SVG draws them. Before the first stop it is the first, after the
 * last it is the last.
 */
export function sampleStops(stops: readonly GradientStop[], offset: number): StopPaint {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (offset <= first.offset) return { color: first.color, opacity: first.opacity };
  if (offset >= last.offset) return { color: last.color, opacity: last.opacity };
  let i = 0;
  while (i + 1 < stops.length && stops[i + 1].offset <= offset) i++;
  const a = stops[i];
  const b = stops[i + 1];
  const t = (offset - a.offset) / (b.offset - a.offset);
  return {
    color: mixColors(a.color, b.color, t),
    opacity: a.opacity + (b.opacity - a.opacity) * t,
  };
}

/**
 * A paint changed to another kind, keeping its colors:
 * - solid → gradient: from the color to a lighter version of it (or to the
 *   same color, transparent, if it can't be lightened);
 * - gradient → solid: the first stop's color, with its opacity folded in;
 * - linear ↔ radial: the same stops and spread.
 */
export function convertPaint(paint: Paint, kind: PaintKind): Paint {
  if (paintKind(paint) === kind) return paint;
  if (kind === "solid") {
    if (!isGradient(paint)) return paint;
    const { color, opacity } = paint.stops[0];
    const rgba = opacity < 1 ? parseColor(color) : null;
    return rgba ? formatColor({ ...rgba, a: rgba.a * opacity }) : color;
  }
  const stops = isGradient(paint) ? paint.stops : stopsFrom(paint);
  const spread = isGradient(paint) ? paint.spread : "pad";
  return kind === "linear"
    ? { kind, angle: 0, stops, spread }
    : { kind, center: { x: 0.5, y: 0.5 }, radius: 0.5, stops, spread };
}

function stopsFrom(color: string): GradientStop[] {
  const base = color.trim().toLowerCase() === "none" ? FALLBACK_COLOR : color;
  const end: StopPaint = parseColor(base)
    ? { color: mixColors(base, "#ffffff", 0.6), opacity: 1 }
    : { color: base, opacity: 0 };
  return [
    { offset: 0, color: base, opacity: 1 },
    { offset: 1, ...end },
  ];
}

/**
 * How a stop edit changed the order of the stops, so that the fill or stroke track's
 * keyframes (one value per stop) can follow it.
 */
export type StopRemap =
  | { type: "insert"; index: number; offset: number }
  | { type: "remove"; index: number }
  | { type: "move"; from: number; to: number };

export interface StopEdit {
  gradient: Gradient;
  /** Where the edited stop is now (for keeping it selected). */
  index: number;
  remap: StopRemap | null;
}

/** Add a stop at `offset`, colored as the gradient already is there. Null if there are already `MAX_STOPS`. */
export function addStop(gradient: Gradient, offset: number): StopEdit | null {
  if (gradient.stops.length >= MAX_STOPS) return null;
  const at = clamp01(offset);
  const stop: GradientStop = { offset: at, ...sampleStops(gradient.stops, at) };
  // After any stops already at this offset.
  let index = 0;
  while (index < gradient.stops.length && gradient.stops[index].offset <= at) index++;
  const stops = [...gradient.stops];
  stops.splice(index, 0, stop);
  return { gradient: { ...gradient, stops }, index, remap: { type: "insert", index, offset: at } };
}

/** Remove a stop. Null if it would leave fewer than `MIN_STOPS`. */
export function removeStop(gradient: Gradient, index: number): StopEdit | null {
  if (gradient.stops.length <= MIN_STOPS || !gradient.stops[index]) return null;
  return {
    gradient: { ...gradient, stops: gradient.stops.filter((_, i) => i !== index) },
    index: Math.min(index, gradient.stops.length - 2),
    remap: { type: "remove", index },
  };
}

/** Move a stop to `offset` (clamped to [0, 1]). The stops stay sorted, so its index may change. */
export function moveStop(gradient: Gradient, index: number, offset: number): StopEdit {
  const stop = gradient.stops[index];
  if (!stop) return { gradient, index, remap: null };
  const moved = { ...stop, offset: clamp01(offset) };
  const others = gradient.stops.filter((_, i) => i !== index);
  // Keep its place among stops at the same offset where it can.
  let to = 0;
  while (
    to < others.length &&
    (others[to].offset < moved.offset || (others[to].offset === moved.offset && to < index))
  ) {
    to++;
  }
  const stops = [...others];
  stops.splice(to, 0, moved);
  return {
    gradient: { ...gradient, stops },
    index: to,
    remap: to === index ? null : { type: "move", from: index, to },
  };
}

/** Change a stop's color or opacity. */
export function patchStop(gradient: Gradient, index: number, patch: Partial<StopPaint>): Gradient {
  return {
    ...gradient,
    stops: gradient.stops.map((s, i) => (i === index ? { ...s, ...patch } : s)),
  };
}

/**
 * One fill or stroke keyframe's per-stop values after a stop edit. `before` is the
 * gradient as it was, `after` as it is now. A new stop takes the keyframe's
 * own color at that spot. Values that don't line up with the stops (they
 * should) are fitted: extra ones dropped, missing ones taken from `after`.
 */
export function remapStopValues(
  values: readonly StopPaint[],
  before: Gradient,
  after: Gradient,
  remap: StopRemap | null,
): StopPaint[] {
  let out = values.map((v) => ({ ...v }));
  if (remap && out.length === before.stops.length) {
    if (remap.type === "insert") {
      const keyed = before.stops.map((s, i) => ({ ...s, ...out[i] }));
      out.splice(remap.index, 0, sampleStops(keyed, remap.offset));
    } else if (remap.type === "remove") {
      out.splice(remap.index, 1);
    } else if (remap.from < out.length) {
      // (A remap made on another selected shape's longer gradient may point past these.)
      const [moved] = out.splice(remap.from, 1);
      out.splice(remap.to, 0, moved);
    }
  }
  out = out.slice(0, after.stops.length);
  for (let i = out.length; i < after.stops.length; i++) {
    out.push({ color: after.stops[i].color, opacity: after.stops[i].opacity });
  }
  return out;
}

/** Why a gradient's stops aren't usable, or null if they are (count and order; colors are checked elsewhere). */
export function stopsProblem(stops: readonly GradientStop[]): string | null {
  if (stops.length < MIN_STOPS || stops.length > MAX_STOPS) {
    return `a gradient needs ${MIN_STOPS} to ${MAX_STOPS} stops`;
  }
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].offset < stops[i - 1].offset) return "gradient stops are not in order";
  }
  return null;
}

/**
 * A linear gradient's end points in the shape's own coordinates (for
 * `gradientUnits="userSpaceOnUse"`). The gradient line runs through the
 * box's center at `angle`, just long enough that the lines through its ends,
 * square to it, touch the box's far corners (as CSS `linear-gradient` does).
 */
export function linearEnds(
  angle: number,
  box: Rect,
): { x1: number; y1: number; x2: number; y2: number } {
  const rad = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.cos(rad), Math.sin(rad)];
  const half = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return { x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}

/** A radial gradient's circle and focal point in the shape's own coordinates. */
export function radialCircle(
  gradient: RadialGradient,
  box: Rect,
): { cx: number; cy: number; r: number; fx: number; fy: number } {
  const at = (p: Vec2) => ({ x: box.x + p.x * box.width, y: box.y + p.y * box.height });
  const c = at(gradient.center);
  const f = at(gradient.focus ?? gradient.center);
  return {
    cx: c.x,
    cy: c.y,
    r: gradient.radius * Math.max(box.width, box.height),
    fx: f.x,
    fy: f.y,
  };
}
