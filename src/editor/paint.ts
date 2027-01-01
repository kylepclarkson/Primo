/**
 * Paint edits the Inspector makes: switching a shape's fill or stroke
 * between solid, linear and radial, changing a gradient, and setting a solid
 * color. Pure document → document functions; the fill or stroke track's
 * keyframes (one value per gradient stop) are kept in step with the stops.
 */
import { getTrack, removeTrack, setTrack } from "@/core/animation/tracks";
import {
  convertPaint,
  isGradient,
  paintKind,
  paintPatch,
  remapStopValues,
  type Gradient,
  type PaintKind,
  type PaintProp,
  type StopPaint,
  type StopRemap,
} from "@/core/model/paint";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument, ShapeNode } from "@/core/model/types";

const shapesIn = (doc: PrimoDocument, ids: readonly NodeId[]): ShapeNode[] =>
  ids.map((id) => doc.nodes[id]).filter((n): n is ShapeNode => n?.kind === "shape");

/** Whether going from one kind to the other changes what a keyframe holds (a color, or one per stop). */
const changesKeyframes = (from: PaintKind, to: PaintKind) =>
  (from === "solid") !== (to === "solid");

/**
 * How many `prop` keyframes switching these shapes' `prop` to `kind` would
 * remove. A track can't go from a color to a gradient, so a switch between
 * solid and gradient removes that animation; linear ↔ radial keeps it.
 */
export function paintKeyframesLostBy(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  prop: PaintProp,
  kind: PaintKind,
): number {
  return shapesIn(doc, ids)
    .filter((n) => changesKeyframes(paintKind(n.style[prop]), kind))
    .reduce((sum, n) => sum + (getTrack(n.animation, prop)?.keyframes.length ?? 0), 0);
}

/** Switch the shapes' `prop` to `kind`, keeping their colors (see `convertPaint`). */
export function setPaintKind(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  prop: PaintProp,
  kind: PaintKind,
): PrimoDocument {
  return shapesIn(doc, ids).reduce((d, node) => {
    const from = paintKind(node.style[prop]);
    if (from === kind) return d;
    const animation = changesKeyframes(from, kind)
      ? removeTrack(node.animation, prop)
      : node.animation;
    return updateNode(d, node.id, {
      style: paintPatch(prop, convertPaint(node.style[prop], kind)),
      animation,
    });
  }, doc);
}

/**
 * Give the shapes with a gradient `prop` the gradient `after` (the shapes
 * with a solid one are left alone). `remap` says how a stop edit reordered
 * the stops, so each keyframe's per-stop values follow their stop.
 */
export function setGradient(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  prop: PaintProp,
  after: Gradient,
  remap: StopRemap | null,
): PrimoDocument {
  return shapesIn(doc, ids).reduce((d, node) => {
    const before = node.style[prop];
    if (!isGradient(before)) return d;
    const track = getTrack(node.animation, prop);
    const animation = track
      ? setTrack(node.animation, {
          prop,
          keyframes: track.keyframes.map((kf) => ({
            ...kf,
            value: remapStopValues(
              Array.isArray(kf.value) ? (kf.value as StopPaint[]) : [],
              before,
              after,
              remap,
            ),
          })),
        })
      : undefined;
    return updateNode(d, node.id, { style: paintPatch(prop, after), animation });
  }, doc);
}

/**
 * Give the shapes with a solid `prop` the color `color`. Shapes whose `prop`
 * is a gradient are left alone: a color would replace the gradient and leave
 * its per-stop keyframes behind (switching the type is `setPaintKind`).
 */
export function setPaintColor(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  prop: PaintProp,
  color: string,
): PrimoDocument {
  return shapesIn(doc, ids).reduce(
    (d, node) =>
      isGradient(node.style[prop]) ? d : updateNode(d, node.id, { style: paintPatch(prop, color) }),
    doc,
  );
}
