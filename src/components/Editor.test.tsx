// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createEditorStores } from "@/store/editor-stores";
import { emptyDoc, withShape } from "@/core/testing";
import { removeNodes, updateNode } from "@/core/model/tree";
import { shapes } from "@/core/shapes";
import type { PrimoDocument, ShapeNode } from "@/core/model/types";
import type { PathGeometry } from "@/core/shapes/path";
import { Editor } from "./Editor";

const shapeAt = (doc: PrimoDocument, id: string): ShapeNode => {
  const node = doc.nodes[id];
  if (node?.kind !== "shape") throw new Error(`${id} is not a shape`);
  return node;
};

const setup = (doc = emptyDoc()) => {
  const stores = createEditorStores(doc);
  render(<Editor stores={stores} />);
  return {
    stores,
    doc: () => stores.documents.getState().doc,
    undoSteps: () => stores.documents.temporal.getState().pastStates.length,
  };
};

/** Simulate typing a value into a field as one focused edit. */
function typeInto(input: HTMLElement, value: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe("<Editor />", () => {
  it("renders every editor region", () => {
    setup();
    for (const name of ["Toolbar", "Layers", "Canvas", "Inspector", "Timeline"]) {
      expect(screen.getByLabelText(name)).toBeDefined();
    }
  });

  it("renders the document's shapes on the artboard, tagged for hit testing", () => {
    setup(withShape(withShape(emptyDoc(), "a"), "b", { shape: "circle" }));
    const artboard = screen.getByRole("application", { name: "Artboard" });
    expect(artboard.querySelector('[data-node-id="a"]')?.tagName).toBe("rect");
    expect(artboard.querySelector('[data-node-id="b"]')?.tagName).toBe("circle");
  });
});

describe("Toolbar", () => {
  it("lists Select, the hand, every registry tool and the pen, and marks the active one", () => {
    const { stores } = setup();
    const toolbar = screen.getByRole("toolbar", { name: "Tools" });
    const labels = within(toolbar)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Select", "Hand", ...shapes.tools().map((t) => t.tool.label), "Pen"]);

    fireEvent.click(within(toolbar).getByRole("button", { name: "Star" }));
    expect(stores.ui.getState().tool).toBe("star");
    expect(within(toolbar).getByRole("button", { name: "Star" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("the Hand tool: its button, its H shortcut and the pan cursor over the canvas", () => {
    const { stores, doc } = setup(withShape(emptyDoc(), "a"));
    const before = doc();
    const hand = within(screen.getByRole("toolbar", { name: "Tools" })).getByRole("button", {
      name: "Hand",
    });
    expect(hand.getAttribute("title")).toBe("Hand (H)");
    fireEvent.click(hand);
    expect(stores.ui.getState().tool).toBe("hand");
    expect(hand.getAttribute("aria-pressed")).toBe("true");
    const viewport = screen.getByRole("application", { name: "Artboard" }).parentElement!
      .parentElement!;
    expect(viewport.getAttribute("data-pan")).toBe("ready");

    fireEvent.keyDown(document.body, { key: "v" });
    expect(stores.ui.getState().tool).toBe("select");
    expect(viewport.getAttribute("data-pan")).toBeNull();
    fireEvent.keyDown(document.body, { key: "h" });
    expect(stores.ui.getState().tool).toBe("hand");
    expect(hand.getAttribute("aria-pressed")).toBe("true");
    expect(doc()).toBe(before);
  });

  it("undo and redo buttons are enabled only when there is something to undo or redo", () => {
    const { stores } = setup();
    const undo = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redo = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect([undo.disabled, redo.disabled]).toEqual([true, true]);

    act(() => stores.documents.getState().apply((d) => withShape(d, "a")));
    expect(undo.disabled).toBe(false);
    fireEvent.click(undo);
    expect(stores.documents.getState().doc.root).toEqual([]);
    expect([undo.disabled, redo.disabled]).toEqual([true, false]);
    fireEvent.click(redo);
    expect(stores.documents.getState().doc.root).toEqual(["a"]);
  });

  it("zoom buttons change the zoom and show it", () => {
    const { stores } = setup();
    act(() => stores.ui.getState().setZoom(1));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(stores.ui.getState().zoom).toBe(1.5);
    expect(screen.getByText("150%")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(stores.ui.getState().zoom).toBe(1);
  });
});

describe("Inspector", () => {
  const selected = (doc = withShape(emptyDoc(), "a")) => {
    const h = setup(doc);
    act(() => h.stores.ui.getState().select(["a"]));
    return h;
  };
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

  it("shows artboard settings when nothing is selected, and they change the document", () => {
    const { doc, undoSteps } = setup();
    typeInto(field("Width"), "640");
    typeInto(field("Height"), "480");
    expect(doc().artboard).toMatchObject({ width: 640, height: 480 });
    expect(undoSteps()).toBe(2);

    fireEvent.click(field("Transparent"));
    expect(doc().artboard.background).toBe("#ffffff");
    typeInto(field("Background"), "#123456");
    expect(doc().artboard.background).toBe("#123456");

    typeInto(field("Size"), "25");
    fireEvent.click(field("Snap"));
    expect(doc().grid).toEqual({ size: 25, snap: false });
  });

  it("edits fill, stroke, stroke width and opacity", () => {
    const { doc } = selected();
    typeInto(field("Fill"), "#ff0000");
    typeInto(field("Stroke"), "none");
    typeInto(field("Stroke width"), "6");
    fireEvent.pointerDown(field("Opacity"));
    fireEvent.change(field("Opacity"), { target: { value: "0.4" } });
    fireEvent.pointerUp(field("Opacity"));
    expect(shapeAt(doc(), "a").style).toEqual({
      fill: "#ff0000",
      stroke: "none",
      strokeWidth: 6,
      opacity: 0.4,
    });
  });

  it("each focused edit is one undo step however many changes it makes", () => {
    const { doc, undoSteps } = selected();
    const input = field("Stroke width");
    fireEvent.focus(input);
    for (const v of ["1", "12", "3"]) fireEvent.change(input, { target: { value: v } });
    fireEvent.blur(input);
    expect(shapeAt(doc(), "a").style.strokeWidth).toBe(3);
    expect(undoSteps()).toBe(1);
  });

  it("ignores invalid values: colors that export would reject and out-of-range numbers", () => {
    const { doc, undoSteps } = selected();
    typeInto(field("Fill"), "red; } body {");
    typeInto(field("Stroke width"), "-3");
    typeInto(field("Width"), "abc");
    expect(undoSteps()).toBe(0);
    expect(shapeAt(doc(), "a").style.fill).not.toContain(";");
  });

  it("edits position, rotation, size and the shape's own parameters", () => {
    const { doc } = selected(withShape(emptyDoc(), "a", { shape: "star" }));
    typeInto(field("X"), "120");
    typeInto(field("Y"), "80");
    typeInto(field("Rotation"), "370");
    typeInto(field("Width"), "50");
    typeInto(field("Points"), "7");
    const node = doc().nodes.a;
    expect(node.transform).toMatchObject({ x: 120, y: 80, rotation: 10 });
    expect(node.kind === "shape" && node.geometry).toMatchObject({ width: 50, points: 7 });
  });

  it("the size arrows step by whole units (100 → 99, not 99.001)", () => {
    const { doc } = selected(withShape(emptyDoc(), "a", { shape: "circle" }));
    typeInto(field("Size"), "100");
    const input = field("Size");
    fireEvent.focus(input);
    input.stepDown();
    fireEvent.change(input, { target: { value: input.value } });
    fireEvent.blur(input);
    expect(input.value).toBe("99");
    expect(shapeAt(doc(), "a").geometry).toEqual({ r: 49.5 });
  });

  it("every number field's arrows step from a multiple of its step", () => {
    for (const shape of shapes.all()) {
      if (shape.type === "path") continue;
      selected(withShape(emptyDoc(), "a", { shape: shape.type }));
      for (const input of screen.getAllByRole("spinbutton") as HTMLInputElement[]) {
        if (input.min === "") continue;
        const steps = Number(input.min) / Number(input.step);
        expect(Math.abs(steps - Math.round(steps)), `${shape.type} ${input.id}`).toBeLessThan(1e-9);
      }
      cleanup();
    }
  });

  it("a fixed-aspect shape has one size field", () => {
    const { doc } = selected(withShape(emptyDoc(), "a", { shape: "circle" }));
    expect(screen.queryByLabelText("Width")).toBeNull();
    typeInto(field("Size"), "30");
    expect(shapeAt(doc(), "a").geometry).toEqual({ r: 15 });
  });

  it("a custom shape has a Closed box per piece, one undo step each; too few points disable it", () => {
    const pathGeometry = (g: unknown) => g as PathGeometry;
    // The example custom shape is one closed piece of 4 points.
    const { doc, undoSteps } = selected(withShape(emptyDoc(), "a", { shape: "path" }));
    const closed = field("Closed");
    expect(closed.checked).toBe(true);
    fireEvent.click(closed);
    expect(pathGeometry(shapeAt(doc(), "a").geometry).subpaths[0].closed).toBe(false);
    expect(field("Closed").checked).toBe(false);
    fireEvent.click(field("Closed"));
    expect(pathGeometry(shapeAt(doc(), "a").geometry).subpaths[0].closed).toBe(true);
    expect(undoSteps()).toBe(2);

    cleanup();
    // Two open pieces: a 2-point line can't close; the 3-point one can.
    const two = updateNode(withShape(emptyDoc(), "a", { shape: "path" }), "a", {
      geometry: {
        subpaths: [
          {
            nodes: [
              { x: -10, y: 0 },
              { x: 10, y: 0 },
            ],
            closed: false,
          },
          {
            nodes: [
              { x: -10, y: 10 },
              { x: 10, y: 10 },
              { x: 0, y: 20 },
            ],
            closed: false,
          },
        ],
        fillRule: "nonzero",
      },
    });
    selected(two);
    expect(field("Piece 1 closed").disabled).toBe(true);
    expect(screen.getByText("Needs 3 points")).toBeTruthy();
    expect(field("Piece 2 closed").disabled).toBe(false);
    expect(screen.queryByLabelText("Closed")).toBeNull();
  });

  it("styles every selected shape at once", () => {
    const h = setup(withShape(withShape(emptyDoc(), "a"), "b"));
    act(() => h.stores.ui.getState().select(["a", "b"]));
    expect(screen.getByText("2 selected")).toBeDefined();
    expect(screen.queryByLabelText("X")).toBeNull();
    typeInto(field("Fill"), "#00ff00");
    for (const id of ["a", "b"]) {
      const n = h.doc().nodes[id];
      expect(n.kind === "shape" && n.style.fill).toBe("#00ff00");
    }
    expect(h.undoSteps()).toBe(1);
  });

  it("updates when the selection's values change elsewhere (e.g. undo)", () => {
    const { stores } = selected();
    act(() =>
      stores.documents
        .getState()
        .apply((d) => updateNode(d, "a", { transform: { ...d.nodes.a.transform, x: 77 } })),
    );
    expect(field("X").value).toBe("77");
  });
});

describe("keyboard shortcuts on focused controls", () => {
  it("arrows and Backspace on the opacity slider don't move or delete the shape", () => {
    const { stores, doc } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const slider = screen.getByLabelText("Opacity");
    slider.focus();
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "Backspace" });
    expect(doc().nodes.a.transform.x).toBe(0);
    expect(doc().nodes.a).toBeDefined();
  });
});

describe("Inspector gestures always close", () => {
  it("when the focused field disappears (its shape is deleted)", () => {
    const { stores } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const input = screen.getByLabelText("Stroke width");
    act(() => input.focus());
    expect(stores.documents.getState().inGesture()).toBe(true);
    act(() => stores.documents.getState().apply((d) => removeNodes(d, ["a"])));
    expect(screen.queryByLabelText("Stroke width")).toBeNull();
    expect(stores.documents.getState().inGesture()).toBe(false);
  });

  it("when the pointer is released away from an unfocused slider", () => {
    const { stores, undoSteps } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const slider = screen.getByLabelText("Opacity");
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "0.5" } });
    fireEvent.change(slider, { target: { value: "0.3" } });
    expect(stores.documents.getState().inGesture()).toBe(true);
    fireEvent.pointerUp(document.body);
    expect(stores.documents.getState().inGesture()).toBe(false);
    expect(undoSteps()).toBe(1);
  });
});

describe("keyboard shortcuts", () => {
  it("run editor actions, but not while typing in a field", () => {
    const { stores, doc } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
    expect(doc().nodes.a.transform.x).toBe(10);

    fireEvent.keyDown(field("X"), { key: "Delete" });
    expect(doc().nodes.a).toBeDefined();
    fireEvent.keyDown(window, { key: "Delete" });
    expect(doc().nodes.a).toBeUndefined();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(doc().nodes.a).toBeDefined();
    fireEvent.keyDown(window, { key: "r" });
    expect(stores.ui.getState().tool).toBe("rect");
  });
});

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
