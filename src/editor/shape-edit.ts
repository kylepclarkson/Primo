import { shiftOrigin } from "@/core/geometry/matrix";
import { removeNodes, updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import { collapseSpaces } from "@/core/shapes/text";

/**
 * Give a shape new geometry, as a field edit does (the Inspector, or text
 * typed on the canvas): only if its schema accepts it, with derived values
 * refreshed (text measures itself), and moved as the shape's `editShift`
 * says (text keeps its anchored end and its baseline still). Otherwise the
 * document comes back unchanged.
 */
export function setShapeGeometry(
  doc: PrimoDocument,
  id: NodeId,
  geometry: unknown,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const node = doc.nodes[id];
  if (node?.kind !== "shape" || !registry.has(node.shape)) return doc;
  const def = registry.get(node.shape);
  if (!def.schema.safeParse(geometry).success) return doc;
  const next = def.refresh ? def.refresh(geometry) : geometry;
  const shift = def.editShift?.(node.geometry, next);
  const transform = shift ? shiftOrigin(node.transform, shift) : node.transform;
  return updateNode(doc, id, { geometry: next, transform });
}

/** Set one geometry field of a shape (see `setShapeGeometry`). */
export function setShapeParam(
  doc: PrimoDocument,
  id: NodeId,
  key: string,
  value: unknown,
  registry: ShapeRegistry = shapes,
): PrimoDocument {
  const node = doc.nodes[id];
  if (node?.kind !== "shape") return doc;
  return setShapeGeometry(doc, id, { ...(node.geometry as object), [key]: value }, registry);
}

/** True if typed text would show nothing (SVG drops spaces, tabs and line breaks around it). */
export const isBlankText = (text: string): boolean => collapseSpaces(text) === "";

/**
 * When typing a shape's text ends: text left blank can't be kept, since it
 * would show nothing, so the shape is deleted. Otherwise the document comes
 * back unchanged.
 */
export function removeIfBlank(doc: PrimoDocument, id: NodeId, text: string): PrimoDocument {
  return isBlankText(text) && id in doc.nodes ? removeNodes(doc, [id]) : doc;
}
