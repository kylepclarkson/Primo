import type { AnimProp } from "../animation/types";
import { CLASS_PREFIX } from "../brand";
import { isCssSafeId } from "../model/ids";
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

/** Id of a node's gradient fill: `primo-<projectId>-<nodeId>-fill`. Ids are page-wide, so they carry the project too. */
export const fillGradientId = (projectId: string, nodeId: string): string =>
  `${nodeClassName(projectId, nodeId)}-fill`;

/** Class on an animated stop of a node's gradient fill: `primo-<projectId>-<nodeId>-fill-<index>`. */
export const fillStopClassName = (projectId: string, nodeId: string, index: number): string =>
  `${fillGradientId(projectId, nodeId)}-${index}`;
