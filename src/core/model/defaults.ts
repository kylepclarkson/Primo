import type { Animation, AnimationTiming } from "../animation/types";
import { identityTransform } from "../geometry/matrix";
import { shapes, type ShapeRegistry } from "../shapes";
import { newNodeId, newProjectId } from "./ids";
import type { GroupNode, NodeId, PrimoDocument, ShapeNode, Style, Transform } from "./types";

/** Longest project or layer name. Longer names are cut short, never rejected. */
export const NAME_MAX = 200;

/** `name`, cut to `NAME_MAX` characters. */
export const clampName = (name: string): string => name.slice(0, NAME_MAX);

export const defaultStyle = (): Style => ({
  fill: "#6366f1",
  stroke: "#1e1b4b",
  strokeWidth: 2,
  opacity: 1,
});

export const defaultTiming = (): AnimationTiming => ({
  duration: 1000,
  delay: 0,
  easing: { kind: "named", name: "ease-in-out" },
  iterations: "infinite",
  direction: "normal",
  fillMode: "both",
});

export const emptyAnimation = (): Animation => ({ timing: defaultTiming(), tracks: [] });

export function createDocument(options: { projectId?: string; name?: string } = {}): PrimoDocument {
  return {
    version: 1,
    projectId: options.projectId ?? newProjectId(),
    name: options.name ?? "Untitled",
    artboard: { width: 400, height: 300, background: null },
    grid: { size: 10, snap: true },
    root: [],
    nodes: {},
  };
}

/**
 * True if the document is what `createDocument` makes (apart from its
 * project id): replacing it loses nothing.
 */
export function isBlankDocument(doc: PrimoDocument): boolean {
  const blank = createDocument({ projectId: doc.projectId });
  return JSON.stringify(doc) === JSON.stringify(blank);
}

interface NodeOptions {
  id?: NodeId;
  name?: string;
  transform?: Partial<Transform>;
}

/**
 * A new shape node. Its style is the global default, then the shape's own
 * defaults (e.g. no fill for a line), then `options.style`.
 */
export function createShapeNode(
  shape: string,
  geometry: unknown,
  options: NodeOptions & { style?: Partial<Style>; registry?: ShapeRegistry } = {},
): ShapeNode {
  const def = (options.registry ?? shapes).get(shape);
  return {
    kind: "shape",
    id: options.id ?? newNodeId(),
    name: options.name ?? shape,
    parent: null,
    visible: true,
    locked: false,
    transform: { ...identityTransform(), ...options.transform },
    animation: emptyAnimation(),
    shape,
    geometry,
    style: { ...defaultStyle(), ...def.defaultStyle?.(geometry), ...options.style },
  };
}

export function createGroupNode(options: NodeOptions = {}): GroupNode {
  return {
    kind: "group",
    id: options.id ?? newNodeId(),
    name: options.name ?? "Group",
    parent: null,
    visible: true,
    locked: false,
    transform: { ...identityTransform(), ...options.transform },
    animation: emptyAnimation(),
    children: [],
  };
}
