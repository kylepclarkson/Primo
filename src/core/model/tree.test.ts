import { describe, expect, it } from "vitest";
import { matricesClose, type Mat2D } from "../geometry/matrix";
import { deepFreeze, emptyDoc, withGroup, withShape } from "../testing";
import {
  createDocument,
  createGroupNode,
  createShapeNode,
  isBlankDocument,
  NAME_MAX,
} from "./defaults";
import { isCssSafeId, newNodeId, newProjectId, sequentialIds } from "./ids";
import { ancestors, boundsIn, drawOrder, placementOf, worldMatrix } from "./selectors";
import {
  addNode,
  copyNodes,
  duplicate,
  group,
  moveNode,
  pasteNodes,
  removeNodes,
  reorder,
  shiftZ,
  TreeError,
  ungroup,
  updateNode,
} from "./tree";
import type { NodeId, PrimoDocument } from "./types";
import { assertDocument, validateDocument } from "./validate";

/** Three shapes at the top level: a (bottom), b, c (top). */
function threeShapes(): PrimoDocument {
  let doc = emptyDoc();
  doc = withShape(doc, "a", { transform: { x: 50, y: 50 } });
  doc = withShape(doc, "b", { shape: "star", transform: { x: 150, y: 80, rotation: 20 } });
  doc = withShape(doc, "c", { shape: "ellipse", transform: { x: 250, y: 120, scaleX: 2 } });
  return deepFreeze(doc);
}

/**
 * Groups nested three deep, each rotated and uniformly scaled:
 * root: [g1: [s1, g2: [s2, g3: [s3]]], s4]
 */
function nested(): PrimoDocument {
  let doc = emptyDoc();
  doc = withGroup(doc, "g1", { transform: { x: 100, y: 60, rotation: 30, scaleX: 2, scaleY: 2 } });
  doc = withShape(doc, "s1", { parent: "g1", transform: { x: 10, y: 0 } });
  doc = withGroup(doc, "g2", {
    parent: "g1",
    transform: { x: -20, y: 15, rotation: -45, scaleX: 0.5, scaleY: 0.5 },
  });
  doc = withShape(doc, "s2", {
    parent: "g2",
    shape: "triangle",
    transform: { x: 5, y: 5, scaleY: 3 },
  });
  doc = withGroup(doc, "g3", {
    parent: "g2",
    transform: { x: 30, y: -10, rotation: 90, scaleX: 1.5, scaleY: 1.5 },
  });
  doc = withShape(doc, "s3", { parent: "g3", shape: "cylinder", transform: { rotation: 12 } });
  doc = withShape(doc, "s4", { transform: { x: 300, y: 200 } });
  return deepFreeze(doc);
}

const worldOf = (doc: PrimoDocument, ids: NodeId[]) =>
  new Map<NodeId, Mat2D>(ids.map((id) => [id, worldMatrix(doc, id)]));

function expectSameWorld(doc: PrimoDocument, before: Map<NodeId, Mat2D>) {
  for (const [id, m] of before) {
    expect(matricesClose(worldMatrix(doc, id), m, 1e-6), `world pose of ${id}`).toBe(true);
  }
}

describe("ids", () => {
  it("generates CSS-safe ids", () => {
    for (let i = 0; i < 100; i++) {
      expect(isCssSafeId(newNodeId())).toBe(true);
      expect(newNodeId()).toHaveLength(8);
      expect(newProjectId()).toHaveLength(6);
    }
  });

  it("rejects anything that could break out of a class name", () => {
    for (const bad of ["", "A1", "a-b", "a b", "a}", "</style>", 1, null, "x".repeat(33)]) {
      expect(isCssSafeId(bad), String(bad)).toBe(false);
    }
  });

  it("sequentialIds is deterministic", () => {
    const next = sequentialIds("k");
    expect([next(), next(), next()]).toEqual(["k0", "k1", "k2"]);
  });
});

describe("createShapeNode", () => {
  it("applies the shape's own default style, then explicit overrides", () => {
    const lineNode = createShapeNode("line", { dx: 10, dy: 0 });
    expect(lineNode.style.fill).toBe("none");
    expect(lineNode.style.strokeWidth).toBe(4);
    const openPath = createShapeNode("path", {
      subpaths: [
        {
          nodes: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          closed: false,
        },
      ],
      fillRule: "nonzero",
    });
    expect(openPath.style.fill).toBe("none");
    expect(createShapeNode("rect", {}, { style: { fill: "red" } }).style.fill).toBe("red");
    expect(() => createShapeNode("hexagon", {})).toThrow(/Unknown shape type/);
  });
});

describe("addNode", () => {
  it("adds to the top of the top level by default", () => {
    const doc = threeShapes();
    expect(doc.root).toEqual(["a", "b", "c"]);
    assertDocument(doc);
  });

  it("adds at an index inside a group", () => {
    const doc = withShape(withShape(withGroup(threeShapes(), "g"), "x", { parent: "g" }), "y", {
      parent: "g",
    });
    const next = addNode(
      doc,
      createShapeNode("rect", { width: 1, height: 1, rx: 0 }, { id: "z" }),
      {
        parent: "g",
        index: 1,
      },
    );
    expect(next.nodes.g.kind === "group" && next.nodes.g.children).toEqual(["x", "z", "y"]);
    expect(next.nodes.z.parent).toBe("g");
    assertDocument(next);
  });

  it("rejects duplicates, non-empty groups and unknown parents", () => {
    const doc = threeShapes();
    expect(() => withShape(doc, "a")).toThrow(TreeError);
    const full = { ...createGroupNode({ id: "g" }), children: ["a"] };
    expect(() => addNode(doc, full)).toThrow(/empty/);
    expect(() => withShape(doc, "x", { parent: "missing" })).toThrow(/Unknown node/);
    expect(() => withShape(doc, "x", { parent: "a" })).toThrow(/not a group/);
  });
});

describe("removeNodes", () => {
  it("removes a group and everything inside it", () => {
    const next = removeNodes(nested(), ["g2"]);
    expect(Object.keys(next.nodes).sort()).toEqual(["g1", "s1", "s4"]);
    assertDocument(next);
  });

  it("ignores unknown ids and returns the same document if nothing changes", () => {
    const doc = threeShapes();
    expect(removeNodes(doc, ["nope"])).toBe(doc);
    expect(removeNodes(doc, ["a", "nope"]).root).toEqual(["b", "c"]);
  });

  it("handles a node listed together with its ancestor", () => {
    const next = removeNodes(nested(), ["s3", "g1"]);
    expect(Object.keys(next.nodes)).toEqual(["s4"]);
    assertDocument(next);
  });
});

describe("updateNode", () => {
  it("patches fields and merges style", () => {
    const next = updateNode(threeShapes(), "a", { name: "Box", style: { fill: "red" } });
    const a = next.nodes.a;
    expect(a.name).toBe("Box");
    expect(a.kind === "shape" && a.style).toMatchObject({ fill: "red", strokeWidth: 2 });
  });

  it("replaces geometry", () => {
    const next = updateNode(threeShapes(), "a", { geometry: { width: 5, height: 5, rx: 1 } });
    expect(next.nodes.a.kind === "shape" && next.nodes.a.geometry).toEqual({
      width: 5,
      height: 5,
      rx: 1,
    });
  });

  it("ignores keys set to undefined instead of blanking required fields", () => {
    const next = updateNode(threeShapes(), "a", { name: undefined, style: { fill: undefined } });
    expect(next.nodes.a.name).toBe("rect");
    expect(next.nodes.a.kind === "shape" && next.nodes.a.style.fill).toBe("#6366f1");
  });

  it("refuses paint tracks on a group", () => {
    const doc = nested();
    const animation = {
      timing: doc.nodes.g1.animation.timing,
      tracks: [{ prop: "fill" as const, keyframes: [] }],
    };
    expect(() => updateNode(doc, "g1", { animation })).toThrow(/can't animate "fill"/);
    expect(() => updateNode(doc, "s1", { animation })).not.toThrow();
  });

  it("refuses geometry or style on a group", () => {
    expect(() => updateNode(nested(), "g1", { style: { fill: "red" } })).toThrow(/Groups/);
  });
});

describe("moveNode, reorder and shiftZ", () => {
  it("reparents while keeping the world pose", () => {
    const doc = nested();
    const before = worldOf(doc, ["s3", "s1"]);
    let next = moveNode(doc, "s3", null, 0);
    expect(next.root[0]).toBe("s3");
    expectSameWorld(next, before);
    next = moveNode(next, "s1", "g3", 0);
    expectSameWorld(next, before);
    assertDocument(next);
  });

  it("refuses to move a group into itself or its descendants", () => {
    expect(() => moveNode(nested(), "g1", "g1", 0)).toThrow(/into itself/);
    expect(() => moveNode(nested(), "g1", "g3", 0)).toThrow(/into itself/);
  });

  it("throws a TreeError when the target group is scaled to zero", () => {
    const doc = updateNode(nested(), "g3", {
      transform: { x: 0, y: 0, rotation: 0, scaleX: 0, scaleY: 1 },
    });
    expect(() => moveNode(doc, "s4", "g3", 0)).toThrow(TreeError);
    expect(() => moveNode(doc, "s4", "g3", 0)).toThrow(/scaled to zero/);
    expect(() => group(doc, ["s3"])).toThrow(TreeError);
  });

  it("keeps the transform untouched when the parent doesn't change", () => {
    const doc = threeShapes();
    const next = reorder(doc, "a", 2);
    expect(next.root).toEqual(["b", "c", "a"]);
    expect(next.nodes.a.transform).toBe(doc.nodes.a.transform);
  });

  it("shiftZ moves one step and clamps at the ends", () => {
    const doc = threeShapes();
    expect(shiftZ(doc, "a", 1).root).toEqual(["b", "a", "c"]);
    expect(shiftZ(doc, "c", 1)).toBe(doc);
    expect(shiftZ(doc, "c", -10).root).toEqual(["c", "a", "b"]);
  });
});

describe("group", () => {
  it("groups siblings in place, keeping order and world pose", () => {
    const doc = threeShapes();
    const before = worldOf(doc, ["a", "b", "c"]);
    const { doc: next, groupId } = group(doc, ["c", "a"], { id: "g" });
    expect(groupId).toBe("g");
    // The group takes the topmost member's slot; b stays below it.
    expect(next.root).toEqual(["b", "g"]);
    expect(next.nodes.g.kind === "group" && next.nodes.g.children).toEqual(["a", "c"]);
    expectSameWorld(next, before);
    assertDocument(next);
  });

  it("centers the group on the selection's bounds", () => {
    const doc = threeShapes();
    const { doc: next } = group(doc, ["a", "c"], { id: "g" });
    const bounds = boundsIn(doc, "a")!;
    const boundsC = boundsIn(doc, "c")!;
    const minX = Math.min(bounds.x, boundsC.x);
    const maxX = Math.max(bounds.x + bounds.width, boundsC.x + boundsC.width);
    expect(next.nodes.g.transform.x).toBeCloseTo((minX + maxX) / 2, 9);
    expect(next.nodes.g.transform.rotation).toBe(0);
  });

  it("groups nodes from different groups into the topmost one's parent", () => {
    const doc = nested();
    const before = worldOf(doc, ["s1", "s2", "s3", "s4"]);
    const { doc: next } = group(doc, ["s3", "s1"], { id: "g" });
    // s3 is painted after s1, so the group goes where s3 was: inside g3.
    expect(next.nodes.g.parent).toBe("g3");
    expect(next.nodes.g.kind === "group" && next.nodes.g.children).toEqual(["s1", "s3"]);
    expectSameWorld(next, before);
    assertDocument(next);
  });

  it("only takes the outermost node when a node and its ancestor are both selected", () => {
    const { doc: next } = group(nested(), ["s2", "g2"], { id: "g" });
    expect(next.nodes.g.kind === "group" && next.nodes.g.children).toEqual(["g2"]);
    assertDocument(next);
  });

  it("rejects empty selections and taken ids", () => {
    expect(() => group(threeShapes(), [])).toThrow(/Nothing to group/);
    expect(() => group(threeShapes(), ["missing"])).toThrow(/Nothing to group/);
    expect(() => group(threeShapes(), ["a"], { id: "b" })).toThrow(/already exists/);
  });
});

describe("ungroup", () => {
  it("puts children in the group's place, in order, keeping world pose", () => {
    const doc = nested();
    const before = worldOf(doc, ["s1", "s2", "s3", "g2", "g3"]);
    const { doc: next, childIds } = ungroup(doc, "g1");
    expect(childIds).toEqual(["s1", "g2"]);
    expect(next.root).toEqual(["s1", "g2", "s4"]);
    expect(next.nodes.g1).toBeUndefined();
    expectSameWorld(next, before);
    assertDocument(next);
  });

  it("passes a hidden or locked group's state on to its children", () => {
    let doc = updateNode(nested(), "g1", { visible: false, locked: true });
    doc = updateNode(doc, "g2", { visible: true });
    const next = ungroup(doc, "g1").doc;
    for (const id of ["s1", "g2"]) {
      expect(next.nodes[id].visible, id).toBe(false);
      expect(next.nodes[id].locked, id).toBe(true);
    }
    // A visible, unlocked group leaves its children's flags alone.
    const hiddenChild = updateNode(nested(), "s1", { visible: false });
    expect(ungroup(hiddenChild, "g1").doc.nodes.s1.visible).toBe(false);
    expect(ungroup(hiddenChild, "g1").doc.nodes.g2.visible).toBe(true);
  });

  it("works on deeply nested rotated and scaled groups", () => {
    const doc = nested();
    const before = worldOf(doc, ["s3"]);
    const next = ungroup(ungroup(ungroup(doc, "g3").doc, "g2").doc, "g1").doc;
    expect(ancestors(next, "s3")).toEqual([]);
    expectSameWorld(next, before);
    assertDocument(next);
  });

  it("is the inverse of group for world poses", () => {
    const doc = threeShapes();
    const before = worldOf(doc, ["a", "b", "c"]);
    const { doc: grouped, groupId } = group(doc, ["a", "b", "c"]);
    const back = ungroup(grouped, groupId).doc;
    expect(back.root).toEqual(["a", "b", "c"]);
    expectSameWorld(back, before);
  });
});

describe("duplicate", () => {
  it("copies with new ids directly above each original", () => {
    const doc = threeShapes();
    const { doc: next, ids } = duplicate(doc, ["a", "c"], { newId: sequentialIds("d") });
    expect(ids).toEqual(["d0", "d1"]);
    expect(next.root).toEqual(["a", "d0", "b", "c", "d1"]);
    expect(next.nodes.d0.name).toBe("rect copy");
    expect(next.nodes.d0.transform.x).toBe(doc.nodes.a.transform.x + 10);
    assertDocument(next);
  });

  it("copies groups with everything inside them", () => {
    const doc = nested();
    const { doc: next, ids } = duplicate(doc, ["g2"], {
      newId: sequentialIds("d"),
      offset: { x: 0, y: 0 },
    });
    const copy = next.nodes[ids[0]];
    expect(copy.kind === "group" && copy.children).toHaveLength(2);
    expect(Object.keys(next.nodes)).toHaveLength(Object.keys(doc.nodes).length + 4);
    // With no offset, the copy lands exactly on the original.
    const leafCopy = drawOrder(next).find(
      (id) =>
        id.startsWith("d") &&
        next.nodes[id].kind === "shape" &&
        next.nodes[id].shape === "cylinder",
    )!;
    expect(matricesClose(worldMatrix(next, leafCopy), worldMatrix(doc, "s3"))).toBe(true);
    assertDocument(next);
  });

  it("gives keyframes new ids", () => {
    let doc = threeShapes();
    doc = updateNode(doc, "a", {
      animation: {
        timing: doc.nodes.a.animation.timing,
        tracks: [{ prop: "rotate", keyframes: [{ id: "k1", offset: 0, value: 0 }] }],
      },
    });
    const { doc: next, ids } = duplicate(doc, ["a"], { newId: sequentialIds("d") });
    expect(next.nodes[ids[0]].animation.tracks[0].keyframes[0].id).not.toBe("k1");
    expect(next.nodes.a.animation.tracks[0].keyframes[0].id).toBe("k1");
  });
});

describe("copyNodes and pasteNodes", () => {
  /** World matrices of every shape in paint order, to compare where things are drawn. */
  const shapePoses = (doc: PrimoDocument, ids: readonly NodeId[]) =>
    ids
      .flatMap((id) => [id, ...drawOrder(doc).filter((d) => ancestors(doc, d).includes(id))])
      .filter((id) => doc.nodes[id].kind === "shape")
      .map((id) => worldMatrix(doc, id));

  const samePoses = (a: Mat2D[], b: Mat2D[]) =>
    a.length === b.length && a.every((m, i) => matricesClose(m, b[i]));

  it("copies the top-level selection in paint order, as a valid document of its own", () => {
    const doc = nested();
    const clip = copyNodes(doc, ["s4", "s2", "g2", "ghost"])!;
    expect(clip.root).toEqual(["g2", "s4"]);
    expect(Object.keys(clip.nodes).sort()).toEqual(["g2", "g3", "s2", "s3", "s4"]);
    expect(clip.nodes.g2.parent).toBeNull();
    assertDocument(clip);
    expect(copyNodes(doc, ["ghost"])).toBeNull();
  });

  it("bakes the groups above a copied node into it, so it keeps its place", () => {
    const doc = nested();
    const clip = copyNodes(doc, ["g2"])!;
    expect(samePoses(shapePoses(clip, ["g2"]), shapePoses(doc, ["g2"]))).toBe(true);
  });

  it("pastes with new ids for nodes and keyframes, keeping geometry, style and animation", () => {
    let doc = threeShapes();
    doc = updateNode(doc, "b", {
      style: { fill: "#ff0000", strokeWidth: 3 },
      animation: {
        timing: doc.nodes.b.animation.timing,
        tracks: [{ prop: "rotate", keyframes: [{ id: "k1", offset: 0, value: 45 }] }],
      },
    });
    const clip = copyNodes(doc, ["b"])!;
    const { doc: next, ids } = pasteNodes(doc, clip, { newId: sequentialIds("p") });
    expect(ids).toEqual(["p0"]);
    expect(next.root).toEqual(["a", "b", "c", "p0"]);
    const { animation, ...rest } = next.nodes.p0;
    const { animation: original, ...expected } = doc.nodes.b;
    expect(rest).toEqual({ ...expected, id: "p0" });
    expect(animation).toEqual({
      ...original,
      tracks: [{ prop: "rotate", keyframes: [{ id: "p1", offset: 0, value: 45 }] }],
    });
    expect(original.tracks[0].keyframes[0].id).toBe("k1");
    assertDocument(next);
  });

  it("pastes twice without clashing", () => {
    const doc = threeShapes();
    const clip = copyNodes(doc, ["a", "b"])!;
    const once = pasteNodes(doc, clip);
    const twice = pasteNodes(once.doc, clip);
    expect(new Set([...once.ids, ...twice.ids, ...doc.root]).size).toBe(7);
    assertDocument(twice.doc);
  });

  it("pastes into a transformed group at an index, keeping the place on the artboard", () => {
    const doc = nested();
    const clip = copyNodes(doc, ["s4", "g3"])!;
    const { doc: next, ids } = pasteNodes(doc, clip, {
      parent: "g2",
      index: 1,
      newId: sequentialIds("p"),
    });
    const g2 = next.nodes.g2;
    expect(g2.kind === "group" && g2.children).toEqual(["s2", ids[0], ids[1], "g3"]);
    expect(samePoses(shapePoses(next, ids), shapePoses(doc, ["g3", "s4"]))).toBe(true);
    assertDocument(next);
  });

  it("moves pasted nodes by an offset on the artboard", () => {
    const doc = nested();
    const clip = copyNodes(doc, ["s1"])!;
    const { doc: next, ids } = pasteNodes(doc, clip, { parent: "g1", offset: { x: 10, y: -5 } });
    const before = worldMatrix(doc, "s1");
    const after = worldMatrix(next, ids[0]);
    expect(after.e - before.e).toBeCloseTo(10);
    expect(after.f - before.f).toBeCloseTo(-5);
  });

  it("carries translate keyframes between spaces, so the motion on the artboard is the same", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { rotation: 90, scaleX: 2, scaleY: 2 } });
    doc = withShape(doc, "s", { parent: "g" });
    doc = updateNode(doc, "s", {
      animation: {
        timing: doc.nodes.s.animation.timing,
        tracks: [
          { prop: "translate", keyframes: [{ id: "k1", offset: 1, value: { x: 50, y: 0 } }] },
          { prop: "rotate", keyframes: [{ id: "k2", offset: 1, value: 45 }] },
        ],
      },
    });
    const valueOf = (d: PrimoDocument, id: NodeId, track: number) =>
      d.nodes[id].animation.tracks[track].keyframes[0].value;
    // 50 along the group's x is 100 down the artboard.
    const clip = copyNodes(doc, ["s"])!;
    const moved = valueOf(clip, "s", 0) as { x: number; y: number };
    expect(moved.x).toBeCloseTo(0);
    expect(moved.y).toBeCloseTo(100);
    expect(valueOf(clip, "s", 1)).toBe(45);
    expect(valueOf(doc, "s", 0)).toEqual({ x: 50, y: 0 });
    // Pasted back into the group, it is 50 along the group's x again.
    const { doc: next, ids } = pasteNodes(doc, clip, { parent: "g" });
    const back = valueOf(next, ids[0], 0) as { x: number; y: number };
    expect(back.x).toBeCloseTo(50);
    expect(back.y).toBeCloseTo(0);
  });

  it("passes a hidden or locked group's state on to the nodes copied out of it", () => {
    let doc = withGroup(emptyDoc(), "outer");
    doc = withGroup(doc, "inner", { parent: "outer" });
    doc = withShape(doc, "s", { parent: "inner" });
    doc = updateNode(updateNode(doc, "outer", { visible: false }), "inner", { locked: true });
    doc = withShape(doc, "t");
    const clip = copyNodes(doc, ["s", "t"])!;
    expect(clip.nodes.s).toMatchObject({ visible: false, locked: true });
    expect(clip.nodes.t).toMatchObject({ visible: true, locked: false });
    expect(doc.nodes.s).toMatchObject({ visible: true, locked: false });
  });

  it("refuses a parent that isn't a group, or a group scaled to zero", () => {
    const doc = nested();
    const clip = copyNodes(doc, ["s4"])!;
    expect(() => pasteNodes(doc, clip, { parent: "s1" })).toThrow(TreeError);
    const flat = updateNode(doc, "g1", { transform: { ...doc.nodes.g1.transform, scaleX: 0 } });
    expect(() => pasteNodes(flat, clip, { parent: "g1" })).toThrow(/scaled to zero/);
  });
});

describe("selectors", () => {
  it("placementOf, ancestors and drawOrder", () => {
    const doc = nested();
    expect(placementOf(doc, "g2")).toEqual({ parent: "g1", index: 1 });
    expect(ancestors(doc, "s3")).toEqual(["g3", "g2", "g1"]);
    expect(drawOrder(doc)).toEqual(["g1", "s1", "g2", "s2", "g3", "s3", "s4"]);
  });

  it("an empty group has no bounds", () => {
    expect(boundsIn(withGroup(emptyDoc(), "g"), "g")).toBeNull();
  });
});

describe("validateDocument", () => {
  it("accepts valid documents", () => {
    expect(validateDocument(nested())).toEqual([]);
  });

  it("reports structural problems", () => {
    const doc = structuredClone(nested());
    doc.root.push("ghost", "s4");
    doc.nodes.s1.parent = null;
    doc.nodes["bad id"] = { ...doc.nodes.s4, id: "bad id" };
    doc.projectId = "NOPE";
    const problems = validateDocument(doc).join("\n");
    expect(problems).toMatch(/missing node "ghost"/);
    expect(problems).toMatch(/"s4" is listed more than once/);
    expect(problems).toMatch(/"s1" has parent null/);
    expect(problems).toMatch(/"bad id" is not CSS-safe/);
    expect(problems).toMatch(/not reachable/);
    expect(problems).toMatch(/projectId/);
    expect(() => assertDocument(doc)).toThrow(/Invalid document/);
  });

  it("reports cycles and mismatched keys", () => {
    const doc = structuredClone(nested());
    const g3 = doc.nodes.g3;
    if (g3.kind === "group") g3.children.push("g1");
    doc.nodes.s4 = { ...doc.nodes.s4, id: "other" };
    const problems = validateDocument(doc).join("\n");
    expect(problems).toMatch(/Cycle through "g1"/);
    expect(problems).toMatch(/stored under "s4" has id "other"/);
  });

  it("rejects paint tracks on groups", () => {
    const doc = structuredClone(nested());
    doc.nodes.g1.animation.tracks = [{ prop: "stroke", keyframes: [] }];
    expect(validateDocument(doc).join("\n")).toMatch(/groups can't animate "stroke"/);
  });

  it("checks animation tracks", () => {
    const doc = structuredClone(threeShapes());
    doc.nodes.a.animation.tracks = [
      {
        prop: "rotate",
        keyframes: [
          { id: "k1", offset: 0.5, value: 0 },
          { id: "k2", offset: 0.2, value: 1 },
        ],
      },
      { prop: "rotate", keyframes: [{ id: "k3", offset: 2, value: 0 }] },
    ];
    const problems = validateDocument(doc).join("\n");
    expect(problems).toMatch(/not sorted/);
    expect(problems).toMatch(/more than one "rotate"/);
    expect(problems).toMatch(/outside \[0, 1\]/);
  });
});

describe("names stay within the limit", () => {
  it("duplicating a long-named node keeps the name at most NAME_MAX characters", () => {
    let doc = updateNode(withShape(emptyDoc(), "a"), "a", { name: "x".repeat(NAME_MAX - 2) });
    const result = duplicate(doc, ["a"]);
    doc = result.doc;
    expect(doc.nodes[result.ids[0]].name).toHaveLength(NAME_MAX);
  });

  it("isBlankDocument is true only for an untouched new document", () => {
    const doc = emptyDoc();
    expect(isBlankDocument(createDocument({ projectId: "abc" }))).toBe(true);
    expect(isBlankDocument({ ...createDocument(), name: "Logo" })).toBe(false);
    expect(isBlankDocument(withShape(createDocument(), "a"))).toBe(false);
    expect(isBlankDocument({ ...doc, artboard: { ...doc.artboard, width: 1920 } })).toBe(false);
  });
});
