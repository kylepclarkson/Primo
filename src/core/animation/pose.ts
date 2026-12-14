/**
 * Where nodes are drawn at a moment of the animation. Animated translate,
 * rotate and scale apply on top of the node's resting transform, about its
 * center, the way the exported CSS does (see `export/build-ir.ts`):
 *
 *   position · translate(t) · rotate(r) · scale(s) · resting rotate · resting scale
 */
import { transformRect, union, type Rect } from "../geometry/bbox";
import {
  fromTransform,
  multiply,
  rotation,
  scaling,
  translation,
  type Mat2D,
} from "../geometry/matrix";
import type { Vec2 } from "../geometry/vec";
import type { NodeId, PrimoDocument, SceneNode } from "../model/types";
import { getNode } from "../model/selectors";
import { shapeBounds, shapes, type ShapeRegistry } from "../shapes";
import { nodeValueAt } from "./sample";

/** The node's local matrix at `time` ms into the timeline. */
export function posedLocalMatrix(node: SceneNode, time: number): Mat2D {
  const t = node.transform;
  const move = nodeValueAt(node, "translate", time) as Vec2;
  const turn = nodeValueAt(node, "rotate", time) as number;
  const size = nodeValueAt(node, "scale", time) as Vec2;
  const rest = fromTransform({ ...t, x: 0, y: 0 });
  return [
    translation(t.x + move.x, t.y + move.y),
    rotation(turn),
    scaling(size.x, size.y),
    rest,
  ].reduce(multiply);
}

/** Maps the node's local space to artboard space at `time`, groups above it posed too. */
export function posedWorldMatrix(doc: PrimoDocument, id: NodeId, time: number): Mat2D {
  const node = getNode(doc, id);
  const local = posedLocalMatrix(node, time);
  return node.parent === null ? local : multiply(posedWorldMatrix(doc, node.parent, time), local);
}

/** The node's bounds on the artboard as drawn at `time` (like `boundsIn`, posed). */
export function posedBounds(
  doc: PrimoDocument,
  id: NodeId,
  time: number,
  registry: ShapeRegistry = shapes,
): Rect | null {
  const node = getNode(doc, id);
  if (node.kind === "shape") {
    return transformRect(shapeBounds(node, registry), posedWorldMatrix(doc, id, time));
  }
  return union(
    node.children
      .map((child) => posedBounds(doc, child, time, registry))
      .filter((r): r is Rect => r !== null),
  );
}
