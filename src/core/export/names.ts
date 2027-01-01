import type { AnimProp } from "../animation/types";
import { CLASS_PREFIX } from "../brand";
import { isCssSafeId } from "../model/ids";
import type { PaintProp } from "../model/paint";
import { ExportError } from "./errors";

function safe(id: string, what: string): string {
  if (!isCssSafeId(id)) throw new ExportError(`${what} "${id}" is not CSS-safe`);
  return id;
}

/** Class on the exported `<svg>`: `primo-<projectId>`. */
export const rootClassName = (projectId: string): string =>
  `${CLASS_PREFIX}-${safe(projectId, "Project id")}`;

/** Class on an animated node: `primo-<projectId>-<nodeId>`. */
export const nodeClassName = (projectId: string, nodeId: string): string =>
  `${rootClassName(projectId)}-${safe(nodeId, "Node id")}`;

/** `@keyframes` name for one track: `primo-<projectId>-<nodeId>-<prop>`. */
export const keyframesName = (projectId: string, nodeId: string, prop: AnimProp): string =>
  `${nodeClassName(projectId, nodeId)}-${prop}`;

/**
 * Id of a node's gradient fill or stroke: `primo-<projectId>-<nodeId>-fill`
 * (or `-stroke`). Ids are page-wide, so they carry the project too. A solid
 * stroke's `@keyframes` share the name, but ids and keyframe names don't
 * clash, and a gradient stroke has no such keyframes.
 */
export const gradientId = (projectId: string, nodeId: string, prop: PaintProp): string =>
  `${nodeClassName(projectId, nodeId)}-${prop}`;

/** Class on an animated stop of a node's gradient: `primo-<projectId>-<nodeId>-<fill|stroke>-<index>`. */
export const stopClassName = (
  projectId: string,
  nodeId: string,
  prop: PaintProp,
  index: number,
): string => `${gradientId(projectId, nodeId, prop)}-${index}`;
