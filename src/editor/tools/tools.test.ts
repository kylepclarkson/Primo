import { describe, expect, it } from "vitest";
import { apply } from "@/core/geometry/matrix";
import { sequentialIds } from "@/core/model/ids";
import { worldMatrix } from "@/core/model/selectors";
import { removeNodes, updateNode } from "@/core/model/tree";
import { shapes } from "@/core/shapes";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { HAND_TOOL, PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
import {
  createTools,
  createToolContext,
  toolbarItems,
  toolList,
  type Tool,
  type ToolInfo,
  type ToolPointerEvent,
} from ".";
import { clientToArtboard } from "../pointer";
import { CLICK_SLOP } from "./draw";
import { runAction } from "../commands";
import { keyMove } from "../auto-key";
import {
  enterTarget,
  handleTarget,
  movableNodes,
  moveBy,
  nodesInRect,
  selectableTarget,
} from "./select";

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

  it("a click with the text tool places text there, ready to type on the canvas", () => {
    const h = harness();
    const tool = h.tool("text");
    tool.onPointerDown(h.ev(100, 60), h.ctx);
    tool.onPointerUp(h.ev(100, 60), h.ctx);
    const node = h.doc().nodes.new0;
    expect(node).toMatchObject({ kind: "shape", shape: "text", name: "Text" });
    expect(node.transform).toMatchObject({ x: 100, y: 60 });
    expect(node.kind === "shape" && node.geometry).toMatchObject({ content: "Text" });
    expect(node.kind === "shape" && node.style.stroke).toBe("none");
    expect(h.stores.ui.getState().textEdit).toBe("new0");
    expect(h.selection()).toEqual(["new0"]);
    expect(toolList().find((t) => t.id === "text")?.shortcut).toBe("t");
  });

  it("other shapes don't start text editing", () => {
    const h = harness();
    h.drag(h.tool("rect"), [20, 30], [120, 90]);
    expect(h.stores.ui.getState().textEdit).toBeNull();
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

describe("hand tool", () => {
  it("never changes the document, the selection or the history (the canvas pans for it)", () => {
    const h = harness(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }));
    h.stores.ui.getState().select(["a"]);
    h.stores.ui.getState().setTool(HAND_TOOL);
    const before = h.doc();
    const hand = h.tool(HAND_TOOL);
    h.drag(hand, [50, 50], [120, 90], { hit: "a" });
    h.drag(hand, [300, 10], [300, 10]);
    hand.cancel(h.ctx);
    expect(h.doc()).toBe(before);
    expect(h.selection()).toEqual(["a"]);
    expect(h.undoSteps()).toBe(0);
    expect(h.stores.ui.getState().tool).toBe(HAND_TOOL);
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

describe("select tool: marquee", () => {
  /** a at (50, 50), b at (200, 50), locked c at (50, 200), hidden d at (200, 200); each 100×60. */
  function fourShapes() {
    let doc = emptyDoc();
    const at = { a: [50, 50], b: [200, 50], c: [50, 200], d: [200, 200] } as const;
    for (const [id, [x, y]] of Object.entries(at))
      doc = withShape(doc, id, { transform: { x, y } });
    doc = updateNode(doc, "c", { locked: true });
    return updateNode(doc, "d", { visible: false });
  }

  it("selects every top-level node whose bounds touch the box, live while dragging", () => {
    const h = harness(fourShapes());
    const select = h.tool(SELECT_TOOL);
    select.onPointerDown(h.ev(0, 0), h.ctx);
    select.onPointerMove(h.ev(60, 60), h.ctx);
    expect(h.selection()).toEqual(["a"]);
    expect(h.stores.ui.getState().marquee).toEqual({ x: 0, y: 0, width: 60, height: 60 });
    // Grows over b, the locked c and the hidden d: only b is added.
    select.onPointerMove(h.ev(400, 300), h.ctx);
    expect(h.selection()).toEqual(["a", "b"]);
    select.onPointerUp(h.ev(400, 300), h.ctx);
    expect(h.selection()).toEqual(["a", "b"]);
    expect(h.stores.ui.getState().marquee).toBeNull();
    expect(h.undoSteps()).toBe(0);
  });

  it("works when dragged up and to the left, and selects groups as a whole", () => {
    let doc = withGroup(emptyDoc(), "g");
    doc = withShape(doc, "x", { parent: "g", transform: { x: 300, y: 250 } });
    const h = harness(doc);
    h.drag(h.tool(SELECT_TOOL), [390, 290], [320, 260]);
    expect(h.selection()).toEqual(["g"]);
  });

  it("Shift adds to the selection; a plain marquee replaces it", () => {
    const h = harness(fourShapes());
    h.stores.ui.getState().select(["b"]);
    h.drag(h.tool(SELECT_TOOL), [0, 0], [40, 40], { shift: true });
    expect(h.selection()).toEqual(["b", "a"]);
    h.drag(h.tool(SELECT_TOOL), [0, 0], [40, 40]);
    expect(h.selection()).toEqual(["a"]);
  });

  it("a click on empty canvas clears the selection; cancel restores it", () => {
    const h = harness(fourShapes());
    const select = h.tool(SELECT_TOOL);
    h.stores.ui.getState().select(["b"]);
    select.onPointerDown(h.ev(0, 0, { shift: true }), h.ctx);
    select.onPointerMove(h.ev(60, 60, { shift: true }), h.ctx);
    select.cancel(h.ctx);
    expect(h.selection()).toEqual(["b"]);
    expect(h.stores.ui.getState().marquee).toBeNull();
    h.drag(select, [0, 0], [1, 1]);
    expect(h.selection()).toEqual([]);
  });

  it("nodesInRect skips locked and hidden nodes", () => {
    expect(nodesInRect(fourShapes(), { x: 0, y: 0, width: 400, height: 300 })).toEqual(["a", "b"]);
    expect(nodesInRect(fourShapes(), { x: 500, y: 500, width: 1, height: 1 })).toEqual([]);
  });
});

describe("select tool: handles", () => {
  /** A 100×60 rectangle centered at (100, 100). */
  const oneRect = (transform = {}) => {
    const doc = withShape(emptyDoc(), "r", { transform: { x: 100, y: 100, ...transform } });
    return updateNode(doc, "r", { geometry: { width: 100, height: 60, rx: 0 } });
  };
  const geometry = (h: ReturnType<typeof harness>) => {
    const r = h.doc().nodes.r;
    return r.kind === "shape" && r.geometry;
  };

  it("resizes from a handle as one undo step, keeping the opposite edge in place", () => {
    const h = harness(oneRect());
    h.stores.ui.getState().select(["r"]);
    h.drag(h.tool(SELECT_TOOL), [150, 100], [171, 100], { handle: "e" });
    // The pointer snaps to 170: the right edge moves 20, the left edge stays at 50.
    expect(geometry(h)).toMatchObject({ width: 120, height: 60 });
    expect(h.doc().nodes.r.transform).toMatchObject({ x: 110, y: 100, scaleX: 1 });
    expect(h.undoSteps()).toBe(1);
    expect(h.selection()).toEqual(["r"]);
  });

  it("Shift keeps the aspect ratio; Alt turns off snapping", () => {
    const h = harness(oneRect());
    h.stores.ui.getState().select(["r"]);
    h.drag(h.tool(SELECT_TOOL), [150, 130], [201, 130], { handle: "se", shift: true, alt: true });
    expect(geometry(h)).toMatchObject({ width: 151, height: 90.6 });
  });

  it("rotates with the knob, snapping to 15° with Shift", () => {
    const h = harness(oneRect());
    h.stores.ui.getState().select(["r"]);
    const select = h.tool(SELECT_TOOL);
    // From straight above the center to straight right of it: a quarter turn.
    h.drag(select, [100, 40], [160, 100], { handle: "rotate" });
    expect(h.doc().nodes.r.transform.rotation).toBeCloseTo(90);
    expect(h.doc().nodes.r.transform).toMatchObject({ x: 100, y: 100 });
    expect(h.undoSteps()).toBe(1);
    // A further 130° sweep: 220°, which is -140°, snaps to -135°.
    h.drag(select, [160, 100], [100 + 60 * Math.cos(2.27), 100 + 60 * Math.sin(2.27)], {
      handle: "rotate",
      shift: true,
    });
    expect(h.doc().nodes.r.transform.rotation).toBe(-135);
  });

  it("cancel puts a resized shape back", () => {
    const h = harness(oneRect());
    h.stores.ui.getState().select(["r"]);
    const select = h.tool(SELECT_TOOL);
    select.onPointerDown(h.ev(150, 100, { handle: "e" }), h.ctx);
    select.onPointerMove(h.ev(250, 100, { handle: "e" }), h.ctx);
    select.cancel(h.ctx);
    expect(geometry(h)).toMatchObject({ width: 100 });
    expect(h.undoSteps()).toBe(0);
  });

  it("only a single, unlocked, visible selection has handles", () => {
    const doc = withShape(oneRect(), "s", { transform: { x: 300 } });
    expect(handleTarget(doc, ["r"])).toBe("r");
    expect(handleTarget(doc, ["r", "s"])).toBeNull();
    expect(handleTarget(doc, [])).toBeNull();
    expect(handleTarget(updateNode(doc, "r", { locked: true }), ["r"])).toBeNull();
    expect(handleTarget(updateNode(doc, "r", { visible: false }), ["r"])).toBeNull();

    // A handle event without a handle target falls through to a normal click.
    const h = harness(doc);
    h.stores.ui.getState().select(["r", "s"]);
    h.drag(h.tool(SELECT_TOOL), [150, 100], [250, 100], { handle: "e" });
    expect(geometry(h)).toMatchObject({ width: 100 });
  });
});

describe("select tool: auto-key", () => {
  /** A 100×60 rectangle centered at (100, 100), selected, auto-key on, the playhead at 0.5 s. */
  const setup = () => {
    let doc = withShape(emptyDoc(), "r", { transform: { x: 100, y: 100 } });
    doc = updateNode(doc, "r", { geometry: { width: 100, height: 60, rx: 0 } });
    const h = harness(doc);
    h.stores.ui.getState().select(["r"]);
    h.stores.ui.getState().setAutoKey(true);
    h.stores.playback.getState().setTime(500);
    return h;
  };
  const keys = (h: ReturnType<typeof harness>, prop: string) =>
    h
      .doc()
      .nodes.r.animation.tracks.find((t) => t.prop === prop)
      ?.keyframes.map((k) => [k.offset, k.value]);

  it("dragging keys translate at the playhead, leaving the resting pose, in one undo step", () => {
    const h = setup();
    h.drag(h.tool(SELECT_TOOL), [100, 100], [161, 79], { hit: "r" });
    // The posed origin snaps to the grid: (160, 80).
    expect(keys(h, "translate")).toEqual([
      [0, { x: 0, y: 0 }],
      [0.5, { x: 60, y: -20 }],
    ]);
    expect(h.doc().nodes.r.transform).toMatchObject({ x: 100, y: 100 });
    expect(h.undoSteps()).toBe(1);
    h.stores.documents.getState().undo();
    expect(h.doc().nodes.r.animation.tracks).toEqual([]);
  });

  it("a second drag starts from the pose at the playhead", () => {
    const h = setup();
    h.drag(h.tool(SELECT_TOOL), [100, 100], [160, 100], { hit: "r" });
    h.drag(h.tool(SELECT_TOOL), [160, 100], [160, 130], { hit: "r" });
    expect(keys(h, "translate")?.at(-1)).toEqual([0.5, { x: 60, y: 30 }]);
  });

  it("the knob keys rotate, past half a turn without wrapping", () => {
    const h = setup();
    const select = h.tool(SELECT_TOOL);
    // From above the center, round through the right, bottom and left: 270°.
    select.onPointerDown(h.ev(100, 40, { handle: "rotate" }), h.ctx);
    for (const [x, y] of [
      [160, 100],
      [100, 160],
      [40, 100],
    ]) {
      select.onPointerMove(h.ev(x, y, { handle: "rotate" }), h.ctx);
    }
    select.onPointerUp(h.ev(40, 100, { handle: "rotate" }), h.ctx);
    const [, value] = keys(h, "rotate")!.at(-1)!;
    expect(value).toBeCloseTo(270, 9);
    expect(h.doc().nodes.r.transform.rotation).toBe(0);
    expect(h.undoSteps()).toBe(1);
  });

  it("the handles key scale about the center; the geometry stays as it is", () => {
    const h = setup();
    h.drag(h.tool(SELECT_TOOL), [150, 100], [200, 100], { handle: "e" });
    expect(keys(h, "scale")?.at(-1)).toEqual([0.5, { x: 2, y: 1 }]);
    const r = h.doc().nodes.r;
    expect(r.kind === "shape" && r.geometry).toMatchObject({ width: 100, height: 60 });
    expect(h.undoSteps()).toBe(1);
  });

  it("the marquee selects shapes where they're drawn at the playhead", () => {
    const h = setup();
    h.stores.ui.getState().select([]);
    h.stores.documents
      .getState()
      .apply((d) => keyMove(d, ["r"], { x: 200, y: 200 }, 500, sequentialIds("k")));
    h.drag(h.tool(SELECT_TOOL), [20, 20], [180, 180]);
    expect(h.selection()).toEqual([]);
    h.drag(h.tool(SELECT_TOOL), [240, 280], [320, 320]);
    expect(h.selection()).toEqual(["r"]);
  });

  it("Shift snaps the angle drawn, resting rotation included", () => {
    const h = setup();
    h.stores.documents
      .getState()
      .apply((d) => updateNode(d, "r", { transform: { ...d.nodes.r.transform, rotation: 10 } }));
    const select = h.tool(SELECT_TOOL);
    const knob = { x: 100 + 60 * Math.sin(Math.PI / 18), y: 100 - 60 * Math.cos(Math.PI / 18) };
    h.drag(select, [knob.x, knob.y], [161, 104], { handle: "rotate", shift: true });
    const [, value] = keys(h, "rotate")!.at(-1)!;
    expect(((value as number) + 10) % 15).toBeCloseTo(0, 9);
  });

  it("double-clicking a path to edit its points shows the resting pose, where the points are", () => {
    const h = harness(withShape(emptyDoc(), "p", { shape: "path", transform: { x: 100, y: 100 } }));
    h.stores.ui.getState().select(["p"]);
    h.stores.ui.getState().setAutoKey(true);
    expect(h.stores.ui.getState().mode).toBe("preview");
    h.tool(SELECT_TOOL).onDoubleClick!(h.ev(100, 100, { hit: "p" }), h.ctx);
    expect(h.stores.ui.getState()).toMatchObject({ tool: "path-edit", mode: "edit" });
  });

  it("with auto-key off, the same drag moves the resting pose", () => {
    const h = setup();
    h.stores.ui.getState().setAutoKey(false);
    h.drag(h.tool(SELECT_TOOL), [100, 100], [160, 80], { hit: "r" });
    expect(h.doc().nodes.r.transform).toMatchObject({ x: 160, y: 80 });
    expect(h.doc().nodes.r.animation.tracks).toEqual([]);
  });
});

describe("select tool: editing text", () => {
  const textDoc = () =>
    withGroup(withShape(emptyDoc(), "t", { shape: "text", transform: { x: 100, y: 100 } }), "g");

  it("double-clicking selected text edits it on the canvas, in the resting pose", () => {
    const h = harness(textDoc());
    const select = h.tool(SELECT_TOOL);
    // Not selected yet (on the canvas, the press before it selects it): it only selects.
    select.onDoubleClick!(h.ev(100, 100, { hit: "t" }), h.ctx);
    expect(h.selection()).toEqual(["t"]);
    expect(h.stores.ui.getState().textEdit).toBeNull();
    h.stores.ui.getState().setAutoKey(true);
    select.onDoubleClick!(h.ev(100, 100, { hit: "t" }), h.ctx);
    expect(h.stores.ui.getState()).toMatchObject({
      textEdit: "t",
      mode: "edit",
      tool: SELECT_TOOL,
    });
  });

  it("Enter edits the one selected text; not with others selected, or locked", () => {
    const h = harness(textDoc());
    const select = h.tool(SELECT_TOOL);
    h.stores.ui.getState().select(["t", "g"]);
    expect(select.onKey!("Enter", h.ctx)).toBe(false);
    h.stores.ui.getState().select(["t"]);
    expect(select.onKey!("Enter", h.ctx)).toBe(true);
    expect(h.stores.ui.getState().textEdit).toBe("t");
    h.stores.ui.getState().exitTextEdit();
    h.stores.documents.getState().apply((d) => updateNode(d, "t", { locked: true }));
    expect(select.onKey!("Enter", h.ctx)).toBe(false);
  });

  it("ends when the text is deselected, deleted, or another tool is picked", () => {
    const h = harness(textDoc());
    const ui = () => h.stores.ui.getState();
    ui().enterTextEdit("t");
    ui().select(["g"]);
    expect(ui().textEdit).toBeNull();
    ui().enterTextEdit("t");
    ui().setTool("rect");
    expect(ui().textEdit).toBeNull();
    ui().enterTextEdit("t");
    h.stores.documents.getState().apply((d) => removeNodes(d, ["t"]));
    expect(ui().textEdit).toBeNull();
  });
});

describe("select tool: entering groups", () => {
  /** g1 > g2 > a, plus b at the top level. */
  function nestedDoc() {
    let doc = withGroup(emptyDoc(), "g1", { transform: { x: 100, y: 100 } });
    doc = withGroup(doc, "g2", { parent: "g1" });
    doc = withShape(doc, "a", { parent: "g2", transform: { x: 10 } });
    return withShape(doc, "b", { transform: { x: 300 } });
  }

  it("double-click goes one level deeper each time", () => {
    const h = harness(nestedDoc());
    const select = h.tool(SELECT_TOOL);
    const dbl = () => select.onDoubleClick!(h.ev(0, 0, { hit: "a" }), h.ctx);
    dbl();
    expect(h.selection()).toEqual(["g1"]);
    dbl();
    expect(h.selection()).toEqual(["g2"]);
    dbl();
    expect(h.selection()).toEqual(["a"]);
    dbl();
    expect(h.selection()).toEqual(["a"]);
    select.onDoubleClick!(h.ev(0, 0, { hit: null }), h.ctx);
    expect(h.selection()).toEqual(["a"]);
  });

  it("a selected nested node stays selected when clicked, and drags alone", () => {
    const h = harness(nestedDoc());
    h.stores.ui.getState().select(["a"]);
    h.drag(h.tool(SELECT_TOOL), [0, 0], [20, 0], { hit: "a" });
    expect(h.selection()).toEqual(["a"]);
    expect(h.doc().nodes.a.transform.x).toBeCloseTo(30);
    expect(h.doc().nodes.g1.transform.x).toBe(100);
  });

  it("picks the deepest selected node on the way down, else the top-level one", () => {
    const doc = nestedDoc();
    expect(selectableTarget(doc, "a", ["g2"])).toBe("g2");
    expect(selectableTarget(doc, "a", ["b"])).toBe("g1");
    expect(enterTarget(doc, "a", ["g1"])).toBe("g2");
    expect(enterTarget(updateNode(doc, "g2", { locked: true }), "a", ["g1"])).toBeNull();
  });
});

describe("select tool: review fixes", () => {
  it("measures the marquee's click threshold on screen, at any zoom", () => {
    const doc = withShape(emptyDoc(), "a", { transform: { x: 100, y: 100 } });
    // At 800%, a 15px drag (under 2 artboard units) is a real marquee.
    const zoomed = harness(doc);
    zoomed.stores.ui.getState().setZoom(8);
    zoomed.drag(zoomed.tool(SELECT_TOOL), [99, 99], [100.875, 100.875]);
    expect(zoomed.selection()).toEqual(["a"]);
    // At 25%, a 1px wobble (4 artboard units) is still a click.
    const far = harness(doc);
    far.stores.ui.getState().setZoom(0.25);
    far.drag(far.tool(SELECT_TOOL), [99, 99], [103, 103]);
    expect(far.selection()).toEqual([]);
  });

  it("draws a small shape at high zoom instead of treating the drag as a click", () => {
    const h = harness(emptyDoc(), { size: 10, snap: false });
    h.stores.ui.getState().setZoom(8);
    h.drag(h.tool("rect"), [10, 10], [11.5, 11]);
    const node = h.doc().nodes.new0;
    expect(node.kind === "shape" && node.geometry).toMatchObject({ width: 1.5, height: 1 });
  });

  it("no handles or drags for a node inside a group scaled to zero", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { scaleX: 0 } });
    doc = withShape(doc, "a", { parent: "g" });
    expect(handleTarget(doc, ["a"])).toBeNull();
    expect(movableNodes(doc, ["a"])).toEqual([]);
    const h = harness(doc);
    h.stores.ui.getState().select(["a"]);
    const select = h.tool(SELECT_TOOL);
    expect(() => {
      select.onPointerDown(h.ev(0, 0, { handle: "rotate" }), h.ctx);
      select.onPointerMove(h.ev(10, 10, { handle: "rotate" }), h.ctx);
      select.onPointerUp(h.ev(10, 10, { handle: "rotate" }), h.ctx);
      h.stores.ui.getState().select(["a"]);
      runAction({ type: "nudge", dx: 1, dy: 0 }, h.stores);
    }).not.toThrow();
    expect(h.undoSteps()).toBe(0);
  });

  it("inside an entered group, clicking a sibling picks the sibling, not the group", () => {
    let doc = withGroup(emptyDoc(), "g");
    doc = withShape(doc, "a", { parent: "g" });
    doc = withShape(doc, "b", { parent: "g", transform: { x: 200 } });
    const h = harness(doc);
    const select = h.tool(SELECT_TOOL);
    const click = (hit: string, shift = false) => {
      select.onPointerDown(h.ev(0, 0, { hit, shift }), h.ctx);
      select.onPointerUp(h.ev(0, 0, { hit, shift }), h.ctx);
    };
    h.stores.ui.getState().select(["a"]);
    click("b", true);
    expect(h.selection()).toEqual(["a", "b"]);
    click("a");
    click("a");
    expect(h.selection()).toEqual(["a"]);
    click("b");
    expect(h.selection()).toEqual(["b"]);
    expect(selectableTarget(doc, "b", [])).toBe("g");
  });
});

describe("tool list and pointer mapping", () => {
  it("lists select, the hand, then every registry tool, then the pen", () => {
    expect(toolList().map((t) => t.id)).toEqual([
      SELECT_TOOL,
      HAND_TOOL,
      ...shapes.tools().map((t) => t.tool.id),
      PEN_TOOL,
    ]);
  });

  it("groups the closed shapes into one Shape menu, where the first of them was", () => {
    const labels = toolbarItems().map((i) =>
      i.kind === "tool" ? i.tool.label : `Shape: ${i.tools.map((t) => t.label).join(", ")}`,
    );
    expect(labels).toEqual([
      "Select",
      "Hand",
      "Shape: Rectangle, Rounded rectangle, Ellipse, Circle, Triangle, Polygon, Star, Cylinder",
      "Line",
      "Text",
      "Pen",
    ]);
  });

  it("puts a new grouped tool in its group's menu, in list order", () => {
    const tool = (id: string, group?: "shape"): ToolInfo => ({ id, label: id, icon: id, group });
    const items = toolbarItems([tool("a"), tool("b", "shape"), tool("c"), tool("d", "shape")]);
    expect(items.map((i) => (i.kind === "tool" ? i.tool.id : i.tools.map((t) => t.id)))).toEqual([
      "a",
      ["b", "d"],
      "c",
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
