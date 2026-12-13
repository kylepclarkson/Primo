/**
 * Fill edits the Inspector makes: switching a shape's fill between solid,
 * linear and radial, and changing a gradient. Pure document → document
 * functions; the fill track's keyframes (one value per gradient stop) are
 * kept in step with the stops.
 */
import { getTrack, removeTrack, setTrack } from "@/core/animation/tracks";
import {
  convertPaint,
  isGradient,
  paintKind,
  remapStopValues,
  type Gradient,
  type PaintKind,
  type StopPaint,
  type StopRemap,
} from "@/core/model/paint";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument, ShapeNode } from "@/core/model/types";

const shapesIn = (doc: PrimoDocument, ids: readonly NodeId[]): ShapeNode[] =>
  ids.map((id) => doc.nodes[id]).filter((n): n is ShapeNode => n?.kind === "shape");

/** Whether going from one kind to the other changes what a fill keyframe holds (a color, or one per stop). */
const changesKeyframes = (from: PaintKind, to: PaintKind) =>
  (from === "solid") !== (to === "solid");

/**
 * How many fill keyframes switching these shapes' fills to `kind` would
 * remove. A fill track can't go from a color to a gradient, so a switch
 * between solid and gradient removes the shape's fill animation; linear ↔
 * radial keeps it.
 */
export function fillKeyframesLostBy(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  kind: PaintKind,
): number {
  return shapesIn(doc, ids)
    .filter((n) => changesKeyframes(paintKind(n.style.fill), kind))
    .reduce((sum, n) => sum + (getTrack(n.animation, "fill")?.keyframes.length ?? 0), 0);
}

/** Switch the shapes' fills to `kind`, keeping their colors (see `convertPaint`). */
export function setFillKind(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  kind: PaintKind,
): PrimoDocument {
  return shapesIn(doc, ids).reduce((d, node) => {
    const from = paintKind(node.style.fill);
    if (from === kind) return d;
    const animation = changesKeyframes(from, kind)
      ? removeTrack(node.animation, "fill")
      : node.animation;
    return updateNode(d, node.id, {
      style: { fill: convertPaint(node.style.fill, kind) },
      animation,
    });
  }, doc);
}

/**
 * Give the shapes with a gradient fill the gradient `after` (the shapes with
 * a solid fill are left alone). `remap` says how a stop edit reordered the
 * stops, so each fill keyframe's per-stop values follow their stop.
 */
export function setGradient(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  after: Gradient,
  remap: StopRemap | null,
): PrimoDocument {
  return shapesIn(doc, ids).reduce((d, node) => {
    const before = node.style.fill;
    if (!isGradient(before)) return d;
    const track = getTrack(node.animation, "fill");
    const animation = track
      ? setTrack(node.animation, {
          prop: "fill",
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
    return updateNode(d, node.id, { style: { fill: after }, animation });
  }, doc);
}
