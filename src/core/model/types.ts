import type { Animation } from "../animation/types";
import type { Transform } from "../geometry/matrix";
import type { Paint } from "./paint";

export type { Transform } from "../geometry/matrix";

export type NodeId = string;

/**
 * Static paint of a shape. `fill` and `stroke` are each a
 * color or a gradient. Both may be `"none"`.
 */
export interface Style {
  fill: Paint;
  stroke: Paint;
  strokeWidth: number;
  opacity: number;
}

interface NodeBase {
  id: NodeId;
  name: string;
  /** Containing group, or null for top-level nodes. */
  parent: NodeId | null;
  visible: boolean;
  locked: boolean;
  /** Static pose relative to the parent. Never animated: animation applies on top of it. */
  transform: Transform;
  animation: Animation;
}

export interface ShapeNode extends NodeBase {
  kind: "shape";
  /** Key into the shape registry, e.g. "rect", "star", "path". */
  shape: string;
  /** Shape-specific, centered on (0,0). Validated by the shape's schema. */
  geometry: unknown;
  style: Style;
}

export interface GroupNode extends NodeBase {
  kind: "group";
  /** Child ids, bottom to top (the last one paints on top). */
  children: NodeId[];
}

/** A node in the scene tree. (Named to avoid clashing with the DOM's `Node`.) */
export type SceneNode = ShapeNode | GroupNode;

/**
 * A Primo project. Plain JSON: saved in the browser, downloaded as
 * `*.primo.json`, and tracked by undo history. (Named to avoid clashing with
 * the DOM's `Document`.)
 */
export interface PrimoDocument {
  version: 1;
  /** Stable, CSS-safe id used to prefix exported class names. */
  projectId: string;
  name: string;
  artboard: { width: number; height: number; background: string | null };
  grid: { size: number; snap: boolean };
  /** Top-level node ids, bottom to top. */
  root: NodeId[];
  nodes: Record<NodeId, SceneNode>;
}

/** Where a node sits: its parent (null = top level) and index in that list. */
export interface Placement {
  parent: NodeId | null;
  index: number;
}
