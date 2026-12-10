/**
 * Property test: apply a long, seeded, random sequence of tree operations and
 * check after every step that
 * - the document is structurally valid (`assertDocument`),
 * - the previous document was not modified (inputs are deep-frozen, so any
 *   mutation throws, and a JSON copy is compared as a second check),
 * - structural moves (group, ungroup, move, reorder) keep every shape's world pose.
 *
 * Groups only get rotations and uniform scales here, so world poses can be
 * kept exactly (non-uniform group scale under rotation would need skew).
 */
import { describe, expect, it } from "vitest";
import { matricesClose } from "../geometry/matrix";
import { shapes } from "../shapes";
import { deepFreeze, emptyDoc, seededRandom } from "../testing";
import { createShapeNode } from "./defaults";
import { sequentialIds } from "./ids";
import { descendants, worldMatrix } from "./selectors";
import {
  addNode,
  duplicate,
  group,
  moveNode,
  removeNodes,
  shiftZ,
  ungroup,
  updateNode,
} from "./tree";
import type { NodeId, PrimoDocument } from "./types";
import { assertDocument } from "./validate";

const STEPS = 200;

function run(seed: number) {
  const rand = seededRandom(seed);
  const newId = sequentialIds("n");
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
  const ids = (doc: PrimoDocument) => Object.keys(doc.nodes);
  const groups = (doc: PrimoDocument) => ids(doc).filter((id) => doc.nodes[id].kind === "group");
  const shapeIds = (doc: PrimoDocument) => ids(doc).filter((id) => doc.nodes[id].kind === "shape");
  const randomParent = (doc: PrimoDocument): NodeId | null =>
    rand() < 0.4 || groups(doc).length === 0 ? null : pick(groups(doc));

  const ops: Record<string, (doc: PrimoDocument) => PrimoDocument | null> = {
    add(doc) {
      const def = pick(shapes.all());
      const uniform = 0.5 + rand() * 1.5;
      const node = createShapeNode(def.type, def.example(), {
        id: newId(),
        transform: {
          x: rand() * 400,
          y: rand() * 300,
          rotation: rand() * 360 - 180,
          scaleX: uniform,
          scaleY: rand() < 0.5 ? uniform : 0.5 + rand() * 1.5, // shapes may stretch
        },
      });
      return addNode(doc, node, { parent: randomParent(doc), index: Math.floor(rand() * 5) });
    },
    group(doc) {
      const all = ids(doc);
      if (all.length === 0) return null;
      const selection = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => pick(all));
      return group(doc, selection, { id: newId() }).doc;
    },
    ungroup(doc) {
      return groups(doc).length === 0 ? null : ungroup(doc, pick(groups(doc))).doc;
    },
    remove(doc) {
      return ids(doc).length === 0 ? null : removeNodes(doc, [pick(ids(doc))]);
    },
    move(doc) {
      if (ids(doc).length === 0) return null;
      const id = pick(ids(doc));
      const blocked = new Set([id, ...descendants(doc, id)]);
      const targets = [null, ...groups(doc).filter((g) => !blocked.has(g))];
      return moveNode(doc, id, pick(targets), Math.floor(rand() * 6));
    },
    shiftZ(doc) {
      return ids(doc).length === 0 ? null : shiftZ(doc, pick(ids(doc)), Math.floor(rand() * 5) - 2);
    },
    duplicate(doc) {
      return ids(doc).length === 0 ? null : duplicate(doc, [pick(ids(doc))], { newId }).doc;
    },
    transformGroup(doc) {
      if (groups(doc).length === 0) return null;
      const s = 0.5 + rand() * 1.5;
      return updateNode(doc, pick(groups(doc)), {
        transform: {
          x: rand() * 100,
          y: rand() * 100,
          rotation: rand() * 360 - 180,
          scaleX: s,
          scaleY: s,
        },
      });
    },
  };
  const keepsPose = new Set(["group", "ungroup", "move", "shiftZ"]);
  const weighted = ["add", "add", "add", ...Object.keys(ops)];
  const counts: Record<string, number> = {};

  let doc = deepFreeze(emptyDoc());
  for (let step = 0; step < STEPS; step++) {
    const name = pick(weighted);
    const before = JSON.stringify(doc);
    const poses = new Map(shapeIds(doc).map((id) => [id, worldMatrix(doc, id)]));

    const next = ops[name](doc);
    if (next === null) continue;
    counts[name] = (counts[name] ?? 0) + 1;

    expect(JSON.stringify(doc), `step ${step} (${name}) mutated its input`).toBe(before);
    expect(() => assertDocument(next), `step ${step} (${name})`).not.toThrow();
    if (keepsPose.has(name)) {
      for (const [id, m] of poses) {
        expect(
          matricesClose(worldMatrix(next, id), m, 1e-6),
          `step ${step} (${name}): ${id} moved`,
        ).toBe(true);
      }
    }
    doc = next;
  }
  return { doc, counts };
}

describe("random tree operations", () => {
  it.each([1, 7, 2026])("seed %i: every step keeps the document valid", (seed) => {
    const { doc, counts } = run(seed);
    // Make sure the run actually exercised every operation.
    for (const op of [
      "add",
      "group",
      "ungroup",
      "remove",
      "move",
      "shiftZ",
      "duplicate",
      "transformGroup",
    ]) {
      expect(counts[op] ?? 0, op).toBeGreaterThan(0);
    }
    expect(Object.isFrozen(doc)).toBe(true);
  });
});
