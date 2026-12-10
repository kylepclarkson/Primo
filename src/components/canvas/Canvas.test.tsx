// @vitest-environment jsdom
/**
 * The canvas's pointer wiring with real stores and tools. jsdom has no layout,
 * so the artboard's screen matrix is stubbed: artboard (x, y) is at client
 * (OFFSET + x * ZOOM, OFFSET + y * ZOOM).
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { updateNode } from "@/core/model/tree";
import { emptyDoc, withShape } from "@/core/testing";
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
});
