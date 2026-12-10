import { describe, expect, it } from "vitest";
import { moveNode, updateNode } from "@/core/model/tree";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { dropPlacement, dropZone, layerRows } from "./layers";

/** root: [a, g: [x, y], b] — b paints on top. */
function doc() {
  let d = withShape(emptyDoc(), "a");
  d = withGroup(d, "g");
  d = withShape(d, "x", { parent: "g" });
  d = withShape(d, "y", { parent: "g" });
  return withShape(d, "b");
}

describe("layerRows", () => {
  it("lists the top layer first, with each group's children under it", () => {
    const rows = layerRows(doc(), new Set());
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ["b", 0],
      ["g", 0],
      ["y", 1],
      ["x", 1],
      ["a", 0],
    ]);
    expect(rows[1]).toMatchObject({ isGroup: true, hasChildren: true, collapsed: false });
  });

  it("hides a collapsed group's children", () => {
    const rows = layerRows(doc(), new Set(["g", "a"]));
    expect(rows.map((r) => r.id)).toEqual(["b", "g", "a"]);
    expect(rows[1].collapsed).toBe(true);
    // Collapsing means nothing for shapes or empty groups.
    expect(rows[2].collapsed).toBe(false);
  });

  it("marks rows hidden or locked through a parent", () => {
    const d = updateNode(updateNode(doc(), "g", { visible: false }), "g", { locked: true });
    const y = layerRows(d, new Set()).find((r) => r.id === "y")!;
    expect(y).toMatchObject({ hiddenByParent: true, lockedByParent: true });
    const g = layerRows(d, new Set()).find((r) => r.id === "g")!;
    expect(g).toMatchObject({ hiddenByParent: false, lockedByParent: false });
  });
});

describe("dropZone", () => {
  const shape = { isGroup: false, hasChildren: false, collapsed: false };
  const open = { isGroup: true, hasChildren: true, collapsed: false };
  const shut = { isGroup: true, hasChildren: true, collapsed: true };

  it("splits shape rows in half, and gives group rows an inside band", () => {
    expect(dropZone(0.2, shape)).toBe("above");
    expect(dropZone(0.6, shape)).toBe("below");
    expect(dropZone(0.1, shut)).toBe("above");
    expect(dropZone(0.5, shut)).toBe("inside");
    expect(dropZone(0.9, shut)).toBe("below");
    // Below an open group come its own children, so the lower part means inside.
    expect(dropZone(0.9, open)).toBe("inside");
  });
});

describe("dropPlacement", () => {
  const apply = (zone: "above" | "below" | "inside", dragged: string, target: string) => {
    const d = doc();
    const p = dropPlacement(d, dragged, target, zone);
    return p && moveNode(d, dragged, p.parent, p.index);
  };
  const childrenOf = (d: ReturnType<typeof doc>, id: string) => {
    const n = d.nodes[id];
    return n.kind === "group" ? n.children : [];
  };

  it("reorders within a list: above paints over the target, below under it", () => {
    expect(apply("above", "a", "b")!.root).toEqual(["g", "b", "a"]);
    expect(apply("below", "b", "a")!.root).toEqual(["b", "a", "g"]);
    expect(apply("below", "a", "g")!.root).toEqual(["a", "g", "b"]);
    expect(apply("above", "a", "g")!.root).toEqual(["g", "a", "b"]);
  });

  it("moves into a group (on top of its children) and back out", () => {
    const into = apply("inside", "a", "g")!;
    expect(childrenOf(into, "g")).toEqual(["x", "y", "a"]);
    const besideChild = apply("below", "b", "x")!;
    expect(childrenOf(besideChild, "g")).toEqual(["b", "x", "y"]);
    const out = apply("above", "y", "b")!;
    expect(out.root).toEqual(["a", "g", "b", "y"]);
    expect(childrenOf(out, "g")).toEqual(["x"]);
  });

  it("refuses drops onto itself, into its own children, or inside a shape", () => {
    const d = doc();
    expect(dropPlacement(d, "g", "g", "above")).toBeNull();
    expect(dropPlacement(d, "g", "x", "below")).toBeNull();
    expect(dropPlacement(d, "a", "b", "inside")).toBeNull();
    expect(dropPlacement(d, "missing", "b", "above")).toBeNull();
  });
});
