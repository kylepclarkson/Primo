import { describe, expect, it } from "vitest";
import { apply } from "@/core/geometry/matrix";
import { sequentialIds } from "@/core/model/ids";
import { worldMatrix } from "@/core/model/selectors";
import { updateNode } from "@/core/model/tree";
import { shapes } from "@/core/shapes";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { SELECT_TOOL } from "@/store/ui-store";
import { createTools, createToolContext, toolList, type Tool, type ToolPointerEvent } from ".";
import { clientToArtboard } from "../pointer";
import { CLICK_SLOP } from "./draw";
import { runAction } from "../commands";
import { moveBy, selectableTarget } from "./select";

/** A tool harness: real stores, a ToolContext over them, and synthetic pointer events. */
function harness(doc = emptyDoc(), grid = { size: 10, snap: true }) {
  const stores = createEditorStores({ ...doc, grid });
  const ctx = createToolContext(stores, { newId: sequentialIds("new") });
  const tools = createTools();
  const ev = (x: number, y: number, mods: Partial<ToolPointerEvent> = {}): ToolPointerEvent => ({
    point: { x, y },
    shift: false,
    alt: false,
    hit: null,
    ...mods,
  });
  const drag = (
    tool: Tool,
    from: [number, number],
    to: [number, number],
    mods: Partial<ToolPointerEvent> = {},
  ) => {
    tool.onPointerDown(ev(...from, mods), ctx);
    tool.onPointerMove(ev((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, mods), ctx);
    tool.onPointerMove(ev(...to, mods), ctx);
    tool.onPointerUp(ev(...to, mods), ctx);
  };
  return {
    stores,
    ctx,
    ev,
    drag,
    tool: (id: string) => tools.get(id)!,
    doc: () => stores.documents.getState().doc,
    selection: () => stores.ui.getState().selection,
    undoSteps: () => stores.documents.temporal.getState().pastStates.length,
  };
}

describe("draw tool", () => {
  it("drag draws a rectangle filling the dragged box, selects it and returns to select", () => {
    const h = harness();
    h.stores.ui.getState().setTool("rect");
    h.drag(h.tool("rect"), [20, 30], [120, 90]);
    const node = h.doc().nodes.new0;
    expect(node).toMatchObject({ kind: "shape", shape: "rect", name: "Rectangle" });
    expect(node.transform).toMatchObject({ x: 70, y: 60 });
    expect(node.kind === "shape" && node.geometry).toMatchObject({ width: 100, height: 60 });
    expect(h.selection()).toEqual(["new0"]);
    expect(h.stores.ui.getState().tool).toBe(SELECT_TOOL);
    expect(h.stores.ui.getState().draft).toBeNull();
    expect(h.undoSteps()).toBe(1);
  });

  it("works in every drag direction", () => {
    const h = harness();
    h.drag(h.tool("rect"), [120, 90], [20, 30]);
    expect(h.doc().nodes.new0.transform).toMatchObject({ x: 70, y: 60 });
  });

  it("Shift draws a square that grows from the start corner", () => {
    const h = harness();
    h.drag(h.tool("rect"), [100, 100], [40, 180], { shift: true });
    const node = h.doc().nodes.new0;
    expect(node.kind === "shape" && node.geometry).toMatchObject({ width: 80, height: 80 });
    expect(node.transform).toMatchObject({ x: 60, y: 140 });
  });

  it("snaps both corners to the grid, and Alt turns snapping off", () => {
    const snapped = harness();
    snapped.drag(snapped.tool("rect"), [21, 29], [118, 93]);
    expect(snapped.doc().nodes.new0.transform).toMatchObject({ x: 70, y: 60 });

    const free = harness();
    free.drag(free.tool("rect"), [21, 29], [118, 93], { alt: true });
    const node = free.doc().nodes.new0;
    expect(node.transform).toMatchObject({ x: 69.5, y: 61 });
    expect(node.kind === "shape" && node.geometry).toMatchObject({ width: 97, height: 64 });
  });

  it("doesn't snap when the document's snap setting is off", () => {
    const h = harness(emptyDoc(), { size: 10, snap: false });
    h.drag(h.tool("ellipse"), [21, 29], [118, 93]);
    expect(h.doc().nodes.new0.transform).toMatchObject({ x: 69.5, y: 61 });
  });

  it("shows a draft while dragging, and nothing for a tiny drag", () => {
    const h = harness();
    const tool = h.tool("circle");
    tool.onPointerDown(h.ev(50, 50), h.ctx);
    tool.onPointerMove(h.ev(50 + CLICK_SLOP / 2, 50, { alt: true }), h.ctx);
    expect(h.stores.ui.getState().draft).toBeNull();
    tool.onPointerMove(h.ev(90, 90), h.ctx);
    expect(h.stores.ui.getState().draft).toMatchObject({
      shape: "circle",
      center: { x: 70, y: 70 },
    });
    tool.cancel(h.ctx);
    expect(h.stores.ui.getState().draft).toBeNull();
    expect(h.doc().root).toEqual([]);
  });

  it("a click adds a default-size shape centered on the click, with the tool's defaults", () => {
    const h = harness();
    const tool = h.tool("rounded-rect");
    tool.onPointerDown(h.ev(100, 100), h.ctx);
    tool.onPointerUp(h.ev(100, 100), h.ctx);
    const node = h.doc().nodes.new0;
    expect(node.transform).toMatchObject({ x: 100, y: 100 });
    expect(node.kind === "shape" && node.geometry).toEqual({
      ...shapes.get("rect").example(),
      rx: 12,
    });
  });

  it("every registry tool draws its shape, with valid geometry", () => {
    for (const { shape, tool } of shapes.tools()) {
      const h = harness();
      h.drag(h.tool(tool.id), [40, 40], [140, 100]);
      const node = h.doc().nodes.new0;
      expect(node, tool.id).toMatchObject({ kind: "shape", shape });
      if (node.kind === "shape") {
        expect(shapes.get(shape).schema.safeParse(node.geometry).success, tool.id).toBe(true);
      }
    }
  });

  it("Shift-dragging straight down grows the square down and to the right", () => {
    const h = harness();
    h.drag(h.tool("rect"), [100, 100], [100, 180], { shift: true });
    const node = h.doc().nodes.new0;
    expect(node.kind === "shape" && node.geometry).toMatchObject({ width: 80, height: 80 });
    expect(node.transform).toMatchObject({ x: 140, y: 140 });
  });

  it("a line keeps its direction and is centered between its ends", () => {
    const h = harness();
    h.drag(h.tool("line"), [100, 20], [20, 80]);
    const node = h.doc().nodes.new0;
    expect(node.transform).toMatchObject({ x: 60, y: 50 });
    expect(node.kind === "shape" && node.geometry).toEqual({ dx: -80, dy: 60 });
  });

  it("ignores moves and ups without a down", () => {
    const h = harness();
    h.tool("rect").onPointerMove(h.ev(10, 10), h.ctx);
    h.tool("rect").onPointerUp(h.ev(10, 10), h.ctx);
    expect(h.doc().root).toEqual([]);
  });
});

describe("select tool", () => {
  const twoShapes = () => withShape(withShape(emptyDoc(), "a"), "b", { transform: { x: 200 } });

  it("click selects; Shift-click adds and removes; click on empty canvas deselects", () => {
    const h = harness(twoShapes());
    const select = h.tool(SELECT_TOOL);
    const click = (hit: string | null, shift = false) => {
      select.onPointerDown(h.ev(0, 0, { hit, shift }), h.ctx);
      select.onPointerUp(h.ev(0, 0, { hit, shift }), h.ctx);
    };
    click("a");
    expect(h.selection()).toEqual(["a"]);
    click("b");
    expect(h.selection()).toEqual(["b"]);
    click("a", true);
    expect(h.selection()).toEqual(["b", "a"]);
    click("b", true);
    expect(h.selection()).toEqual(["a"]);
    click(null, true);
    expect(h.selection()).toEqual(["a"]);
    click(null);
    expect(h.selection()).toEqual([]);
    expect(h.undoSteps()).toBe(0);
  });

  it("drag moves the shape as one undo step, snapping its position", () => {
    const h = harness(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }));
    h.drag(h.tool(SELECT_TOOL), [52, 49], [83, 77], { hit: "a" });
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 80, y: 80 });
    expect(h.undoSteps()).toBe(1);
    h.stores.documents.getState().undo();
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
  });

  it("Alt moves without snapping", () => {
    const h = harness(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }));
    h.drag(h.tool(SELECT_TOOL), [52, 49], [83, 77], { hit: "a", alt: true });
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 81, y: 78 });
  });

  it("dragging one of several selected shapes moves them all", () => {
    const h = harness(twoShapes());
    h.stores.ui.getState().select(["a", "b"]);
    h.drag(h.tool(SELECT_TOOL), [0, 0], [30, 20], { hit: "b" });
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 30, y: 20 });
    expect(h.doc().nodes.b.transform).toMatchObject({ x: 230, y: 20 });
    expect(h.selection()).toEqual(["a", "b"]);
    expect(h.undoSteps()).toBe(1);
  });

  it("clicking one of several selected shapes selects just it; dragging keeps them all", () => {
    const h = harness(twoShapes());
    const select = h.tool(SELECT_TOOL);
    h.stores.ui.getState().select(["a", "b"]);
    h.drag(select, [0, 0], [30, 0], { hit: "a" });
    expect(h.selection()).toEqual(["a", "b"]);
    select.onPointerDown(h.ev(5, 5, { hit: "a" }), h.ctx);
    select.onPointerUp(h.ev(5, 5, { hit: "a" }), h.ctx);
    expect(h.selection()).toEqual(["a"]);
  });

  it("stops dragging if something else closes its undo step (undo or delete mid-drag)", () => {
    const h = harness(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }));
    const select = h.tool(SELECT_TOOL);
    select.onPointerDown(h.ev(50, 50, { hit: "a" }), h.ctx);
    select.onPointerMove(h.ev(80, 80, { hit: "a" }), h.ctx);
    h.stores.documents.getState().undo(); // commits the move so far, then undoes it
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
    select.onPointerMove(h.ev(120, 120, { hit: "a" }), h.ctx);
    select.onPointerUp(h.ev(120, 120, { hit: "a" }), h.ctx);
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
    expect(h.stores.documents.temporal.getState().futureStates).toHaveLength(1);
  });

  it("a click without movement changes nothing", () => {
    const h = harness(twoShapes());
    h.drag(h.tool(SELECT_TOOL), [0, 0], [3, 2], { hit: "a" });
    expect(h.undoSteps()).toBe(0);
  });

  it("clicking inside a group selects the group, and dragging moves it in artboard space", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 100, y: 100, rotation: 90 } });
    doc = withShape(doc, "a", { parent: "g", transform: { x: 10, y: 0 } });
    const h = harness(doc);
    const before = apply(worldMatrix(h.doc(), "a"), { x: 0, y: 0 });
    h.drag(h.tool(SELECT_TOOL), [0, 0], [40, 0], { hit: "a" });
    expect(h.selection()).toEqual(["g"]);
    const after = apply(worldMatrix(h.doc(), "a"), { x: 0, y: 0 });
    expect(after.x - before.x).toBeCloseTo(40);
    expect(after.y - before.y).toBeCloseTo(0);
  });

  it("moveBy moves a node inside a rotated, scaled group by the artboard delta", () => {
    let doc = withGroup(emptyDoc(), "g", {
      transform: { x: 100, y: 100, rotation: 90, scaleX: 2, scaleY: 2 },
    });
    doc = withShape(doc, "a", { parent: "g", transform: { x: 10, y: 0 } });
    const origin = (d: typeof doc) => apply(worldMatrix(d, "a"), { x: 0, y: 0 });
    const before = origin(doc);
    const after = origin(moveBy(doc, ["a"], { x: 40, y: -10 }));
    expect(after.x - before.x).toBeCloseTo(40);
    expect(after.y - before.y).toBeCloseTo(-10);

    // The same through a keyboard nudge with the child selected.
    const h = harness(doc);
    h.stores.ui.getState().select(["a"]);
    runAction({ type: "nudge", dx: 0, dy: 10 }, h.stores);
    const nudged = origin(h.doc());
    expect(nudged.x - before.x).toBeCloseTo(0);
    expect(nudged.y - before.y).toBeCloseTo(10);
  });

  it("locked and hidden nodes can't be selected on the canvas", () => {
    let doc = updateNode(twoShapes(), "a", { locked: true });
    doc = updateNode(doc, "b", { visible: false });
    const h = harness(doc);
    const select = h.tool(SELECT_TOOL);
    for (const hit of ["a", "b", "missing"]) {
      select.onPointerDown(h.ev(0, 0, { hit }), h.ctx);
      expect(h.selection()).toEqual([]);
    }
    expect(selectableTarget(h.doc(), null)).toBeNull();
  });

  it("cancel puts the dragged shapes back", () => {
    const h = harness(twoShapes());
    const select = h.tool(SELECT_TOOL);
    select.onPointerDown(h.ev(0, 0, { hit: "a" }), h.ctx);
    select.onPointerMove(h.ev(50, 50, { hit: "a" }), h.ctx);
    select.cancel(h.ctx);
    expect(h.doc().nodes.a.transform).toMatchObject({ x: 0, y: 0 });
    expect(h.undoSteps()).toBe(0);
    select.cancel(h.ctx); // no drag: nothing to do
  });
});

describe("tool list and pointer mapping", () => {
  it("lists select, then every registry tool", () => {
    expect(toolList().map((t) => t.id)).toEqual([
      SELECT_TOOL,
      ...shapes.tools().map((t) => t.tool.id),
    ]);
  });

  it("gives every tool its own icon", () => {
    const icons = toolList().map((t) => t.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("maps client points through the inverse screen matrix at any zoom and offset", () => {
    for (const zoom of [0.5, 1, 2]) {
      const ctm = { a: zoom, b: 0, c: 0, d: zoom, e: 300, f: 120 };
      const p = clientToArtboard(ctm, { x: 300 + 40 * zoom, y: 120 + 25 * zoom });
      expect(p.x).toBeCloseTo(40);
      expect(p.y).toBeCloseTo(25);
    }
  });
});
