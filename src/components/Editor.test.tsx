// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createEditorStores } from "@/store/editor-stores";
import { emptyDoc, withShape } from "@/core/testing";
import { removeNodes, updateNode } from "@/core/model/tree";
import { shapes } from "@/core/shapes";
import type { PaintProp } from "@/core/model/paint";
import type { PrimoDocument, ShapeNode } from "@/core/model/types";
import type { PathGeometry } from "@/core/shapes/path";
import { estimateText, type TextGeometry } from "@/core/shapes/text";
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
  it("lists Select, the hand, the Shape menu, Line, Text and the pen, and marks the active one", () => {
    const { stores } = setup();
    const toolbar = screen.getByRole("toolbar", { name: "Tools" });
    const labels = within(toolbar)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Select", "Hand", "Rectangle", "More shapes", "Line", "Text", "Pen"]);

    fireEvent.click(within(toolbar).getByRole("button", { name: "Line" }));
    expect(stores.ui.getState().tool).toBe("line");
    expect(within(toolbar).getByRole("button", { name: "Line" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("the Shape menu lists every closed shape; picking one makes it the Shape button's", () => {
    const { stores } = setup();
    const toolbar = screen.getByRole("toolbar", { name: "Tools" });
    const more = within(toolbar).getByRole("button", { name: "More shapes" });
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Shapes" });
    const grouped = shapes.tools().filter((t) => t.tool.group === "shape");
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((i) => i.textContent),
    ).toEqual(grouped.map((t) => t.tool.label + (t.tool.shortcut?.toUpperCase() ?? "")));

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /Star/ }));
    expect(stores.ui.getState().tool).toBe("star");
    expect(screen.queryByRole("menu", { name: "Shapes" })).toBeNull();
    const star = within(toolbar).getByRole("button", { name: "Star" });
    expect(star.getAttribute("aria-pressed")).toBe("true");

    // The main part draws with the last shape, even after another tool.
    fireEvent.click(within(toolbar).getByRole("button", { name: "Select" }));
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);
    expect(stores.ui.getState().tool).toBe("star");
  });

  it("a shape's shortcut makes it the Shape button's", () => {
    setup();
    const toolbar = screen.getByRole("toolbar", { name: "Tools" });
    fireEvent.keyDown(window, { key: "o" });
    const ellipse = within(toolbar).getByRole("button", { name: "Ellipse" });
    expect(ellipse.getAttribute("aria-pressed")).toBe("true");
    expect(ellipse.getAttribute("title")).toBe("Ellipse (O)");
  });

  // A pointer click has `detail` 1; fireEvent.click's default (0) is a click from Enter or Space.
  const mouse = { detail: 1 };

  it("clicking the Shape button with its menu open closes the menu", () => {
    const { stores } = setup();
    fireEvent.click(screen.getByRole("button", { name: "More shapes" }), mouse);
    fireEvent.click(screen.getByRole("button", { name: "Rectangle" }), mouse);
    expect(stores.ui.getState().tool).toBe("rect");
    expect(screen.queryByRole("menu", { name: "Shapes" })).toBeNull();
  });

  it("closing the Shape menu with the mouse leaves focus alone, even if the keyboard opened it", () => {
    setup();
    const more = screen.getByRole("button", { name: "More shapes" });
    more.focus();
    fireEvent.keyDown(more, { key: "ArrowDown" });
    expect(screen.getByRole("menu", { name: "Shapes" })).toBeDefined();
    fireEvent.click(more, mouse);
    expect(screen.queryByRole("menu", { name: "Shapes" })).toBeNull();
    expect(document.activeElement).not.toBe(more);
  });

  it("with the Shape menu opened by the mouse, the arrows move into it, not the selection", () => {
    const { stores, doc } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const before = doc().nodes.a;
    fireEvent.click(screen.getByRole("button", { name: "More shapes" }), mouse);
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    const items = within(screen.getByRole("menu", { name: "Shapes" })).getAllByRole(
      "menuitemradio",
    );
    expect(document.activeElement).toBe(items[0]);
    expect(doc().nodes.a).toBe(before);
    // Now it's keyboard use: Esc gives focus back to ▾.
    fireEvent.keyDown(items[0], { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More shapes" }));
  });

  it("the Shape menu from the keyboard: ↓ opens on the current shape, arrows move, Esc returns", () => {
    const { stores } = setup();
    const more = screen.getByRole("button", { name: "More shapes" });
    more.focus();
    fireEvent.keyDown(more, { key: "ArrowDown" });
    const items = within(screen.getByRole("menu", { name: "Shapes" })).getAllByRole(
      "menuitemradio",
    );
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[items.length - 1]);
    fireEvent.keyDown(items[items.length - 1], { key: "Home" });
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Shapes" })).toBeNull();
    expect(document.activeElement).toBe(more);

    // Enter on an item (a click with no pointer press) picks it and returns focus.
    fireEvent.keyDown(more, { key: "ArrowDown" });
    const triangle = screen.getByRole("menuitemradio", { name: /Triangle/ });
    fireEvent.click(triangle, { detail: 0 });
    expect(stores.ui.getState().tool).toBe("triangle");
    expect(document.activeElement).toBe(more);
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
    // The wide toolbar's group (jsdom applies no container queries, so the
    // narrow toolbar's zoom menu is rendered too).
    expect(within(screen.getByRole("group", { name: "Zoom" })).getByText("150%")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(stores.ui.getState().zoom).toBe(1);
  });
});

describe("side panels", () => {
  const edge = (name: string) => screen.getByRole("separator", { name: `Resize ${name}` });
  const columns = () =>
    (screen.getByLabelText("Toolbar").parentElement as HTMLElement).style.gridTemplateColumns;
  const panels = (stores: ReturnType<typeof setup>["stores"]) => stores.ui.getState().panels;
  // jsdom's window is 1024 px wide: 1024 - 240 (canvas) - 2 (borders) = 782 px for both panels.
  const drag = (el: HTMLElement, fromX: number, toX: number) => {
    fireEvent.pointerDown(el, { button: 0, clientX: fromX, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: toX, pointerId: 1 });
    fireEvent.pointerUp(el, { clientX: toX, pointerId: 1 });
  };

  it("dragging each panel's inner edge resizes it within its limits, keeping the canvas's room", () => {
    const { stores, doc, undoSteps } = setup(withShape(emptyDoc(), "a"));
    const before = doc();
    expect(columns()).toBe("256px minmax(0px, 1fr) 272px");

    // The Layers panel's right edge: dragging right widens it.
    drag(edge("layers"), 256, 356);
    expect(panels(stores).layers.size).toBe(356);
    expect(columns()).toBe("356px minmax(0px, 1fr) 272px");
    drag(edge("layers"), 356, 2000);
    expect(panels(stores).layers.size).toBe(480); // its maximum
    drag(edge("layers"), 480, -2000);
    expect(panels(stores).layers.size).toBe(160); // its minimum

    // The Inspector's left edge: dragging left widens it, up to what leaves the canvas 240 px.
    drag(edge("inspector"), 800, 700);
    expect(panels(stores).inspector.size).toBe(372);
    act(() => stores.ui.getState().setPanelSize("layers", 400));
    drag(edge("inspector"), 700, -2000);
    expect(panels(stores).inspector.size).toBe(782 - 400);
    expect(columns()).toBe("400px minmax(0px, 1fr) 382px");

    expect(doc()).toBe(before);
    expect(undoSteps()).toBe(0);
  });

  it("the edges are separators that work from the keyboard, without nudging the selection", () => {
    const { stores, doc } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const before = doc();
    const layers = edge("layers");
    expect(layers.getAttribute("aria-orientation")).toBe("vertical");
    expect(layers.getAttribute("aria-valuenow")).toBe("256");
    expect([layers.getAttribute("aria-valuemin"), layers.getAttribute("aria-valuemax")]).toEqual([
      "160",
      "480",
    ]);
    fireEvent.keyDown(layers, { key: "ArrowRight" });
    expect(panels(stores).layers.size).toBe(272);
    expect(layers.getAttribute("aria-valuenow")).toBe("272");
    fireEvent.keyDown(layers, { key: "ArrowLeft", shiftKey: true });
    expect(panels(stores).layers.size).toBe(208);
    fireEvent.keyDown(layers, { key: "End" });
    expect(panels(stores).layers.size).toBe(480);
    fireEvent.keyDown(layers, { key: "Home" });
    expect(panels(stores).layers.size).toBe(160);

    // On the Inspector's left edge, ← moves the edge left: wider.
    fireEvent.keyDown(edge("inspector"), { key: "ArrowLeft" });
    expect(panels(stores).inspector.size).toBe(288);
    fireEvent.keyDown(edge("inspector"), { key: "ArrowRight" });
    expect(panels(stores).inspector.size).toBe(272);
    expect(doc()).toBe(before);
  });

  it("collapses to a strip and expands again: header button, strip button, double-click, Enter", () => {
    const { stores, undoSteps } = setup(withShape(emptyDoc(), "a"));
    const layersPanel = screen.getByRole("complementary", { name: "Layers" });
    fireEvent.click(within(layersPanel).getByRole("button", { name: "Collapse layers" }));
    expect(panels(stores).layers).toEqual({ size: 256, collapsed: true });
    expect(columns()).toBe("32px minmax(0px, 1fr) 272px");
    // The content is hidden but kept, and the strip's button opens it again.
    expect(within(layersPanel).queryByRole("tree")).toBeNull();
    expect(layersPanel.querySelector('[role="tree"]')).not.toBeNull();
    expect(edge("layers").getAttribute("aria-valuenow")).toBe("0");
    const expand = within(layersPanel).getByRole("button", { name: "Expand layers" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    expect(panels(stores).layers.collapsed).toBe(false);
    expect(within(layersPanel).getByRole("tree")).toBeDefined();

    fireEvent.doubleClick(edge("inspector"));
    expect(panels(stores).inspector.collapsed).toBe(true);
    expect(columns()).toBe("256px minmax(0px, 1fr) 32px");
    fireEvent.keyDown(edge("inspector"), { key: "Enter" });
    expect(panels(stores).inspector.collapsed).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Collapse inspector" }));
    fireEvent.click(screen.getByRole("button", { name: "Expand inspector" }));
    expect(panels(stores).inspector).toEqual({ size: 272, collapsed: false });

    // Dragging a collapsed edge opens the panel from its smallest width.
    fireEvent.doubleClick(edge("layers"));
    drag(edge("layers"), 32, 82);
    expect(panels(stores).layers).toEqual({ size: 210, collapsed: false });
    expect(undoSteps()).toBe(0);
  });

  it("collapsing the Inspector mid-edit keeps the edit, as one undo step", () => {
    const { stores, doc, undoSteps } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const input = screen.getByLabelText("Stroke width") as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: "9" } });
    // jsdom doesn't move focus on a click: the panel blurs the field itself.
    fireEvent.click(screen.getByRole("button", { name: "Collapse inspector" }));
    expect(document.activeElement).not.toBe(input);
    expect(shapeAt(doc(), "a").style.strokeWidth).toBe(9);
    expect(undoSteps()).toBe(1);
    expect(stores.documents.getState().inGesture()).toBe(false);
  });

  it("a narrower window squeezes both panels so the canvas keeps its minimum width", () => {
    const { stores } = setup();
    const width = window.innerWidth;
    try {
      act(() => {
        window.innerWidth = 700;
        window.dispatchEvent(new Event("resize"));
      });
      // 700 - 240 - 2 = 458 for 256 + 272: each gives up its share of the 70 px.
      expect(columns()).toBe("196px minmax(0px, 1fr) 262px");
      expect(panels(stores).layers.size).toBe(256); // the chosen widths are kept
      // A drag starts from the width as shown.
      drag(edge("layers"), 196, 186);
      expect(panels(stores).layers.size).toBe(186);
      expect(columns()).toBe("186px minmax(0px, 1fr) 262px");
    } finally {
      act(() => {
        window.innerWidth = width;
        window.dispatchEvent(new Event("resize"));
      });
    }
  });
});

describe("Inspector", () => {
  const selected = (doc = withShape(emptyDoc(), "a")) => {
    const h = setup(doc);
    act(() => h.stores.ui.getState().select(["a"]));
    return h;
  };
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  /** A text shape's Text field (the toolbar's Text tool has the same name). */
  const textBox = () => screen.getByRole("textbox", { name: "Text" }) as HTMLInputElement;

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

  it("aligns one layer to the artboard, and several to their bounds, one undo step each", () => {
    let start = withShape(emptyDoc(), "a", { transform: { x: 100, y: 100 } });
    start = withShape(start, "b", { transform: { x: 300, y: 250 } });
    start = withShape(start, "c", { transform: { x: 200, y: 400 } });
    const { stores, doc, undoSteps } = selected(start);
    const align = () => within(screen.getByRole("group", { name: "Align" }));
    // The example rect is 80×50.
    fireEvent.click(align().getByRole("button", { name: "Align left edges to the artboard" }));
    expect(doc().nodes.a.transform.x).toBe(40);
    expect(align().queryByRole("button", { name: "Distribute horizontally" })).toBeNull();

    act(() => stores.ui.getState().select(["a", "b"]));
    expect(align().getByRole("button", { name: "Distribute horizontally" })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(align().getByRole("button", { name: "Align bottom edges" }));
    expect(doc().nodes.a.transform.y).toBe(250);

    act(() => stores.ui.getState().select(["a", "b", "c"]));
    fireEvent.click(align().getByRole("button", { name: "Distribute horizontally" }));
    expect(doc().nodes.c.transform.x).toBe(170);
    expect(undoSteps()).toBe(3);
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

  it("a text shape edits its text, size, font, weight and anchor, keeping its anchored end still", () => {
    const start = withShape(emptyDoc(), "a", { shape: "text", transform: { x: 100, y: 100 } });
    const { doc, undoSteps } = selected(
      updateNode(start, "a", { geometry: { ...shapes.get("text").example(), anchor: "start" } }),
    );
    expect(screen.queryByLabelText("Size")).toBeNull();
    expect(screen.queryByLabelText("Width")).toBeNull();
    const left = () => {
      const node = shapeAt(doc(), "a");
      return node.transform.x + shapes.get("text").bounds(node.geometry).x;
    };
    const before = left();
    typeInto(textBox(), "A longer label");
    expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "A longer label" });
    expect(left()).toBeCloseTo(before, 9);
    typeInto(field("Font size"), "48");
    fireEvent.change(field("Font"), { target: { value: "monospace" } });
    fireEvent.click(screen.getByRole("radio", { name: "Bold" }));
    fireEvent.click(screen.getByRole("radio", { name: "End" }));
    expect(shapeAt(doc(), "a").geometry).toMatchObject({
      content: "A longer label",
      fontSize: 48,
      fontFamily: "monospace",
      fontWeight: "bold",
      anchor: "end",
    });
    expect(left()).toBeCloseTo(before, 9);
    // Each edit measured it again.
    const g = shapeAt(doc(), "a").geometry as TextGeometry;
    expect(g.width).toBe(estimateText(g).width);
    expect(undoSteps()).toBe(5);
  });

  describe("the Inspector's Text field typed blank", () => {
    const blanked = () => {
      const h = selected(withShape(emptyDoc(), "a", { shape: "text" }));
      const input = textBox();
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: "Hi" } });
      fireEvent.change(input, { target: { value: " \t " } });
      return { ...h, input };
    };
    const hidden = () =>
      [...document.querySelectorAll("style")].some((el) =>
        el.textContent?.includes('text[data-node-id="a"]'),
      );

    it("hides the text on the canvas meanwhile, then deletes it once left, as one undo step", () => {
      const { stores, doc, undoSteps, input } = blanked();
      expect(hidden()).toBe(true);
      fireEvent.blur(input);
      expect("a" in doc().nodes).toBe(false);
      expect(stores.ui.getState()).toMatchObject({ selection: [], textDraft: null });
      expect(hidden()).toBe(false);
      expect(undoSteps()).toBe(1);
      act(() => stores.documents.getState().undo());
      expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "Text" });
    });

    it("deletes it on Enter too", () => {
      const { doc, input } = blanked();
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.blur(input); // Enter blurs the field in a browser
      expect("a" in doc().nodes).toBe(false);
    });

    it("Escape brings the old text back, shown again on the canvas, with no undo step", () => {
      const { doc, undoSteps, input } = blanked();
      fireEvent.keyDown(input, { key: "Escape" });
      fireEvent.blur(input);
      expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "Text" });
      expect(hidden()).toBe(false);
      expect(undoSteps()).toBe(0);
    });
  });

  describe("text typed on the canvas", () => {
    const editing = () => {
      const h = selected(withShape(emptyDoc(), "a", { shape: "text" }));
      act(() => h.stores.ui.getState().enterTextEdit("a"));
      const canvasField = screen.getByRole("textbox", { name: "Edit text" });
      return { ...h, canvasField };
    };

    it("shows in the Inspector as it's typed, blank included", () => {
      const { canvasField } = editing();
      fireEvent.change(canvasField, { target: { value: "Hi" } });
      expect(textBox().value).toBe("Hi");
      fireEvent.change(canvasField, { target: { value: " " } });
      expect(textBox().value).toBe(" ");
    });

    it("left blank, deletes the text when it's finished, as one undo step that undo takes back", () => {
      const { stores, doc, undoSteps, canvasField } = editing();
      fireEvent.change(canvasField, { target: { value: "Hi" } });
      fireEvent.change(canvasField, { target: { value: "  " } });
      fireEvent.keyDown(canvasField, { key: "Enter" });
      expect("a" in doc().nodes).toBe(false);
      expect(stores.ui.getState()).toMatchObject({ textEdit: null, selection: [] });
      expect(undoSteps()).toBe(1);
      act(() => stores.documents.getState().undo());
      expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "Text" });
    });

    it("left blank, is deleted when the field loses focus too", () => {
      const { doc, canvasField } = editing();
      fireEvent.change(canvasField, { target: { value: " " } });
      fireEvent.blur(canvasField);
      expect("a" in doc().nodes).toBe(false);
    });

    it("left blank, Escape still brings the old text back", () => {
      const { doc, undoSteps, canvasField } = editing();
      fireEvent.change(canvasField, { target: { value: " " } });
      fireEvent.keyDown(canvasField, { key: "Escape" });
      expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "Text" });
      expect(textBox().value).toBe("Text");
      expect(undoSteps()).toBe(0);
    });
  });

  it("Escape in the Text field takes back what was typed, leaving no undo step", () => {
    const { doc, undoSteps } = selected(withShape(emptyDoc(), "a", { shape: "text" }));
    const input = textBox();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "oops" } });
    expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "oops" });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(shapeAt(doc(), "a").geometry).toMatchObject({ content: "Text" });
    expect(undoSteps()).toBe(0);
    expect(input.value).toBe("Text");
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

/** Shared by the gradient fill and stroke tests: shape "a", selected. */
const selectedA = (doc = withShape(emptyDoc(), "a")) => {
  const h = setup(doc);
  act(() => h.stores.ui.getState().select(["a"]));
  return h;
};
/** A choice in the Inspector's "Fill type" or "Stroke type". */
const kindIn = (paint: "Fill" | "Stroke", name: string) =>
  within(screen.getByRole("radiogroup", { name: `${paint} type` })).getByRole("radio", { name });
const paintGradient = (doc: PrimoDocument, prop: PaintProp, id = "a") => {
  const paint = shapeAt(doc, id).style[prop];
  if (typeof paint === "string") throw new Error("expected a gradient");
  return paint;
};
/** A stop bar (by its accessible name), laid out 200px wide from x = 0. */
const layOutBar = (name: string) => {
  const el = screen.getByRole("group", { name });
  el.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
  return el;
};
/** Give "a" a `prop` keyframe with one value per stop of its two-stop gradient, and select it. */
const keyStops = (stores: ReturnType<typeof setup>["stores"], prop: PaintProp) => {
  act(() =>
    stores.documents.getState().apply((d) =>
      updateNode(d, "a", {
        animation: {
          ...d.nodes.a.animation,
          tracks: [
            {
              prop,
              keyframes: [
                {
                  id: "k1",
                  offset: 1,
                  value: [
                    { color: "#000000", opacity: 1 },
                    { color: "#ffffff", opacity: 1 },
                  ],
                },
              ],
            },
          ],
        },
      }),
    ),
  );
  act(() => stores.ui.getState().selectKeyframe({ nodeId: "a", prop, id: "k1" }));
};

describe("gradient fills in the Inspector", () => {
  const selected = selectedA;
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  const fillOf = (doc: PrimoDocument) => shapeAt(doc, "a").style.fill;
  const gradientOf = (doc: PrimoDocument) => paintGradient(doc, "fill");
  const kind = (name: string) => kindIn("Fill", name);
  const handles = () =>
    within(screen.getByRole("group", { name: "Gradient stops" })).getAllByRole("button");
  const bar = () => layOutBar("Gradient stops");

  it("switches the fill between solid, linear and radial, one undo step each", () => {
    const { doc, undoSteps } = selected();
    expect(kind("Solid").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(kind("Linear"));
    expect(gradientOf(doc())).toMatchObject({
      kind: "linear",
      stops: [{ color: "#6366f1" }, { offset: 1 }],
    });
    expect(screen.queryByLabelText("Fill")).toBeNull();
    expect(handles().map((h) => h.getAttribute("aria-label"))).toEqual([
      "Stop 1 at 0%",
      "Stop 2 at 100%",
    ]);
    expect(screen.queryByLabelText("Spread")).toBeNull();

    fireEvent.click(kind("Radial"));
    expect(gradientOf(doc()).kind).toBe("radial");
    fireEvent.change(field("Spread"), { target: { value: "reflect" } });
    typeInto(field("Radius"), "25");
    typeInto(field("Focus X"), "30");
    expect(gradientOf(doc())).toMatchObject({
      spread: "reflect",
      radius: 0.25,
      focus: { x: 0.3, y: 0.5 },
    });

    fireEvent.click(kind("Solid"));
    expect(fillOf(doc())).toBe("#6366f1");
    expect(field("Fill").value).toBe("#6366f1");
    expect(undoSteps()).toBe(6);
  });

  it("adds a stop where the bar is clicked and drags it, as one undo step", () => {
    const { doc, undoSteps } = selected();
    fireEvent.click(kind("Linear"));
    const before = undoSteps();
    fireEvent.pointerDown(bar(), { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(bar(), { clientX: 150, pointerId: 1 });
    fireEvent.pointerUp(bar(), { clientX: 150, pointerId: 1 });
    expect(gradientOf(doc()).stops.map((s) => s.offset)).toEqual([0, 0.75, 1]);
    expect(undoSteps()).toBe(before + 1);
    expect(handles()[1].getAttribute("aria-pressed")).toBe("true");
    expect(field("Stop position").value).toBe("75");

    // Dragging a stop past another keeps them in order, and it stays selected.
    fireEvent.pointerDown(handles()[1], { button: 0, clientX: 150, pointerId: 1 });
    fireEvent.pointerMove(bar(), { clientX: 10, pointerId: 1 });
    fireEvent.pointerUp(bar(), { clientX: 10, pointerId: 1 });
    expect(gradientOf(doc()).stops.map((s) => s.offset)).toEqual([0, 0.05, 1]);
    expect(field("Stop position").value).toBe("5");
    expect(undoSteps()).toBe(before + 2);
  });

  it("edits the selected stop, and the keyboard moves and removes stops", () => {
    const { doc, stores } = selected();
    fireEvent.click(kind("Linear"));
    fireEvent.click(handles()[1]);
    typeInto(field("Stop color"), "#00ff00");
    typeInto(field("Stop color"), "none"); // not a stop color: ignored
    fireEvent.change(field("Stop opacity"), { target: { value: "0.5" } });
    expect(gradientOf(doc()).stops[1]).toEqual({ offset: 1, color: "#00ff00", opacity: 0.5 });

    fireEvent.click(screen.getByRole("button", { name: "Add stop" }));
    expect(gradientOf(doc()).stops).toHaveLength(3);
    const handle = handles()[2];
    act(() => handle.focus());
    fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
    expect(gradientOf(doc()).stops.map((s) => s.offset)).toEqual([0, 0.5, 0.9]);
    // Delete removes the stop, not the shape; never below two stops.
    fireEvent.keyDown(handles()[2], { key: "Delete" });
    fireEvent.keyDown(handles()[1], { key: "Delete" });
    expect(gradientOf(doc()).stops).toHaveLength(2);
    expect(doc().nodes.a).toBeDefined();
    expect(screen.getByRole("button", { name: "Remove stop" }).hasAttribute("disabled")).toBe(true);
    act(() => (document.activeElement as HTMLElement).blur());
    expect(stores.documents.getState().inGesture()).toBe(false);
  });

  it("sets the angle by number or preset", () => {
    const { doc } = selected();
    fireEvent.click(kind("Linear"));
    typeInto(field("Angle"), "-90");
    expect(gradientOf(doc())).toMatchObject({ angle: 270 });
    expect(screen.getByRole("button", { name: "Angle 270°" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Angle 45°" }));
    expect(gradientOf(doc())).toMatchObject({ angle: 45 });
  });

  it("asks before a type change removes the fill animation", () => {
    let start = withShape(emptyDoc(), "a");
    start = updateNode(start, "a", {
      animation: {
        ...start.nodes.a.animation,
        tracks: [{ prop: "fill", keyframes: [{ id: "k1", offset: 0.5, value: "#ff0000" }] }],
      },
    });
    const { doc, stores } = selected(start);
    act(() => stores.ui.getState().selectKeyframe({ nodeId: "a", prop: "fill", id: "k1" }));
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      fireEvent.click(kind("Linear"));
      expect(fillOf(doc())).toBe("#6366f1");
      fireEvent.click(kind("Linear"));
      const message = "Changing the fill type removes the fill animation (1 keyframe). Continue?";
      expect(confirm.mock.calls).toEqual([[message], [message]]);
    } finally {
      confirm.mockRestore();
    }
    expect(gradientOf(doc()).kind).toBe("linear");
    expect(doc().nodes.a.animation.tracks).toEqual([]);
    expect(stores.ui.getState().keyframe).toBeNull();
  });

  it("a gradient fill keyframe is edited stop by stop", () => {
    const { doc, stores } = selected();
    fireEvent.click(kind("Linear"));
    keyStops(stores, "fill");
    typeInto(field("Stop 2"), "#123456");
    fireEvent.change(field("Stop 1 opacity"), { target: { value: "0.2" } });
    expect(doc().nodes.a.animation.tracks[0].keyframes[0].value).toEqual([
      { color: "#000000", opacity: 0.2 },
      { color: "#123456", opacity: 1 },
    ]);
    // Adding a stop gives the keyframe a value for it too.
    fireEvent.click(screen.getByRole("button", { name: "Add stop" }));
    expect(doc().nodes.a.animation.tracks[0].keyframes[0].value).toHaveLength(3);
    expect(screen.getByLabelText("Stop 3")).toBeDefined();
  });
});

describe("gradient strokes in the Inspector", () => {
  const selected = selectedA;
  const strokeOf = (doc: PrimoDocument, id = "a") => shapeAt(doc, id).style.stroke;
  const gradientOf = (doc: PrimoDocument) => paintGradient(doc, "stroke");
  const strokeBar = () => layOutBar("Stroke Gradient stops");

  it("switches the stroke to a gradient, with its own editor beside the fill's", () => {
    const { doc, undoSteps } = selected();
    fireEvent.click(kindIn("Stroke", "Linear"));
    expect(gradientOf(doc())).toMatchObject({ kind: "linear", stops: [{ color: "#1e1b4b" }, {}] });
    expect(screen.queryByLabelText("Stroke")).toBeNull();
    // The fill is still a color; then both are gradients, each with its own names.
    expect((screen.getByLabelText("Fill") as HTMLInputElement).value).toBe("#6366f1");
    fireEvent.click(kindIn("Fill", "Radial"));
    expect(screen.getByRole("group", { name: "Gradient stops" })).toBeDefined();
    typeInto(screen.getByLabelText("Stroke Angle"), "90");
    expect(gradientOf(doc())).toMatchObject({ angle: 90 });
    fireEvent.click(screen.getByRole("button", { name: "Stroke Angle 180°" }));
    expect(gradientOf(doc())).toMatchObject({ angle: 180 });
    typeInto(screen.getByLabelText("Stroke Stop color"), "#00ff00");
    expect(gradientOf(doc()).stops[0].color).toBe("#00ff00");
    // The fill's gradient wasn't touched.
    expect(shapeAt(doc(), "a").style.fill).toMatchObject({ kind: "radial", radius: 0.5 });

    fireEvent.click(kindIn("Stroke", "Solid"));
    expect(strokeOf(doc())).toBe("#00ff00");
    expect(undoSteps()).toBe(6);
  });

  it("dragging on the stroke's bar while a fill field has focus is one undo step", () => {
    const { doc, stores, undoSteps } = selected();
    fireEvent.click(kindIn("Stroke", "Linear"));
    const fill = screen.getByLabelText("Fill");
    act(() => fill.focus());
    fireEvent.focus(fill);
    const before = undoSteps();
    fireEvent.pointerDown(strokeBar(), { button: 0, clientX: 100, pointerId: 1 });
    // A browser then moves focus off the field (jsdom has no default actions).
    act(() => fill.blur());
    fireEvent.pointerMove(strokeBar(), { clientX: 120, pointerId: 1 });
    fireEvent.pointerMove(strokeBar(), { clientX: 150, pointerId: 1 });
    fireEvent.pointerUp(strokeBar(), { clientX: 150, pointerId: 1 });
    expect(gradientOf(doc()).stops.map((s) => s.offset)).toEqual([0, 0.75, 1]);
    expect(undoSteps()).toBe(before + 1);
    expect(stores.documents.getState().inGesture()).toBe(false);
  });

  it("asks before a type change removes the stroke animation", () => {
    let start = withShape(emptyDoc(), "a");
    start = updateNode(start, "a", {
      animation: {
        ...start.nodes.a.animation,
        tracks: [{ prop: "stroke", keyframes: [{ id: "k1", offset: 0.5, value: "#ff0000" }] }],
      },
    });
    const { doc, stores } = selected(start);
    act(() => stores.ui.getState().selectKeyframe({ nodeId: "a", prop: "stroke", id: "k1" }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(kindIn("Stroke", "Radial"));
      expect(confirm.mock.calls).toEqual([
        ["Changing the stroke type removes the stroke animation (1 keyframe). Continue?"],
      ]);
    } finally {
      confirm.mockRestore();
    }
    expect(gradientOf(doc()).kind).toBe("radial");
    expect(doc().nodes.a.animation.tracks).toEqual([]);
    expect(stores.ui.getState().keyframe).toBeNull();
  });

  it("a stroke color set on a mixed selection leaves the gradient stroke alone", () => {
    const h = setup(withShape(withShape(emptyDoc(), "a"), "b"));
    // "b" first gets a gradient stroke on its own.
    act(() => h.stores.ui.getState().select(["b"]));
    fireEvent.click(kindIn("Stroke", "Linear"));
    const gradient = strokeOf(h.doc(), "b");
    // With "a" first, the Inspector shows a's solid stroke.
    act(() => h.stores.ui.getState().select(["a", "b"]));
    typeInto(screen.getByLabelText("Stroke"), "#ff0000");
    expect(strokeOf(h.doc(), "a")).toBe("#ff0000");
    expect(strokeOf(h.doc(), "b")).toEqual(gradient);
  });

  it("a gradient stroke keyframe is edited stop by stop", () => {
    const { doc, stores } = selected();
    fireEvent.click(kindIn("Stroke", "Linear"));
    keyStops(stores, "stroke");
    typeInto(screen.getByLabelText("Stop 2"), "#123456");
    expect(doc().nodes.a.animation.tracks[0].keyframes[0].value).toEqual([
      { color: "#000000", opacity: 1 },
      { color: "#123456", opacity: 1 },
    ]);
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

  it("Space: a tap toggles play when it comes up; held, it pans instead", () => {
    const { stores } = setup(withShape(emptyDoc(), "a"));
    const playing = () => stores.playback.getState().playing;
    const viewport = screen.getByRole("application", { name: "Artboard" }).parentElement!
      .parentElement!;

    // Cancelled, so the page doesn't scroll; play waits for the key-up.
    expect(fireEvent.keyDown(window, { key: " " })).toBe(false);
    expect(playing()).toBe(false);
    expect(viewport.getAttribute("data-pan")).toBe("ready");
    // Auto-repeat while held changes nothing.
    fireEvent.keyDown(window, { key: " ", repeat: true });
    fireEvent.keyUp(window, { key: " " });
    expect(playing()).toBe(true);
    expect(viewport.getAttribute("data-pan")).toBeNull();
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyUp(window, { key: " " });
    expect(playing()).toBe(false);

    // Held with a drag on the canvas: it pans, and play doesn't toggle.
    HTMLElement.prototype.setPointerCapture ??= () => {};
    fireEvent.keyDown(window, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, pointerId: 3, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(viewport, { button: 0, pointerId: 3, clientX: 10, clientY: 10 });
    fireEvent.keyUp(window, { key: " " });
    expect(playing()).toBe(false);
    expect(stores.ui.getState().spacePan).toBeNull();

    // Held while clicking a button, or pressing another key: not a tap.
    fireEvent.keyDown(window, { key: " " });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Zoom in" }), { button: 0 });
    fireEvent.keyUp(window, { key: " " });
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyDown(window, { key: "v" });
    fireEvent.keyUp(window, { key: " " });
    expect(playing()).toBe(false);

    // A press that can't start a pan (one is already going) still counts.
    fireEvent.pointerDown(viewport, { button: 1, pointerId: 4, clientX: 10, clientY: 10 });
    fireEvent.keyDown(window, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, pointerId: 5, clientX: 10, clientY: 10 });
    fireEvent.keyUp(window, { key: " " });
    fireEvent.pointerUp(viewport, { button: 1, pointerId: 4, clientX: 10, clientY: 10 });
    expect(playing()).toBe(false);

    // Let go in a field that took focus meanwhile: nothing plays.
    act(() => stores.ui.getState().select(["a"]));
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyUp(field("X"), { key: " " });
    expect(playing()).toBe(false);
    expect(stores.ui.getState().spacePan).toBeNull();

    // Leaving the window while it's down: no key-up comes, and nothing plays.
    fireEvent.keyDown(window, { key: " " });
    fireEvent.blur(window);
    expect(stores.ui.getState().spacePan).toBeNull();
    fireEvent.keyUp(window, { key: " " });
    expect(playing()).toBe(false);

    // Typing a space in a field is left alone.
    const name = field("X");
    expect(fireEvent.keyDown(name, { key: " " })).toBe(true);
    fireEvent.keyUp(name, { key: " " });
    expect(stores.ui.getState().spacePan).toBeNull();
    expect(playing()).toBe(false);
  });

  it("Shift+2 and the toolbar button zoom to the selection", () => {
    const { stores } = setup(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }));
    const button = screen.getByRole("button", { name: "Zoom to selection" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.keyDown(window, { key: "@", code: "Digit2", shiftKey: true });
    expect(stores.ui.getState().frame).toBeNull();
    act(() => stores.ui.getState().select(["a"]));
    expect(button.disabled).toBe(false);
    fireEvent.keyDown(window, { key: "@", code: "Digit2", shiftKey: true });
    expect(stores.ui.getState().frame?.request).toBe(1);
    fireEvent.click(button);
    expect(stores.ui.getState().frame?.request).toBe(2);
  });

  it("the narrow toolbar's zoom menu: shows the zoom, and holds every zoom action", () => {
    const { stores } = setup(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }));
    act(() => stores.ui.getState().setZoom(1));
    const zoomButton = screen.getByRole("button", { name: "Zoom, 100%" });
    const choose = (name: string) => {
      fireEvent.click(zoomButton);
      fireEvent.click(within(screen.getByRole("menu", { name: "Zoom" })).getByText(name));
      expect(screen.queryByRole("menu", { name: "Zoom" })).toBeNull();
    };

    choose("Zoom in");
    expect(stores.ui.getState().zoom).toBeGreaterThan(1);
    expect(zoomButton.getAttribute("aria-label")).toBe(
      `Zoom, ${Math.round(stores.ui.getState().zoom * 100)}%`,
    );
    choose("Zoom out");
    expect(stores.ui.getState().zoom).toBe(1);
    const fits = stores.ui.getState().fitRequests;
    choose("Fit to window");
    expect(stores.ui.getState().fitRequests).toBe(fits + 1);

    fireEvent.click(zoomButton);
    const toSelection = screen.getByRole("menuitem", { name: /Zoom to selection/ });
    expect((toSelection as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(zoomButton);
    act(() => stores.ui.getState().select(["a"]));
    const before = stores.ui.getState().frame?.request ?? 0;
    choose("Zoom to selection");
    expect(stores.ui.getState().frame?.request).toBe(before + 1);
  });

  it("the zoom menu, opened by the mouse, takes the arrows rather than nudging the selection", () => {
    const { stores, doc } = setup(withShape(emptyDoc(), "a"));
    act(() => stores.ui.getState().select(["a"]));
    const before = doc().nodes.a;
    const zoomButton = screen.getByRole("button", { name: /^Zoom, / });
    fireEvent.click(zoomButton, { detail: 1 });
    fireEvent.keyDown(document.body, { key: "End" });
    const items = within(screen.getByRole("menu", { name: "Zoom" })).getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[items.length - 1]);
    // Keys now go to the focused item, and the menu's own handler moves on.
    fireEvent.keyDown(items[items.length - 1], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[0]);
    expect(doc().nodes.a).toBe(before);
    fireEvent.click(zoomButton, { detail: 1 });
    expect(screen.queryByRole("menu", { name: "Zoom" })).toBeNull();
    expect(document.activeElement).not.toBe(zoomButton);
  });

  it("copy and paste: the keys wait for the clipboard event, and work without one", () => {
    vi.useFakeTimers();
    try {
      const { stores, doc } = setup(withShape(emptyDoc(), "a"));
      act(() => stores.ui.getState().select(["a"]));
      // Not cancelled, so the browser goes on to send its copy event.
      expect(fireEvent.keyDown(window, { key: "c", ctrlKey: true })).toBe(true);
      const copy = new Event("copy", { bubbles: true, cancelable: true }) as ClipboardEvent;
      let written = "";
      Object.defineProperty(copy, "clipboardData", {
        value: { setData: (_: string, text: string) => (written = text) },
      });
      act(() => void window.dispatchEvent(copy));
      expect(copy.defaultPrevented).toBe(true);
      expect(written).toContain('"primo/nodes"');

      // jsdom sends no paste event, so the key falls back to this tab's clipboard.
      fireEvent.keyDown(window, { key: "v", ctrlKey: true });
      act(() => void vi.runAllTimers());
      expect(doc().root).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
