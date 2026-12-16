import type { z } from "zod";
import type { Rect } from "../geometry/bbox";
import type { Outline, Subpath } from "../geometry/path-data";
import type { Vec2 } from "../geometry/vec";
import type { Style } from "../model/types";

/** A framework-free description of one SVG element (no DOM). */
export interface SvgElement {
  tag: "rect" | "circle" | "ellipse" | "line" | "polygon" | "polyline" | "path" | "text";
  attrs: Record<string, string | number>;
  /** Text content (only `text` has it). */
  text?: string;
}

/** A numeric geometry parameter the Inspector shows for a shape (e.g. star points). */
export interface NumberParam {
  kind?: "number";
  key: string;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
}

/** A one-line string geometry parameter (e.g. a text shape's content). */
export interface TextParam {
  kind: "text";
  key: string;
  label: string;
  maxLength: number;
}

/** A string geometry parameter with a fixed set of values (e.g. a font). */
export interface ChoiceParam {
  kind: "choice";
  key: string;
  label: string;
  options: readonly { value: string; label: string }[];
}

/** A geometry field the Inspector shows for a shape. */
export type ParamField = NumberParam | TextParam | ChoiceParam;

/** A toolbar entry that draws this shape, optionally with preset geometry values. */
export interface ShapeTool<G> {
  id: string;
  label: string;
  /** Single-key shortcut, if any. */
  shortcut?: string;
  /** Toolbar icon (24×24 path data), when it should differ from the shape's own. */
  icon?: string;
  /**
   * Shown in the toolbar's Shape menu instead of as a button of its own. For
   * closed primitives (rectangle, ellipse, star…); tools that work differently
   * (line, text) keep their own button.
   */
  group?: "shape";
  /** Geometry values merged over the result of `fromDrag` (e.g. a corner radius). */
  defaults?: Partial<G>;
}

/**
 * Result of a vertex edit. Geometry stays centered on (0,0), so after an edit
 * the points are re-centered and `shift` says how far the center moved, in the
 * node's local frame. Apply it with `shiftOrigin(node.transform, shift)` so the
 * shape doesn't move on screen.
 */
export interface VertexEdit<G> {
  geometry: G;
  shift: Vec2;
}

/** An anchor of a path: which subpath, and its position in that subpath. */
export interface VertexRef {
  subpath: number;
  index: number;
}

/** The anchor itself, or one of its curve handles. */
export type VertexPart = "anchor" | "in" | "out";

/**
 * Point-level editing, for shapes made of anchors and curve handles (the pen
 * path). Points are in the node's local frame. A segment is named by the
 * anchor it starts from.
 */
export interface VertexAccess<G> {
  subpaths(g: G): readonly Subpath[];
  /**
   * Move an anchor (its handles move with it) or one of its handles to `p`.
   * With `linked`, moving a handle turns the anchor's other handle (if it has
   * one) to stay opposite it, keeping that handle's length, so a smooth point
   * stays smooth.
   */
  move(g: G, ref: VertexRef, part: VertexPart, p: Vec2, linked?: boolean): VertexEdit<G>;
  /**
   * Make an anchor smooth: handles on both sides (only on the sides with a
   * segment, at an open end), along the line that runs across the corner its
   * neighbours make, each a third as long as the distance to that neighbour.
   * Or make it a corner, with no handles. Unchanged if it already has
   * handles (smooth) or has none (corner).
   */
  setSmooth(g: G, ref: VertexRef, smooth: boolean): VertexEdit<G>;
  /**
   * Bend segment `ref` by moving both its handles by the same amount, so its
   * point at parameter `t` moves by `d`. A straight segment becomes a curve.
   * A smooth end point stays smooth: its other handle turns to match.
   */
  bend(g: G, ref: VertexRef, t: number, d: Vec2): VertexEdit<G>;
  /** Parameter (0…1) of the point on segment `ref` closest to `p`. */
  nearest(g: G, ref: VertexRef, p: Vec2): number;
  /**
   * Add an anchor on segment `ref` at parameter `t`, without changing the
   * outline. Unchanged at (or next to) either end, where it would duplicate an anchor.
   */
  split(g: G, ref: VertexRef, t: number): VertexEdit<G>;
  /** False if removing the anchor would leave its subpath too few. */
  canRemove(g: G, ref: VertexRef): boolean;
  /** No-op (same geometry, zero shift) when `canRemove` is false. */
  remove(g: G, ref: VertexRef): VertexEdit<G>;
  /**
   * Close subpath `subpath` with a segment from its last point to its first
   * (if they're on the same spot, they merge, as in `join`), or open it by
   * removing that segment. Unchanged if it already is, or if a closed
   * subpath would have too few points.
   */
  setClosed(g: G, subpath: number, closed: boolean): VertexEdit<G>;
  /**
   * Cut the outline at a point: a closed subpath opens there, starting and
   * ending at that point; an open one splits into two pieces there.
   * Unchanged at an open subpath's ends.
   */
  cut(g: G, ref: VertexRef): VertexEdit<G>;
  /**
   * Close an open subpath whose ends have been brought together: its last
   * point merges into its first. Unchanged if the result would have too few points.
   */
  join(g: G, subpath: number): VertexEdit<G>;
}

/**
 * Everything Primo needs to know about one kind of shape. Geometry is in the
 * node's local space, centered on (0,0); the node's transform places it.
 *
 * To add a shape: create a file in `core/shapes/` that exports a definition
 * made with `defineShape`, then add it to `BUILT_IN_SHAPES` in `index.ts`.
 * The registry contract tests then run against it automatically.
 */
export interface ShapeDefinition<G> {
  type: string;
  label: string;
  /** Toolbar icon: SVG path data in a 24×24 box. */
  icon: string;
  /** Validates stored and imported geometry. */
  schema: z.ZodType<G>;
  /** Toolbar entries that draw this shape. Empty for shapes made another way (the pen path). */
  tools: ShapeTool<G>[];
  /** True if width and height can't differ (e.g. circle). */
  fixedAspect: boolean;
  /** A representative, valid geometry. Used for tests and previews. */
  example(): G;
  /**
   * Geometry from a drag. `dx`/`dy` is the signed drag vector; most shapes
   * use its absolute size. Shift constrains (square, circle, 45° line).
   * Omitted for shapes that can't be dragged out (the pen path).
   */
  fromDrag?(dx: number, dy: number, mods: { shift: boolean }): G;
  /** Local bounds. Centered on (0,0) for any geometry this shape creates. */
  bounds(g: G): Rect;
  /** Geometry with the given local size, keeping strokes crisp (no scaling). */
  resize(g: G, width: number, height: number): G;
  toElement(g: G): SvgElement;
  /**
   * The area as closed subpaths, in the same local frame as `toElement`, for
   * combining shapes (union, subtract…). `filled` says whether the shape has
   * a fill, for shapes whose area depends on it (a browser fills an open
   * piece of a path as if it were closed). Omitted, or null, for shapes with
   * no area (a line, a path with no closed piece and no fill).
   */
  outline?(g: G, filled: boolean): Outline | null;
  /** Whether the draw-on animation applies. */
  supportsDraw: boolean;
  /** Style overrides for newly created shapes (e.g. no fill for a line or an open path). */
  defaultStyle?(g: G): Partial<Style>;
  /** Extra Inspector fields, read and written on the geometry object. */
  params: ParamField[];
  /**
   * Hit-tested over its whole bounds, whatever its fill, so it can be clicked
   * between its parts (text, between letters).
   */
  hitBounds?: boolean;
  /**
   * Whether the Inspector shows the size fields (Width and Height, or Size).
   * Default true. Text sets its size with its font size instead.
   */
  sizeFields?: boolean;
  /**
   * The geometry with any values derived from the others brought up to date,
   * applied after an Inspector field changes it (text measures itself).
   */
  refresh?(g: G): G;
  /**
   * Where the shape's center should move, in its local frame, when an
   * Inspector field changes the geometry from `before` to `after` (refreshed), so the
   * part of the shape that should stay put does (text keeps its anchored
   * end). Omitted: the center stays.
   */
  editShift?(before: G, after: G): Vec2;
  /**
   * The text param that is edited right on the canvas (double-click the
   * shape, or press Enter with it selected), and when the shape is placed:
   * text's content. It must be a `kind: "text"` param.
   */
  textParam?: string;
  vertices?: VertexAccess<G>;
}

/**
 * A definition with its geometry type erased, as stored in the registry.
 * Callers validate geometry with `schema` before relying on its shape.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyShapeDefinition = ShapeDefinition<any>;

/** Identity helper that type-checks a definition against its geometry type. */
export const defineShape = <G>(def: ShapeDefinition<G>): ShapeDefinition<G> => def;
