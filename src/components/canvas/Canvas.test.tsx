// @vitest-environment jsdom
/**
 * The canvas's pointer wiring with real stores and tools. jsdom has no layout,
 * so the artboard's screen matrix is stubbed: artboard (x, y) is at client
 * (OFFSET + x * ZOOM, OFFSET + y * ZOOM).
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { updateNode } from "@/core/model/tree";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { EditorStoresProvider } from "@/store/react";
import { SELECT_TOOL } from "@/store/ui-store";
import { Canvas } from "./Canvas";

const ZOOM = 2;
const OFFSET = 100;

beforeAll(() => {
  const proto = window.SVGElement.prototype as unknown as Record<string, unknown>;
  proto.getScreenCTM = () => ({ a: ZOOM, b: 0, c: 0, d: ZOOM, e: OFFSET, f: OFFSET });
  proto.setPointerCapture = () => {};
});

const at = (x: number, y: number) => ({ clientX: OFFSET + x * ZOOM, clientY: OFFSET + y * ZOOM });

function setup(doc = emptyDoc()) {
  const stores = createEditorStores(doc);
  render(
    <EditorStoresProvider stores={stores}>
      <Canvas />
    </EditorStoresProvider>,
  );
  const artboard = screen.getByRole("application", { name: "Artboard" });
  const pointer = (
    type: "pointerDown" | "pointerMove" | "pointerUp",
    target: Element,
    [x, y]: [number, number],
    mods: { shiftKey?: boolean; altKey?: boolean } = {},
  ) => fireEvent[type](target, { button: 0, pointerId: 1, ...at(x, y), ...mods });
  const drag = (target: Element, from: [number, number], to: [number, number]) => {
    pointer("pointerDown", target, from);
    pointer("pointerMove", artboard, to);
    pointer("pointerUp", artboard, to);
  };
  return { stores, artboard, pointer, drag, doc: () => stores.documents.getState().doc };
}

describe("<Canvas />", () => {
  it("draws with the active tool in artboard coordinates, showing a draft while dragging", () => {
    const { stores, artboard, pointer, doc } = setup();
    act(() => stores.ui.getState().setTool("rect"));
    pointer("pointerDown", artboard, [20, 30]);
    pointer("pointerMove", artboard, [120, 90]);
    expect(artboard.querySelector('[data-overlay="draft"] rect')).not.toBeNull();
    pointer("pointerUp", artboard, [120, 90]);

    const [id] = doc().root;
    expect(doc().nodes[id].transform).toMatchObject({ x: 70, y: 60 });
    expect(artboard.querySelector('[data-overlay="draft"]')).toBeNull();
    expect(stores.ui.getState().tool).toBe(SELECT_TOOL);
    expect(artboard.querySelectorAll('[data-overlay="selection"] polygon')).toHaveLength(1);
  });

  it("hit-tests shapes through data-node-id and drags them", () => {
    const { stores, artboard, drag, doc } = setup(
      withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }),
    );
    const rect = artboard.querySelector('[data-node-id="a"]')!;
    drag(rect, [50, 50], [80, 70]);
    expect(stores.ui.getState().selection).toEqual(["a"]);
    expect(doc().nodes.a.transform).toMatchObject({ x: 80, y: 70 });
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);

    drag(artboard, [300, 10], [300, 10]);
    expect(stores.ui.getState().selection).toEqual([]);
  });

  it("gives unfilled shapes a wide invisible hit area with the same node id", () => {
    const doc = updateNode(withShape(emptyDoc(), "a", { shape: "line" }), "a", {
      style: { fill: "none" },
    });
    const { stores, artboard, drag } = setup(doc);
    const hit = artboard.querySelector('[data-overlay="hit"] [data-node-id="a"]')!;
    expect(hit.getAttribute("pointer-events")).toBe("stroke");
    drag(hit, [0, 0], [0, 0]);
    expect(stores.ui.getState().selection).toEqual(["a"]);
  });

  it("Esc during a drag puts things back; pointercancel does too", () => {
    const { stores, artboard, pointer, doc } = setup(
      withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }),
    );
    const rect = artboard.querySelector('[data-node-id="a"]')!;
    pointer("pointerDown", rect, [50, 50]);
    pointer("pointerMove", artboard, [90, 90]);
    expect(doc().nodes.a.transform.x).toBe(90);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
    expect(stores.ui.getState().selection).toEqual(["a"]); // Esc didn't also deselect

    pointer("pointerDown", rect, [50, 50]);
    pointer("pointerMove", artboard, [90, 90]);
    fireEvent.pointerCancel(artboard, { pointerId: 1 });
    expect(doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
  });

  it("holds back other shortcuts (Delete, undo) until a drag ends", () => {
    const { artboard, pointer, doc, stores } = setup(
      withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }),
    );
    // The editor's own shortcut handler isn't mounted here, so listen like it does.
    let reached = 0;
    const count = () => reached++;
    window.addEventListener("keydown", count);
    const rect = artboard.querySelector('[data-node-id="a"]')!;
    pointer("pointerDown", rect, [50, 50]);
    pointer("pointerMove", artboard, [90, 90]);
    fireEvent.keyDown(window, { key: "Delete" });
    fireEvent.keyDown(window, { key: "Shift" });
    pointer("pointerUp", artboard, [90, 90]);
    fireEvent.keyDown(window, { key: "Delete" });
    window.removeEventListener("keydown", count);
    expect(reached).toBe(2); // Shift during the drag, Delete after it
    expect(doc().nodes.a.transform).toMatchObject({ x: 90, y: 90 });
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
  });

  it("draws hit areas in paint order and leaves out locked shapes", () => {
    let doc = withShape(emptyDoc(), "a", { shape: "line" });
    doc = withShape(doc, "b", { shape: "line" });
    doc = withShape(doc, "c", { shape: "line" });
    doc = { ...doc, root: ["c", "a", "b"] };
    doc = updateNode(doc, "b", { locked: true });
    for (const id of ["a", "b", "c"]) doc = updateNode(doc, id, { style: { fill: "none" } });
    const { artboard } = setup(doc);
    const ids = [...artboard.querySelectorAll('[data-overlay="hit"] [data-node-id]')].map((el) =>
      el.getAttribute("data-node-id"),
    );
    expect(ids).toEqual(["c", "a"]);
  });

  it("ignores buttons other than the main one, and moves without a press", () => {
    const { stores, artboard, doc } = setup();
    act(() => stores.ui.getState().setTool("rect"));
    fireEvent.pointerDown(artboard, { button: 2, ...at(10, 10) });
    fireEvent.pointerMove(artboard, at(50, 50));
    fireEvent.pointerUp(artboard, at(50, 50));
    expect(doc().root).toEqual([]);
  });

  it("sizes the artboard by zoom, shows a checkerboard when transparent, and is in edit mode", () => {
    const { stores, artboard } = setup();
    act(() => stores.ui.getState().setZoom(2));
    expect(artboard.getAttribute("width")).toBe("800");
    expect(artboard.getAttribute("viewBox")).toBe("0 0 400 300");
    expect(artboard.getAttribute("data-mode")).toBe("edit");
    expect(artboard.getAttribute("class")).toContain("primo-checkerboard");
  });

  it("hides the grid when its lines would be too close together", () => {
    const { stores, artboard } = setup();
    act(() => stores.ui.getState().setZoom(1));
    expect(artboard.querySelector('[data-overlay="grid"]')).not.toBeNull();
    act(() => stores.ui.getState().setZoom(0.25));
    expect(artboard.querySelector('[data-overlay="grid"]')).toBeNull();
    act(() => {
      stores.ui.getState().setZoom(1);
      stores.ui.getState().setShowGrid(false);
    });
    expect(artboard.querySelector('[data-overlay="grid"]')).toBeNull();
  });

  /** A 100×60 rectangle centered at (100, 100), rotated 90°. */
  const rotatedRect = () =>
    updateNode(withShape(emptyDoc(), "r", { transform: { x: 100, y: 100, rotation: 90 } }), "r", {
      geometry: { width: 100, height: 60, rx: 0 },
    });

  it("shows 8 handles and a rotate knob for a single selection, the same size at every zoom", () => {
    const { stores, artboard } = setup(rotatedRect());
    const handles = () => artboard.querySelectorAll('[data-overlay="handles"] [data-handle]');
    expect(handles()).toHaveLength(0);
    act(() => stores.ui.getState().select(["r"]));
    expect([...handles()].map((h) => h.getAttribute("data-handle"))).toEqual([
      "rotate",
      ...["n", "ne", "e", "se", "s", "sw", "w", "nw"],
    ]);
    act(() => stores.ui.getState().setZoom(2));
    const e = artboard.querySelector('[data-handle="e"]')!;
    expect(e.getAttribute("width")).toBe("4"); // 8px on screen at 200%
    // Rotated 90°: the east handle sits below the center and resizes vertically.
    expect([Number(e.getAttribute("x")) + 2, Number(e.getAttribute("y")) + 2]).toEqual([100, 150]);
    expect((e as SVGElement).style.cursor).toBe("ns-resize");
    act(() => stores.ui.getState().setZoom(0.5));
    expect(artboard.querySelector('[data-handle="e"]')!.getAttribute("width")).toBe("16");
  });

  it("hides handles for multiple, locked or preview-mode selections", () => {
    const doc = withShape(rotatedRect(), "s", { transform: { x: 300 } });
    const { stores, artboard } = setup(doc);
    const count = () => artboard.querySelectorAll("[data-handle]").length;
    act(() => stores.ui.getState().select(["r", "s"]));
    expect(count()).toBe(0);
    act(() => stores.ui.getState().select(["r"]));
    expect(count()).toBe(9);
    act(() => stores.ui.getState().setMode("preview"));
    expect(count()).toBe(0);
    act(() => {
      stores.ui.getState().setMode("edit");
      stores.documents.getState().apply((d) => updateNode(d, "r", { locked: true }));
    });
    expect(count()).toBe(0);
  });

  it("dragging a handle resizes the shape; dragging the knob rotates it", () => {
    const { stores, artboard, drag, doc } = setup(rotatedRect());
    act(() => stores.ui.getState().select(["r"]));
    drag(artboard.querySelector('[data-handle="e"]')!, [100, 150], [100, 170]);
    const r = doc().nodes.r;
    expect(r.kind === "shape" && r.geometry).toMatchObject({ width: 120, height: 60 });
    expect(r.transform).toMatchObject({ x: 100, y: 110 });

    const knob = artboard.querySelector('[data-handle="rotate"]')!;
    drag(knob, [Number(knob.getAttribute("cx")), Number(knob.getAttribute("cy"))], [100, 0]);
    expect(doc().nodes.r.transform.rotation).toBeCloseTo(0);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(2);
  });

  it("dragging on empty canvas shows a marquee and selects what it touches", () => {
    const { stores, artboard, pointer } = setup(rotatedRect());
    pointer("pointerDown", artboard, [0, 0]);
    pointer("pointerMove", artboard, [90, 90]);
    expect(artboard.querySelector('[data-overlay="marquee"]')?.getAttribute("width")).toBe("90");
    expect(stores.ui.getState().selection).toEqual(["r"]);
    pointer("pointerUp", artboard, [90, 90]);
    expect(artboard.querySelector('[data-overlay="marquee"]')).toBeNull();
  });

  it("double-click enters a group, using the node under the first press", () => {
    let doc = withGroup(emptyDoc(), "g");
    doc = withShape(doc, "a", { parent: "g", transform: { x: 50, y: 50 } });
    const { stores, artboard, pointer } = setup(doc);
    const shape = artboard.querySelector('[data-node-id="a"]')!;
    pointer("pointerDown", shape, [50, 50]);
    pointer("pointerUp", artboard, [50, 50]);
    expect(stores.ui.getState().selection).toEqual(["g"]);
    // With pointer capture, the double-click itself targets the canvas.
    fireEvent.doubleClick(artboard, at(50, 50));
    expect(stores.ui.getState().selection).toEqual(["a"]);
  });

  it("clips the draft preview to the artboard, like the finished shape", () => {
    const { stores, artboard, pointer } = setup();
    act(() => stores.ui.getState().setTool("rect"));
    pointer("pointerDown", artboard, [350, 250]);
    pointer("pointerMove", artboard, [500, 400]);
    const draft = artboard.querySelector('[data-overlay="draft"]')!;
    const clip = draft.getAttribute("clip-path")!.match(/url\(#(.+)\)/)![1];
    const rect = draft.querySelector(`clipPath[id="${clip}"] rect`)!;
    expect([rect.getAttribute("width"), rect.getAttribute("height")]).toEqual(["400", "300"]);
    pointer("pointerUp", artboard, [500, 400]);
  });
});
