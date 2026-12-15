import type { Rect } from "../geometry/bbox";
import type { ShapeNode } from "../model/types";
import { circle } from "./circle";
import { cylinder } from "./cylinder";
import { ellipse } from "./ellipse";
import { line } from "./line";
import { path } from "./path";
import { polygon } from "./polygon";
import { rect } from "./rect";
import { createShapeRegistry, type ShapeRegistry } from "./registry";
import { star } from "./star";
import { text } from "./text";
import { triangle } from "./triangle";
import type { AnyShapeDefinition } from "./types";

/**
 * Every built-in shape, in toolbar order. This is the only list to edit when
 * adding a shape.
 */
export const BUILT_IN_SHAPES: readonly AnyShapeDefinition[] = [
  rect,
  ellipse,
  circle,
  triangle,
  line,
  polygon,
  star,
  cylinder,
  text,
  path,
];

export const shapes: ShapeRegistry = createShapeRegistry(BUILT_IN_SHAPES);

/** Local bounds of a shape node's geometry. */
export const shapeBounds = (node: ShapeNode, registry: ShapeRegistry = shapes): Rect =>
  registry.get(node.shape).bounds(node.geometry);

export type { ShapeRegistry } from "./registry";
export type { AnyShapeDefinition, ShapeDefinition, SvgElement } from "./types";
