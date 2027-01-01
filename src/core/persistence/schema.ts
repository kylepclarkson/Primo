/**
 * Zod schema for a stored or imported document. Shape geometry is checked by
 * each shape's own schema from the registry. The structural rules (every
 * node listed exactly once, parents match, …) are checked afterwards by
 * `validateDocument`, in `parseProject`.
 *
 * Everything in a project file is untrusted: ids must be CSS-safe (they end
 * up in class names) and colors must be ones export accepts.
 */
import { z } from "zod";
import { ANIM_PROPS } from "../animation/types";
import { isSafeColor, isSafeStopColor } from "../export/format";
import { isCssSafeId } from "../model/ids";
import { clampName, NAME_MAX as MODEL_NAME_MAX } from "../model/defaults";
import { isPaintProp, MAX_STOPS, SPREADS, stopsProblem, type Paint } from "../model/paint";
import { ARTBOARD_MAX, ARTBOARD_MIN, GRID_MAX, GRID_MIN } from "../model/settings";
import type { ShapeRegistry } from "../shapes";

/** Longest project or layer name kept from a file; longer ones are cut short. */
export const NAME_MAX = MODEL_NAME_MAX;

const finite = () => z.number().finite();
const id = z.string().refine(isCssSafeId, {
  message: "must be 1–32 lowercase letters or digits",
});
const color = z.string().refine(isSafeColor, { message: "is not a supported color" });
const name = z.string().max(10_000).transform(clampName);
const vec = z.strictObject({ x: finite(), y: finite() });
const unit = () => finite().min(0).max(1);
const stopColor = z.string().refine(isSafeStopColor, {
  message: "is not a supported gradient stop color",
});
const stopPaint = { color: stopColor, opacity: unit() };

const gradientStops = z
  .array(z.strictObject({ offset: unit(), ...stopPaint }))
  .max(MAX_STOPS)
  .superRefine((stops, ctx) => {
    const problem = stopsProblem(stops);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

const gradient = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("linear"),
    angle: finite(),
    stops: gradientStops,
    spread: z.enum(SPREADS),
  }),
  z.strictObject({
    kind: z.literal("radial"),
    center: vec,
    radius: finite().min(0),
    focus: vec.optional(),
    stops: gradientStops,
    spread: z.enum(SPREADS),
  }),
]);

const paint = z.union([color, gradient]);

const easing = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("named"),
    name: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]),
  }),
  z.strictObject({
    kind: z.literal("bezier"),
    p: z.tuple([finite(), finite(), finite(), finite()]),
  }),
]);

const keyframe = z.strictObject({
  id,
  offset: finite(),
  value: z.union([
    finite(),
    z.string().max(100),
    vec,
    z.array(z.strictObject(stopPaint)).max(MAX_STOPS),
  ]),
  easing: easing.optional(),
});

const animation = z.strictObject({
  timing: z.strictObject({
    duration: finite(),
    delay: finite(),
    easing,
    iterations: z.union([finite(), z.literal("infinite")]),
    direction: z.enum(["normal", "reverse", "alternate", "alternate-reverse"]),
    fillMode: z.enum(["none", "forwards", "backwards", "both"]),
  }),
  tracks: z.array(z.strictObject({ prop: z.enum(ANIM_PROPS), keyframes: z.array(keyframe) })),
});

const nodeBase = {
  id,
  name,
  parent: id.nullable(),
  visible: z.boolean(),
  locked: z.boolean(),
  transform: z.strictObject({
    x: finite(),
    y: finite(),
    rotation: finite(),
    scaleX: finite(),
    scaleY: finite(),
  }),
  animation,
};

const shapeNode = z.strictObject({
  ...nodeBase,
  kind: z.literal("shape"),
  shape: z.string().max(50),
  geometry: z.unknown(),
  style: z.strictObject({
    fill: paint,
    stroke: paint,
    strokeWidth: finite().min(0),
    opacity: finite().min(0).max(1),
  }),
});

const groupNode = z.strictObject({ ...nodeBase, kind: z.literal("group"), children: z.array(id) });

/**
 * Why a keyframe value doesn't fit its property, or null if it does. A fill
 * or stroke keyframe depends on the shape's paint for that property (`paint`):
 * a color for a solid paint, one `{color, opacity}` per stop for a gradient.
 */
export function keyframeValueProblem(prop: string, value: unknown, paint?: Paint): string | null {
  const isNumber = typeof value === "number" && Number.isFinite(value);
  switch (prop) {
    case "translate":
      return typeof value === "object" && value !== null && "x" in value
        ? null
        : "translate needs an {x, y} value";
    case "scale":
      return vec.safeParse(value).success ? null : "scale needs an {x, y} value";
    case "fill":
    case "stroke":
      // (Checked by hand, not with `isGradient`: the paint may itself be invalid.)
      if (typeof paint === "object" && paint !== null && Array.isArray(paint.stops)) {
        const ok = z
          .array(z.strictObject(stopPaint))
          .length(paint.stops.length)
          .safeParse(value).success;
        return ok
          ? null
          : `a gradient ${prop} keyframe needs one color per stop (${paint.stops.length})`;
      }
      return typeof value === "string" && isSafeColor(value)
        ? null
        : `${prop} needs a supported color`;
    case "opacity":
    case "draw":
      return isNumber && (value as number) >= 0 && (value as number) <= 1
        ? null
        : `${prop} needs a number from 0 to 1`;
    default:
      return isNumber ? null : `${prop} needs a number`;
  }
}

/** The document schema, with geometry checked against `registry`. */
export function documentSchema(registry: ShapeRegistry) {
  return z
    .strictObject({
      version: z.literal(1),
      projectId: id,
      name,
      artboard: z.strictObject({
        width: finite().min(ARTBOARD_MIN).max(ARTBOARD_MAX),
        height: finite().min(ARTBOARD_MIN).max(ARTBOARD_MAX),
        background: color.nullable(),
      }),
      grid: z.strictObject({ size: finite().min(GRID_MIN).max(GRID_MAX), snap: z.boolean() }),
      root: z.array(id),
      nodes: z.record(id, z.discriminatedUnion("kind", [shapeNode, groupNode])),
    })
    .superRefine((doc, ctx) => {
      // Written defensively: refinements may run on input that already failed elsewhere.
      for (const [key, node] of Object.entries(doc.nodes ?? {})) {
        (node?.animation?.tracks ?? []).forEach((track, t) =>
          track?.keyframes?.forEach((kf, k) => {
            const paint =
              node?.kind === "shape" && isPaintProp(track?.prop)
                ? node.style?.[track.prop]
                : undefined;
            const problem = keyframeValueProblem(track.prop, kf?.value, paint as Paint | undefined);
            if (problem) {
              ctx.addIssue({
                code: "custom",
                path: ["nodes", key, "animation", "tracks", t, "keyframes", k, "value"],
                message: problem,
              });
            }
          }),
        );
        if (node?.kind !== "shape" || typeof node.shape !== "string") continue;
        const path = ["nodes", key];
        if (!registry.has(node.shape)) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "shape"],
            message: `unknown shape type "${node.shape}"`,
          });
          continue;
        }
        const result = registry.get(node.shape).schema.safeParse(node.geometry);
        for (const issue of result.success ? [] : result.error.issues) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "geometry", ...issue.path.map(String)],
            message: issue.message,
          });
        }
      }
    });
}
