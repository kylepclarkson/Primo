import { describe, expect, it, vi } from "vitest";
import { apply } from "@/core/geometry/matrix";
import type { Vec2 } from "@/core/geometry/vec";
import { createShapeNode } from "@/core/model/defaults";
import { sequentialIds } from "@/core/model/ids";
import { worldMatrix } from "@/core/model/selectors";
import { addNode, updateNode } from "@/core/model/tree";
import type { PrimoDocument, ShapeNode } from "@/core/model/types";
import { cubicAt } from "@/core/geometry/bezier";
import { isSmooth, segmentAt } from "@/core/geometry/path-data";
import { path, type PathGeometry } from "@/core/shapes/path";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { PATH_EDIT_TOOL, PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
import { createTools, createToolContext, pointerDown, type ToolPointerEvent } from ".";
import { constrain45 } from "./pen";
import { entersPathEdit, moveVertex, removeVertex, setPathClosed, splitSegment } from "./path-edit";

function harness(initial = emptyDoc(), grid = { size: 10, snap: true }) {
  const stores = createEditorStores({ ...initial, grid });
  const ctx = createToolContext(stores, { newId: sequentialIds("new") });
  const tools = createTools();
  const ev = (x: number, y: number, mods: Partial<ToolPointerEvent> = {}): ToolPointerEvent => ({
    point: { x, y },
    shift: false,
    alt: false,
    hit: null,
    ...mods,
  });
  /** The tool the canvas would use now. */
  const active = () => tools.get(stores.ui.getState().tool)!;
  /** A pointer down, as the canvas sends it; returns the tool that owns the gesture. */
  const down = (x: number, y: number, mods: Partial<ToolPointerEvent> = {}) =>
    pointerDown(tools, ev(x, y, mods), ctx);
  const click = (x: number, y: number, mods: Partial<ToolPointerEvent> = {}) => {
    const tool = down(x, y, mods);
    tool.onPointerUp(ev(x, y, mods), ctx);
  };
  const drag = (from: Vec2, to: Vec2, mods: Partial<ToolPointerEvent> = {}) => {
    const tool = down(from.x, from.y, mods);
    tool.onPointerMove(ev((from.x + to.x) / 2, (from.y + to.y) / 2), ctx);
    tool.onPointerMove(ev(to.x, to.y), ctx);
    tool.onPointerUp(ev(to.x, to.y), ctx);
  };
  const key = (k: string) => active().onKey?.(k, ctx) ?? false;
  const doc = () => stores.documents.getState().doc;
  return {
    stores,
    ctx,
    ev,
    down,
    click,
    drag,
    key,
    active,
    doc,
    ui: () => stores.ui.getState(),
    undoSteps: () => stores.documents.temporal.getState().pastStates.length,
    /** Every anchor of path `id`, in artboard space. */
    worldPoints: (id: string) => worldPointsOf(doc(), id),
  };
}

function worldPointsOf(doc: PrimoDocument, id: string): Vec2[] {
  const node = doc.nodes[id] as ShapeNode;
  const m = worldMatrix(doc, id);
  return (node.geometry as PathGeometry).subpaths.flatMap((s) => s.nodes.map((n) => apply(m, n)));
}

const expectPoints = (actual: Vec2[], expected: Vec2[]) => {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((p, i) => {
    expect(p.x, `x of point ${i}`).toBeCloseTo(expected[i].x, 6);
    expect(p.y, `y of point ${i}`).toBeCloseTo(expected[i].y, 6);
  });
};

const pathNode = (doc: PrimoDocument, id: string) => doc.nodes[id] as ShapeNode;
/** A point of path "p", from its local frame to artboard space. */
const vertexOf = (doc: PrimoDocument, p: Vec2) => apply(worldMatrix(doc, "p"), p);
const geometry = (doc: PrimoDocument, id: string) => pathNode(doc, id).geometry as PathGeometry;

describe("pen tool", () => {
  const start = () => {
    const h = harness();
    h.ui().setTool(PEN_TOOL);
    return h;
  };

  it("clicking the first point again closes the path, centered on its bounds", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    h.click(160, 180);
    expect(h.doc().root).toEqual([]);
    h.click(102, 98); // within the close radius of (100, 100)
    const [id] = h.doc().root;
    const node = pathNode(h.doc(), id);
    expect(node.shape).toBe("path");
    expect(node.name).toBe("Custom shape");
    expect(node.transform).toMatchObject({ x: 150, y: 140 });
    expect(geometry(h.doc(), id).subpaths[0].closed).toBe(true);
    expectPoints(h.worldPoints(id), [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 160, y: 180 },
    ]);
    expect(node.style.fill).not.toBe("none");
    expect(h.ui().selection).toEqual([id]);
    expect(h.ui().tool).toBe(SELECT_TOOL);
    expect(h.ui().pen).toBeNull();
    expect(h.undoSteps()).toBe(1);
  });

  it("snaps points to the grid, and Alt turns snapping off", () => {
    const h = start();
    h.click(101, 99);
    h.click(147, 152, { alt: true });
    expect(h.ui().pen?.points).toEqual([
      { x: 100, y: 100 },
      { x: 147, y: 152 },
    ]);
  });

  it("a double-click finishes an open line, ignoring the double-click's repeated point", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    h.click(200, 200);
    h.click(200, 200); // the double-click's second press
    h.active().onDoubleClick!(h.ev(200, 200), h.ctx);
    const [id] = h.doc().root;
    const g = geometry(h.doc(), id);
    expect(g.subpaths[0].closed).toBe(false);
    expectPoints(h.worldPoints(id), [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
    ]);
    expect(pathNode(h.doc(), id).style.fill).toBe("none");
  });

  it.each([
    ["a shaky hand (no snapping)", [200, 200, true], [203, 201, true], { x: 200, y: 200 }],
    ["clicks either side of a grid line", [200, 214, false], [200, 216, false], { x: 200, y: 210 }],
  ] as const)(
    "a double-click drops the point its second press added a little off the first (%s)",
    (_, [x1, y1, alt1], [x2, y2, alt2], end) => {
      const h = start();
      h.click(100, 100);
      h.click(x1, y1, { alt: alt1 });
      h.click(x2, y2, { alt: alt2 });
      expect(h.ui().pen?.points).toHaveLength(3);
      h.active().onDoubleClick!(h.ev(x2, y2), h.ctx);
      const [id] = h.doc().root;
      expectPoints(h.worldPoints(id), [{ x: 100, y: 100 }, end]);
    },
  );

  it("two quick clicks far apart are two points, even if the browser calls them a double-click", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    h.click(300, 100);
    h.active().onDoubleClick!(h.ev(300, 100), h.ctx);
    expect(h.worldPoints(h.doc().root[0])).toHaveLength(3);
  });

  it("a double-click after a single point adds nothing", () => {
    const h = start();
    h.click(100, 100);
    h.active().onDoubleClick!(h.ev(100, 100), h.ctx);
    expect(h.doc().root).toEqual([]);
    expect(h.ui().pen?.points).toHaveLength(1);
  });

  it("Enter closes a path of 3 or more points, and finishes 2 as an open line", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    h.click(200, 200);
    expect(h.key("Enter")).toBe(true);
    expect(geometry(h.doc(), h.doc().root[0]).subpaths[0].closed).toBe(true);

    h.ui().setTool(PEN_TOOL);
    h.click(0, 0);
    h.click(50, 0);
    h.key("Enter");
    expect(geometry(h.doc(), h.doc().root[1]).subpaths[0].closed).toBe(false);
  });

  it("Esc discards the path without touching the document or history", () => {
    const h = start();
    const before = h.doc();
    h.click(100, 100);
    h.click(200, 100);
    expect(h.key("Escape")).toBe(true);
    expect(h.doc()).toBe(before);
    expect(h.undoSteps()).toBe(0);
    expect(h.ui().pen).toBeNull();
    expect(h.ui().tool).toBe(PEN_TOOL);
    // With nothing drawn, Esc is left to the editor (which returns to the select tool).
    expect(h.key("Escape")).toBe(false);
    expect(h.key("Enter")).toBe(false);
  });

  it("Backspace removes the last point", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    expect(h.key("Backspace")).toBe(true);
    expect(h.ui().pen?.points).toEqual([{ x: 100, y: 100 }]);
    expect(h.key("x")).toBe(false);
    // Pressed once too often, it still belongs to the pen: it never reaches
    // the editor's Delete, which would remove the selected shapes.
    expect(h.key("Backspace")).toBe(true);
    expect(h.key("Backspace")).toBe(true);
    expect(h.key("Delete")).toBe(true);
    expect(h.ui().pen?.points ?? []).toEqual([]);
  });

  it("clicking the first point before there are 3 adds nothing", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    h.click(100, 100);
    expect(h.ui().pen?.points).toHaveLength(2);
  });

  it("hovering shows the next segment, and marks when a click would close", () => {
    const h = start();
    h.active().onHover!(h.ev(42, 42), h.ctx);
    expect(h.ui().pen).toEqual({ points: [], cursor: { x: 40, y: 40 }, closing: false });
    h.click(100, 100);
    h.click(200, 100);
    h.click(200, 200);
    h.active().onHover!(h.ev(103, 103, { alt: true }), h.ctx);
    // The first point attracts the pointer.
    expect(h.ui().pen).toMatchObject({ cursor: { x: 100, y: 100 }, closing: true });
  });

  it("Shift keeps each new segment at a multiple of 45°", () => {
    expect(constrain45({ x: 0, y: 0 }, { x: 100, y: 10 })).toEqual({ x: 100, y: 0 });
    const diag = constrain45({ x: 0, y: 0 }, { x: 50, y: 60 });
    expect(diag.x).toBeCloseTo(diag.y, 9);
    const h = start();
    h.click(100, 100);
    h.click(193, 108, { shift: true, alt: true });
    expect(h.ui().pen?.points[1]).toEqual({ x: 193, y: 100 });
  });

  it("dragging while placing points draws curves: a closed blob of 4 smooth points", () => {
    const h = start();
    const pull = (at: Vec2, handle: Vec2) => h.drag(at, handle);
    pull({ x: 100, y: 50 }, { x: 130, y: 50 });
    pull({ x: 150, y: 100 }, { x: 150, y: 130 });
    pull({ x: 100, y: 150 }, { x: 70, y: 150 });
    pull({ x: 50, y: 100 }, { x: 50, y: 70 });
    // The newest point shows its handles; the incoming one mirrors the pointer.
    expect(h.ui().pen?.points[3]).toEqual({
      x: 50,
      y: 100,
      in: { x: 50, y: 130 },
      out: { x: 50, y: 70 },
    });
    h.click(100, 50);
    const [id] = h.doc().root;
    const g = geometry(h.doc(), id);
    const s = g.subpaths[0];
    expect(s.closed).toBe(true);
    expect(s.nodes.every(isSmooth)).toBe(true);
    const m = worldMatrix(h.doc(), id);
    expectPoints(
      s.nodes.flatMap((n) => [apply(m, n.in!), apply(m, n), apply(m, n.out!)]),
      [
        { x: 70, y: 50 },
        { x: 100, y: 50 },
        { x: 130, y: 50 },
        { x: 150, y: 70 },
        { x: 150, y: 100 },
        { x: 150, y: 130 },
        { x: 130, y: 150 },
        { x: 100, y: 150 },
        { x: 70, y: 150 },
        { x: 50, y: 130 },
        { x: 50, y: 100 },
        { x: 50, y: 70 },
      ],
    );
    // Four curves, the last one closing back to the first point.
    expect(path.toElement(g).attrs.d).toBe(
      "M0 -50 C30 -50 50 -30 50 0 C50 30 30 50 0 50 C-30 50 -50 30 -50 0 C-50 -30 -30 -50 0 -50 Z",
    );
    expect(h.undoSteps()).toBe(1);
  });

  it("Alt while pulling moves the outgoing handle alone, for a sharp turn", () => {
    const h = start();
    const pen = h.down(100, 100);
    pen.onPointerMove(h.ev(130, 100), h.ctx);
    pen.onPointerMove(h.ev(100, 130, { alt: true }), h.ctx);
    pen.onPointerUp(h.ev(100, 130, { alt: true }), h.ctx);
    expect(h.ui().pen?.points[0]).toEqual({
      x: 100,
      y: 100,
      in: { x: 70, y: 100 },
      out: { x: 100, y: 130 },
    });
  });

  it("handles don't snap, Shift keeps them at 45°, and one dragged back onto its point is dropped", () => {
    const h = start();
    const pen = h.down(100, 100);
    pen.onPointerMove(h.ev(133, 117), h.ctx);
    expect(h.ui().pen?.points[0].out).toEqual({ x: 133, y: 117 });
    pen.onPointerMove(h.ev(133, 117, { shift: true }), h.ctx);
    expect(h.ui().pen?.points[0].out).toEqual(constrain45({ x: 100, y: 100 }, { x: 133, y: 117 }));
    pen.onPointerMove(h.ev(101, 100), h.ctx);
    pen.onPointerUp(h.ev(101, 100), h.ctx);
    expect(h.ui().pen?.points[0]).toEqual({ x: 100, y: 100 });
  });

  it("a handle goes the way of the drag even when its point snapped away from the press", () => {
    const h = start();
    // Pressed at x = 104, the point snaps to 100; dragging 6 right puts the handle 6 right of the point.
    const pen = h.down(104, 100);
    pen.onPointerMove(h.ev(110, 100), h.ctx);
    expect(h.ui().pen?.points[0]).toEqual({
      x: 100,
      y: 100,
      in: { x: 94, y: 100 },
      out: { x: 106, y: 100 },
    });
  });

  it("a press that barely moves still makes a corner, and the next segment follows the pointer afterwards", () => {
    const h = start();
    const pen = h.down(100, 100);
    pen.onPointerMove(h.ev(101, 101), h.ctx);
    pen.onPointerUp(h.ev(101, 101), h.ctx);
    expect(h.ui().pen?.points).toEqual([{ x: 100, y: 100 }]);
    h.drag({ x: 200, y: 100 }, { x: 240, y: 100 });
    expect(h.ui().pen?.cursor).toEqual({ x: 240, y: 100 });
  });

  it("switching tools abandons the path", () => {
    const h = start();
    h.click(100, 100);
    h.click(200, 100);
    h.active().cancel(h.ctx);
    h.ui().setTool(SELECT_TOOL);
    expect(h.ui().pen).toBeNull();
    h.ui().setTool(PEN_TOOL);
    h.click(0, 0);
    expect(h.ui().pen?.points).toEqual([{ x: 0, y: 0 }]);
  });
});

/** A closed triangle path "p" at (200, 150), optionally inside group "g" and transformed. */
function pathDoc(
  options: { grouped?: boolean; transform?: Partial<ShapeNode["transform"]> } = {},
): PrimoDocument {
  let doc = emptyDoc();
  if (options.grouped) {
    doc = withGroup(doc, "g");
    doc = updateNode(doc, "g", {
      transform: { x: 40, y: 20, rotation: -20, scaleX: 1.5, scaleY: 0.8 },
    });
  }
  const node = createShapeNode(
    "path",
    {
      subpaths: [
        {
          nodes: [
            { x: 0, y: -40 },
            { x: 50, y: 40 },
            { x: -50, y: 40 },
          ],
          closed: true,
        },
      ],
      fillRule: "nonzero",
    },
    { id: "p", transform: { x: 200, y: 150, ...options.transform } },
  );
  return addNode(doc, node, { parent: options.grouped ? "g" : null });
}

describe("entering and leaving point editing", () => {
  it("double-clicking a path enters point editing; inside a group, the first double-click enters the group", () => {
    const h = harness(pathDoc({ grouped: true }));
    const select = h.active();
    h.click(200, 150, { hit: "p" });
    expect(h.ui().selection).toEqual(["g"]);
    select.onDoubleClick!(h.ev(200, 150, { hit: "p" }), h.ctx);
    expect(h.ui().selection).toEqual(["p"]);
    expect(h.ui().tool).toBe(SELECT_TOOL);
    select.onDoubleClick!(h.ev(200, 150, { hit: "p" }), h.ctx);
    expect(h.ui().tool).toBe(PATH_EDIT_TOOL);
    expect(h.ui().pathEdit).toEqual({ id: "p", vertex: null });
  });

  it("Enter on a selected path enters point editing; Esc and Enter leave it, keeping the selection", () => {
    const h = harness(pathDoc());
    h.ui().select(["p"]);
    expect(h.key("Enter")).toBe(true);
    expect(h.ui().tool).toBe(PATH_EDIT_TOOL);
    expect(h.key("Escape")).toBe(true);
    expect(h.ui().tool).toBe(SELECT_TOOL);
    expect(h.ui().pathEdit).toBeNull();
    expect(h.ui().selection).toEqual(["p"]);
    h.key("Enter");
    h.key("Enter");
    expect(h.ui().tool).toBe(SELECT_TOOL);
  });

  it("other shapes, locked paths and several selected nodes don't enter point editing", () => {
    let doc = withShape(pathDoc(), "r");
    expect(entersPathEdit(doc, "r", ["r"])).toBe(false);
    expect(entersPathEdit(doc, "p", ["p", "r"])).toBe(false);
    expect(entersPathEdit(doc, "p", ["p"])).toBe(true);
    doc = updateNode(doc, "p", { locked: true });
    expect(entersPathEdit(doc, "p", ["p"])).toBe(false);
    const flat = updateNode(pathDoc(), "p", {
      transform: { x: 0, y: 0, rotation: 0, scaleX: 0, scaleY: 1 },
    });
    expect(entersPathEdit(flat, "p", ["p"])).toBe(false);
  });

  it("a click away from the path leaves point editing and selects what was clicked", () => {
    const h = harness(withShape(pathDoc(), "r", { transform: { x: 500, y: 300 } }));
    h.ui().enterPathEdit("p");
    h.click(500, 300, { hit: "r" });
    expect(h.ui().tool).toBe(SELECT_TOOL);
    expect(h.ui().selection).toEqual(["r"]);
    // The select tool takes over the press, so the same motion drags.
    h.ui().enterPathEdit("p");
    h.drag({ x: 500, y: 300 }, { x: 540, y: 320 }, { hit: "r" });
    expect(h.ui().selection).toEqual(["r"]);
    expect(h.doc().nodes.r.transform).toMatchObject({ x: 540, y: 320 });
    // Shift-click away adds to the selection, as with the select tool.
    h.ui().enterPathEdit("p");
    h.click(540, 320, { hit: "r", shift: true });
    expect(h.ui().selection).toEqual(["p", "r"]);
    h.ui().enterPathEdit("p");
    h.click(5, 5);
    expect(h.ui().selection).toEqual([]);
    expect(h.ui().pathEdit).toBeNull();
  });

  it.each([
    ["hidden", { visible: false }],
    ["locked", { locked: true }],
    ["scaled to nothing", { transform: { x: 200, y: 150, rotation: 0, scaleX: 0, scaleY: 1 } }],
  ] as const)("making the path %s while editing it leaves point editing", (_, patch) => {
    const h = harness(pathDoc());
    h.ui().enterPathEdit("p");
    h.ctx.apply((doc) => updateNode(doc, "p", patch));
    expect(h.ui().pathEdit).toBeNull();
    expect(h.ui().tool).toBe(SELECT_TOOL);
  });

  it("selecting something else, deleting the path or undoing its creation leaves point editing", () => {
    const h = harness(withShape(pathDoc(), "r"));
    h.ui().enterPathEdit("p");
    h.ui().select(["r"]);
    expect(h.ui().tool).toBe(SELECT_TOOL);
    h.ui().enterPathEdit("p");
    h.ui().setTool(PEN_TOOL);
    expect(h.ui().pathEdit).toBeNull();

    const pen = harness();
    pen.ui().setTool(PEN_TOOL);
    pen.click(0, 0);
    pen.click(100, 0);
    pen.key("Enter");
    const [id] = pen.doc().root;
    pen.ui().enterPathEdit(id);
    pen.stores.documents.getState().undo();
    expect(pen.ui().pathEdit).toBeNull();
    expect(pen.ui().tool).toBe(SELECT_TOOL);
  });
});

describe("editing points", () => {
  const vertex = (index: number, part: "anchor" | "in" | "out" = "anchor") => ({
    vertex: { ref: { subpath: 0, index }, part },
  });

  it.each([
    ["plain", {}],
    ["rotated and scaled", { transform: { rotation: 35, scaleX: 2, scaleY: 0.5 } }],
    ["inside a transformed group", { grouped: true, transform: { rotation: 10 } }],
  ])("dragging a point moves only it, to the snapped pointer (%s)", (_, options) => {
    const h = harness(pathDoc(options));
    const before = h.worldPoints("p");
    h.ui().enterPathEdit("p");
    const from = before[1];
    h.drag(from, { x: from.x + 33, y: from.y - 21 }, vertex(1));
    const after = h.worldPoints("p");
    // The point started off the grid, so it lands on the grid point nearest its new spot.
    const target = { x: from.x + 33, y: from.y - 21 };
    expectPoints(
      [after[1]],
      [{ x: Math.round(target.x / 10) * 10, y: Math.round(target.y / 10) * 10 }],
    );
    expectPoints([after[0], after[2]], [before[0], before[2]]);
    expect(h.ui().pathEdit?.vertex).toEqual({ subpath: 0, index: 1 });
    expect(h.undoSteps()).toBe(1);
    h.stores.documents.getState().undo();
    expectPoints(h.worldPoints("p"), before);
  });

  it("a click on a point selects it without moving it or adding an undo step", () => {
    const h = harness(pathDoc());
    h.ui().enterPathEdit("p");
    const before = h.doc();
    h.click(250, 190, vertex(1));
    expect(h.doc()).toBe(before);
    expect(h.undoSteps()).toBe(0);
    expect(h.ui().pathEdit?.vertex).toEqual({ subpath: 0, index: 1 });
    // A click on the path's own fill keeps editing and clears the point selection.
    h.click(200, 160, { hit: "p" });
    expect(h.ui().pathEdit).toEqual({ id: "p", vertex: null });
  });

  it("a click on a segment adds a point there without changing the outline", () => {
    const h = harness(pathDoc({ transform: { rotation: 30, scaleX: 1.5 } }));
    const before = h.worldPoints("p");
    h.ui().enterPathEdit("p");
    const mid = { x: (before[0].x + before[1].x) / 2, y: (before[0].y + before[1].y) / 2 };
    h.click(mid.x, mid.y, { segment: { subpath: 0, index: 0 } });
    expectPoints(h.worldPoints("p"), [before[0], mid, before[1], before[2]]);
    expect(h.ui().pathEdit?.vertex).toEqual({ subpath: 0, index: 1 });
    expect(h.undoSteps()).toBe(1);
  });

  it("a press on a segment at its very end takes that end's point instead of adding one", () => {
    const h = harness(pathDoc());
    const before = h.worldPoints("p");
    h.ui().enterPathEdit("p");
    // Just past (200, 110), the start of the segment to (250, 190).
    h.drag({ x: 198, y: 106 }, { x: 180, y: 90 }, { segment: { subpath: 0, index: 0 } });
    expect(h.ui().pathEdit?.vertex).toEqual({ subpath: 0, index: 0 });
    expectPoints(h.worldPoints("p"), [{ x: 180, y: 90 }, before[1], before[2]]);
    // Just past (150, 190), the far end of the bottom segment from (250, 190).
    h.click(146, 190, { segment: { subpath: 0, index: 1 } });
    expect(h.ui().pathEdit?.vertex).toEqual({ subpath: 0, index: 2 });
    expect(h.worldPoints("p")).toHaveLength(3);
  });

  it("a slight pointer wobble during a click doesn't snap an off-grid point", () => {
    const h = harness(pathDoc({ transform: { x: 203, y: 147 } }));
    h.ui().enterPathEdit("p");
    const before = h.doc();
    const tool = h.active();
    tool.onPointerDown(h.ev(253, 187, vertex(1)), h.ctx);
    tool.onPointerMove(h.ev(253.5, 187.5), h.ctx);
    tool.onPointerUp(h.ev(253.5, 187.5), h.ctx);
    expect(h.doc()).toBe(before);
  });

  it("adding a point and dragging it on is one undo step", () => {
    const h = harness(pathDoc());
    const before = h.worldPoints("p");
    h.ui().enterPathEdit("p");
    // The closing segment, from (150, 190) back to (200, 110).
    h.drag({ x: 175, y: 150 }, { x: 120, y: 120 }, { segment: { subpath: 0, index: 2 } });
    expectPoints(h.worldPoints("p"), [...before, { x: 120, y: 120 }]);
    expect(h.undoSteps()).toBe(1);
    h.stores.documents.getState().undo();
    expectPoints(h.worldPoints("p"), before);
  });

  it("Delete removes the selected point, but never below the minimum or the whole shape", () => {
    const h = harness(pathDoc());
    h.ui().enterPathEdit("p");
    h.click(175, 150, { segment: { subpath: 0, index: 2 } });
    expect(h.worldPoints("p")).toHaveLength(4);
    expect(h.key("Delete")).toBe(true);
    expect(h.worldPoints("p")).toHaveLength(3);
    expect(h.ui().pathEdit?.vertex).toBeNull();
    h.click(250, 190, vertex(1));
    const before = h.doc();
    expect(h.key("Backspace")).toBe(true);
    expect(h.doc()).toBe(before);
    expect(h.key("Delete")).toBe(true);
    expect("p" in h.doc().nodes).toBe(true);
  });

  it("dragging a curve handle moves only that handle", () => {
    let doc = pathDoc();
    doc = updateNode(doc, "p", {
      geometry: {
        subpaths: [
          {
            nodes: [
              { x: -40, y: 0, out: { x: -40, y: -40 } },
              { x: 40, y: 0, in: { x: 40, y: -40 } },
            ],
            closed: false,
          },
        ],
        fillRule: "nonzero",
      },
    });
    // Snapping is on, but handles move freely (only points snap).
    const h = harness(doc);
    h.ui().enterPathEdit("p");
    h.drag({ x: 160, y: 110 }, { x: 143, y: 87 }, vertex(0, "out"));
    const [a, b] = geometry(h.doc(), "p").subpaths[0].nodes;
    const m = worldMatrix(h.doc(), "p");
    expectPoints(
      [apply(m, a), apply(m, a.out!), apply(m, b)],
      [
        { x: 160, y: 150 },
        { x: 143, y: 87 },
        { x: 240, y: 150 },
      ],
    );
  });

  it("double-clicking a point makes it smooth, then a corner again, one undo step each", () => {
    const h = harness(pathDoc());
    const before = geometry(h.doc(), "p");
    h.ui().enterPathEdit("p");
    const toggle = () => {
      h.click(250, 190, vertex(1));
      h.click(250, 190, vertex(1));
      h.active().onDoubleClick!(h.ev(250, 190, vertex(1)), h.ctx);
    };
    toggle();
    expect(isSmooth(geometry(h.doc(), "p").subpaths[0].nodes[1])).toBe(true);
    expect(h.undoSteps()).toBe(1);
    toggle();
    expect(geometry(h.doc(), "p")).toEqual(before);
    expect(h.undoSteps()).toBe(2);
    // A double-click on a handle, or away from any point, does nothing.
    const doc = h.doc();
    h.active().onDoubleClick!(h.ev(200, 160, { hit: "p" }), h.ctx);
    expect(h.doc()).toBe(doc);
  });

  it("Alt-click toggles a point; an Alt-drag still just moves it, without snapping", () => {
    let time = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => time);
    const h = harness(pathDoc());
    h.ui().enterPathEdit("p");
    const smooth = () => isSmooth(geometry(h.doc(), "p").subpaths[0].nodes[1]);
    h.click(250, 190, { ...vertex(1), alt: true });
    expect(smooth()).toBe(true);
    expect(h.undoSteps()).toBe(1);
    // An Alt-double-click toggles once: its second click doesn't toggle back.
    time += 1000;
    h.click(250, 190, { ...vertex(1), alt: true });
    time += 200;
    h.click(250, 190, { ...vertex(1), alt: true });
    h.active().onDoubleClick!(h.ev(250, 190, { ...vertex(1), alt: true }), h.ctx);
    expect(smooth()).toBe(false);
    expect(h.undoSteps()).toBe(2);
    clock.mockRestore();

    const tool = h.down(250, 190, { ...vertex(1), alt: true });
    tool.onPointerMove(h.ev(263, 207, { alt: true }), h.ctx);
    tool.onPointerUp(h.ev(263, 207, { alt: true }), h.ctx);
    expectPoints([h.worldPoints("p")[1]], [{ x: 263, y: 207 }]);
    expect(geometry(h.doc(), "p").subpaths[0].nodes[1].in).toBeUndefined();
  });

  it("dragging a handle of a smooth point turns its partner; Alt moves it alone", () => {
    const h = harness(pathDoc());
    h.ui().enterPathEdit("p");
    h.click(250, 190, { ...vertex(1), alt: true });
    const out = () => {
      const n = geometry(h.doc(), "p").subpaths[0].nodes[1];
      return vertexOf(h.doc(), n.out!);
    };
    const start = out();
    h.drag(start, { x: start.x + 20, y: start.y - 10 }, vertex(1, "out"));
    const linked = geometry(h.doc(), "p").subpaths[0].nodes[1];
    expect(isSmooth(linked)).toBe(true);
    const partner = vertexOf(h.doc(), linked.in!);

    const tool = h.down(out().x, out().y, { ...vertex(1, "out"), alt: true });
    tool.onPointerMove(h.ev(out().x, out().y + 40, { alt: true }), h.ctx);
    tool.onPointerUp(h.ev(out().x, out().y + 40, { alt: true }), h.ctx);
    const alone = geometry(h.doc(), "p").subpaths[0].nodes[1];
    expect(isSmooth(alone)).toBe(false);
    expectPoints([vertexOf(h.doc(), alone.in!)], [partner]);
  });

  it("double-clicking a curve adds a point there and leaves its handles alone", () => {
    const doc = updateNode(pathDoc(), "p", {
      geometry: {
        subpaths: [
          {
            nodes: [
              { x: -40, y: 0, out: { x: -40, y: -40 } },
              { x: 40, y: 0, in: { x: 40, y: -40 } },
            ],
            closed: false,
          },
        ],
        fillRule: "nonzero",
      },
    });
    const h = harness(doc);
    h.ui().enterPathEdit("p");
    // The top of the curve, at (200, 120): the first click adds a point, the second lands on it.
    h.click(200, 120, { segment: { subpath: 0, index: 0 } });
    const split = geometry(h.doc(), "p");
    expect(split.subpaths[0].nodes).toHaveLength(3);
    h.click(200, 120, vertex(1));
    h.active().onDoubleClick!(h.ev(200, 120, vertex(1)), h.ctx);
    expect(geometry(h.doc(), "p")).toBe(split);
    expect(h.undoSteps()).toBe(1);
    // A later double-click on that point does toggle it.
    h.click(200, 120, vertex(1));
    h.click(200, 120, vertex(1));
    h.active().onDoubleClick!(h.ev(200, 120, vertex(1)), h.ctx);
    expect(geometry(h.doc(), "p").subpaths[0].nodes[1].in).toBeUndefined();
  });

  it("an Alt-click on a segment, even with a slight wobble, changes nothing", () => {
    const h = harness(pathDoc());
    h.ui().enterPathEdit("p");
    const before = h.doc();
    const tool = h.down(225, 150, { segment: { subpath: 0, index: 0 }, alt: true });
    tool.onPointerMove(h.ev(225.5, 150.5, { alt: true }), h.ctx);
    tool.onPointerUp(h.ev(225.5, 150.5, { alt: true }), h.ctx);
    expect(h.doc()).toBe(before);
    expect(h.undoSteps()).toBe(0);
  });

  it("Alt-dragging a segment bends it, in one undo step", () => {
    const h = harness(pathDoc({ transform: { rotation: 20 } }));
    h.ui().enterPathEdit("p");
    const [a, b] = h.worldPoints("p");
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const to = { x: mid.x + 15, y: mid.y - 12 };
    h.drag(mid, to, { segment: { subpath: 0, index: 0 }, alt: true });
    const s = geometry(h.doc(), "p").subpaths[0];
    expect(s.nodes).toHaveLength(3);
    // Bézier curves map exactly under affine transforms.
    expectPoints([vertexOf(h.doc(), cubicAt(segmentAt(s, 0).curve!, 0.5))], [to]);
    expectPoints(h.worldPoints("p").slice(0, 2), [a, b]);
    expect(h.undoSteps()).toBe(1);
  });

  it("Esc during a drag puts the point back", () => {
    const h = harness(pathDoc());
    const before = h.doc();
    h.ui().enterPathEdit("p");
    const tool = h.active();
    tool.onPointerDown(h.ev(250, 190, vertex(1)), h.ctx);
    tool.onPointerMove(h.ev(300, 250), h.ctx);
    expect(h.doc()).not.toBe(before);
    tool.cancel(h.ctx);
    expect(h.doc()).toBe(before);
    expect(h.undoSteps()).toBe(0);
  });
});

describe("path edit operations", () => {
  it("leave other nodes alone and ignore shapes without points", () => {
    const doc = withShape(pathDoc(), "r");
    expect(moveVertex(doc, "r", { subpath: 0, index: 0 }, "anchor", { x: 0, y: 0 })).toBe(doc);
    expect(removeVertex(doc, "r", { subpath: 0, index: 0 })).toBe(doc);
    expect(splitSegment(doc, "r", { subpath: 0, index: 0 }, { x: 0, y: 0 })).toEqual({
      doc,
      ref: null,
    });
    const moved = moveVertex(doc, "p", { subpath: 0, index: 0 }, "anchor", { x: 0, y: 0 });
    expect(moved.nodes.r).toBe(doc.nodes.r);
  });
});

/** An open "U" path "u" of `count` points (3 or 4), at (200, 150), optionally transformed. */
function openDoc(count: 3 | 4, transform: Partial<ShapeNode["transform"]> = {}): PrimoDocument {
  const nodes = [
    { x: -40, y: -40 },
    { x: -40, y: 40 },
    { x: 40, y: 40 },
    { x: 40, y: -40 },
  ].slice(0, count);
  const node = createShapeNode(
    "path",
    { subpaths: [{ nodes, closed: false }], fillRule: "nonzero" },
    { id: "u", transform: { x: 200, y: 150, ...transform } },
  );
  return addNode(emptyDoc(), node);
}

describe("opening and closing on the canvas", () => {
  const anchor = (index: number) => ({
    vertex: { ref: { subpath: 0, index }, part: "anchor" as const },
  });

  it.each([
    ["plain", {}],
    ["rotated and scaled", { rotation: 30, scaleX: 1.5 }],
  ])(
    "dragging an end onto the other end closes the piece, in one undo step (%s)",
    (_, transform) => {
      const h = harness(openDoc(4, transform));
      const before = h.worldPoints("u");
      h.ui().enterPathEdit("u");
      const tool = h.active();
      const last = before[3];
      tool.onPointerDown(h.ev(last.x, last.y, anchor(3)), h.ctx);
      // Near (not on) the first point, with snapping off: it snaps onto it and shows the ring.
      tool.onPointerMove(h.ev(before[0].x + 3, before[0].y - 2, { alt: true }), h.ctx);
      expect(h.ui().pathEdit?.join).toEqual({ subpath: 0, index: 0 });
      tool.onPointerUp(h.ev(before[0].x + 3, before[0].y - 2), h.ctx);
      const g = geometry(h.doc(), "u");
      expect(g.subpaths[0].closed).toBe(true);
      expectPoints(h.worldPoints("u"), before.slice(0, 3));
      expect(h.ui().pathEdit).toEqual({ id: "u", vertex: { subpath: 0, index: 0 } });
      expect(h.undoSteps()).toBe(1);
      h.stores.documents.getState().undo();
      expect(geometry(h.doc(), "u").subpaths[0].closed).toBe(false);
      expectPoints(h.worldPoints("u"), before);
    },
  );

  it("the first point dragged onto the last closes it too", () => {
    const h = harness(openDoc(4));
    const before = h.worldPoints("u");
    h.ui().enterPathEdit("u");
    h.drag(before[0], before[3], anchor(0));
    expect(geometry(h.doc(), "u").subpaths[0].closed).toBe(true);
    expect(h.worldPoints("u")).toHaveLength(3);
  });

  it("an end dropped away from the other end, an inner point, or a 3-point line doesn't close", () => {
    const h = harness(openDoc(4));
    const before = h.worldPoints("u");
    h.ui().enterPathEdit("u");
    h.drag(before[3], { x: before[0].x + 20, y: before[0].y }, anchor(3));
    expect(geometry(h.doc(), "u").subpaths[0].closed).toBe(false);
    expect(h.ui().pathEdit?.join).toBeUndefined();
    h.drag(before[1], before[0], anchor(1));
    expect(geometry(h.doc(), "u").subpaths[0].closed).toBe(false);

    const three = harness(openDoc(3));
    const p = three.worldPoints("u");
    three.ui().enterPathEdit("u");
    three.drag(p[2], p[0], anchor(2));
    expect(geometry(three.doc(), "u").subpaths[0].closed).toBe(false);
    expect(three.worldPoints("u")).toHaveLength(3);
  });

  it("Esc during a joining drag puts everything back and clears the ring", () => {
    const h = harness(openDoc(4));
    const before = h.doc();
    const pts = h.worldPoints("u");
    h.ui().enterPathEdit("u");
    const tool = h.active();
    tool.onPointerDown(h.ev(pts[3].x, pts[3].y, anchor(3)), h.ctx);
    tool.onPointerMove(h.ev(pts[0].x, pts[0].y), h.ctx);
    expect(h.ui().pathEdit?.join).toBeDefined();
    tool.cancel(h.ctx);
    expect(h.doc()).toBe(before);
    expect(h.ui().pathEdit?.join).toBeUndefined();
  });

  it("X cuts a closed shape open at the selected point, in one undo step", () => {
    const h = harness(pathDoc({ transform: { rotation: 20 } }));
    const before = h.worldPoints("p");
    h.ui().enterPathEdit("p");
    expect(h.key("x")).toBe(false); // no point selected
    h.click(before[1].x, before[1].y, anchor(1));
    expect(h.key("x")).toBe(true);
    const s = geometry(h.doc(), "p").subpaths[0];
    expect(s.closed).toBe(false);
    expectPoints(h.worldPoints("p"), [before[1], before[2], before[0], before[1]]);
    expect(h.ui().pathEdit?.vertex).toBeNull();
    expect(h.undoSteps()).toBe(1);
    // Cutting an open line at an inner point makes two pieces.
    h.click(before[2].x, before[2].y, anchor(1));
    expect(h.key("X")).toBe(true);
    expect(geometry(h.doc(), "p").subpaths).toHaveLength(2);
  });

  it("setPathClosed opens and closes a piece without moving any point", () => {
    let doc = openDoc(4, { rotation: 45, scaleY: 2 });
    const before = worldPointsOf(doc, "u");
    doc = setPathClosed(doc, "u", 0, true);
    expect(geometry(doc, "u").subpaths[0].closed).toBe(true);
    expectPoints(worldPointsOf(doc, "u"), before);
    doc = setPathClosed(doc, "u", 0, false);
    expect(geometry(doc, "u").subpaths[0].closed).toBe(false);
    expectPoints(worldPointsOf(doc, "u"), before);
    const locked = updateNode(doc, "u", { locked: true });
    expect(setPathClosed(locked, "u", 0, true)).toBe(locked);
  });
});
