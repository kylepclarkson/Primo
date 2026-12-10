/**
 * Test helpers for `src/core`. Not imported by application code.
 */
import { createDocument, createGroupNode, createShapeNode } from "./model/defaults";
import { addNode } from "./model/tree";
import type { NodeId, PrimoDocument, Transform } from "./model/types";
import { shapes } from "./shapes";

/** Small, fast, seeded PRNG (mulberry32). Returns floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Recursively freeze an object so any mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

export const emptyDoc = (): PrimoDocument => createDocument({ projectId: "test01", name: "Test" });

/** Add a shape (the shape's example geometry) and return the new document. */
export function withShape(
  doc: PrimoDocument,
  id: NodeId,
  options: { shape?: string; parent?: NodeId | null; transform?: Partial<Transform> } = {},
): PrimoDocument {
  const type = options.shape ?? "rect";
  const node = createShapeNode(type, shapes.get(type).example(), {
    id,
    transform: options.transform,
  });
  return addNode(doc, node, { parent: options.parent ?? null });
}

/** Add an empty group and return the new document. */
export function withGroup(
  doc: PrimoDocument,
  id: NodeId,
  options: { parent?: NodeId | null; transform?: Partial<Transform> } = {},
): PrimoDocument {
  return addNode(doc, createGroupNode({ id, transform: options.transform }), {
    parent: options.parent ?? null,
  });
}
