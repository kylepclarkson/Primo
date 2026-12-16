// @vitest-environment jsdom
/**
 * The canvas's pointer wiring with real stores and tools. jsdom has no layout,
 * so the artboard's screen matrix is stubbed: artboard (x, y) is at client
 * (OFFSET + x * ZOOM, OFFSET + y * ZOOM).
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { boundsIn } from "@/core/model/selectors";
import { updateNode } from "@/core/model/tree";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { EditorStoresProvider } from "@/store/react";
import {
  HAND_TOOL,
  MAX_ZOOM,
  MIN_ZOOM,
  PATH_EDIT_TOOL,
  PEN_TOOL,
  SELECT_TOOL,
} from "@/store/ui-store";
import { createShapeNode } from "@/core/model/defaults";
import { addNode } from "@/core/model/tree";
import { shapes } from "@/core/shapes";
import { Canvas, POSE_CUE } from "./Canvas";

const ZOOM = 2;
const OFFSET = 100;

beforeAll(() => {
  const proto = window.SVGElement.prototype as unknown as Record<string, unknown>;
  proto.getScreenCTM = () => ({ a: ZOOM, b: 0, c: 0, d: ZOOM, e: OFFSET, f: OFFSET });
  proto.setPointerCapture = () => {};
  // The scrolling viewport captures the pointer while panning.
  (window.HTMLElement.prototype as unknown as Record<string, unknown>).setPointerCapture = () => {};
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

  it("gives text a hit box over its whole bounds, filled or not, so a click between letters selects it", () => {
    const { stores, artboard, drag } = setup(
      withShape(emptyDoc(), "a", { shape: "text", transform: { x: 100, y: 80 } }),
    );
    const hit = artboard.querySelector('[data-overlay="hit"] rect[data-node-id="a"]')!;
    expect(hit.getAttribute("pointer-events")).toBe("all");
    const box = shapes.get("text").bounds(shapes.get("text").example());
    expect(Number(hit.getAttribute("width"))).toBeCloseTo(box.width, 9);
    expect(Number(hit.getAttribute("x"))).toBeCloseTo(box.x, 9);
    drag(hit, [100, 80], [100, 80]);
    expect(stores.ui.getState().selection).toEqual(["a"]);
  });

  describe("editing text on the canvas", () => {
    const textAt = () =>
      setup(withShape(emptyDoc(), "t", { shape: "text", transform: { x: 100, y: 80 } }));
    const content = (doc: ReturnType<ReturnType<typeof textAt>["doc"]>) =>
      (doc.nodes.t as { geometry: { content: string } }).geometry.content;
    const steps = (stores: ReturnType<typeof textAt>["stores"]) =>
      stores.documents.temporal.getState().pastStates.length;

    it("a double-click on text opens a field over it, its text selected, the text itself hidden", () => {
      const { stores, artboard, drag } = textAt();
      const hit = artboard.querySelector('[data-overlay="hit"] [data-node-id="t"]')!;
      drag(hit, [100, 80], [100, 80]);
      fireEvent.doubleClick(hit, at(100, 80));
      expect(stores.ui.getState().textEdit).toBe("t");
      const input = screen.getByRole("textbox", { name: "Edit text" }) as HTMLInputElement;
      expect(document.activeElement).toBe(input);
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
      expect(input.style.textAlign).toBe("center");
      expect(input.style.fontSize).toBe("32px");
      const overlay = artboard.querySelector('[data-overlay="text-edit"]')!;
      expect(overlay.getAttribute("transform")).toBe("matrix(1 0 0 1 100 80)");
      expect(overlay.querySelector("style")?.textContent).toContain('text[data-node-id="t"]');
    });

    it("stays open under Strict Mode, which mounts the editor twice in development", () => {
      const stores = createEditorStores(
        withShape(emptyDoc(), "t", { shape: "text", transform: { x: 100, y: 80 } }),
      );
      render(
        <StrictMode>
          <EditorStoresProvider stores={stores}>
            <Canvas />
          </EditorStoresProvider>
        </StrictMode>,
      );
      act(() => stores.ui.getState().enterTextEdit("t"));
      expect(stores.ui.getState().textEdit).toBe("t");
      const input = screen.getByRole("textbox", { name: "Edit text" });
      expect(document.activeElement).toBe(input);
      fireEvent.change(input, { target: { value: "Strict" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
      expect(stores.documents.getState().inGesture()).toBe(false);
    });

    it("typing changes the text as you go, and Enter keeps it as one undo step", () => {
      const { stores, artboard, doc } = textAt();
      act(() => stores.ui.getState().enterTextEdit("t"));
      const input = screen.getByRole("textbox", { name: "Edit text" });
      fireEvent.change(input, { target: { value: "Hi" } });
      expect(content(doc())).toBe("Hi");
      fireEvent.change(input, { target: { value: "Hi there" } });
      // Empty text isn't kept: the last good text stays.
      fireEvent.change(input, { target: { value: "" } });
      expect(content(doc())).toBe("Hi there");
      fireEvent.change(input, { target: { value: "Hello" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(stores.ui.getState().textEdit).toBeNull();
      expect(artboard.querySelector('[data-overlay="text-edit"]')).toBeNull();
      expect(content(doc())).toBe("Hello");
      expect(steps(stores)).toBe(1);
    });

    it("Escape takes the typing back, leaving no undo step", () => {
      const { stores, doc } = textAt();
      act(() => stores.ui.getState().enterTextEdit("t"));
      const input = screen.getByRole("textbox", { name: "Edit text" });
      fireEvent.change(input, { target: { value: "oops" } });
      fireEvent.keyDown(input, { key: "Escape" });
      expect(content(doc())).toBe("Text");
      expect(steps(stores)).toBe(0);
      expect(stores.ui.getState().textEdit).toBeNull();
    });

    it("a press elsewhere on the canvas keeps the text, before that press does anything", () => {
      const { stores, artboard, drag, doc } = textAt();
      act(() => stores.ui.getState().enterTextEdit("t"));
      fireEvent.change(screen.getByRole("textbox", { name: "Edit text" }), {
        target: { value: "Kept" },
      });
      // A marquee from an empty spot: its own change (none) comes after the edit closed.
      drag(artboard, [300, 200], [310, 210]);
      expect(stores.ui.getState().textEdit).toBeNull();
      expect(content(doc())).toBe("Kept");
      expect(steps(stores)).toBe(1);
      expect(stores.documents.getState().inGesture()).toBe(false);
    });

    it("presses in the field don't reach the canvas's tools", () => {
      const { stores } = textAt();
      act(() => stores.ui.getState().enterTextEdit("t"));
      const input = screen.getByRole("textbox", { name: "Edit text" });
      fireEvent.pointerDown(input, { button: 0, pointerId: 1, ...at(100, 80) });
      expect(stores.ui.getState().textEdit).toBe("t");
      expect(stores.ui.getState().marquee).toBeNull();
    });
  });

  it("auto-key: a drag at 0.5 s stays on that frame, keys translate and shows handles on the pose", () => {
    const { stores, artboard, drag, doc } = setup(
      withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }),
    );
    act(() => {
      stores.ui.getState().setAutoKey(true);
      stores.playback.getState().setTime(500);
    });
    drag(artboard.querySelector('[data-node-id="a"]')!, [50, 50], [80, 70]);
    expect(stores.ui.getState().mode).toBe("preview");
    expect(screen.queryByText(POSE_CUE)).toBeNull();
    expect(doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
    const keys = doc().nodes.a.animation.tracks[0];
    expect(keys.prop).toBe("translate");
    expect(keys.keyframes.map((k) => [k.offset, k.value])).toEqual([
      [0, { x: 0, y: 0 }],
      [0.5, { x: 30, y: 20 }],
    ]);
    // The handles are on the shape where it is at 0.5 s, around (80, 70).
    const handles = artboard.querySelector('[data-overlay="handles"]')!;
    const knob = handles.querySelector('[data-handle="rotate"]')!;
    expect(Number(knob.getAttribute("cx"))).toBeCloseTo(80, 6);
    expect(artboard.querySelectorAll('[data-overlay="selection"] polygon')).toHaveLength(1);
    // Playing hides them again.
    act(() => stores.playback.getState().setPlaying(true));
    expect(artboard.querySelector('[data-overlay="handles"]')).toBeNull();
    act(() => stores.playback.getState().setPlaying(false));
  });

  it("says when a press leaves a mid-animation preview to edit the resting pose", () => {
    let doc = withShape(withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }), "b", {
      transform: { x: 150, y: 50 },
    });
    doc = updateNode(doc, "a", {
      animation: {
        ...doc.nodes.a.animation,
        tracks: [{ prop: "rotate", keyframes: [{ id: "r1", offset: 1, value: 90 }] }],
      },
    });
    const { stores, artboard, pointer } = setup(doc);
    const node = (id: string) => artboard.querySelector(`[data-node-id="${id}"]`)!;
    const cue = () => screen.queryByText(POSE_CUE);
    const preview = (time: number) =>
      act(() => {
        stores.playback.getState().setTime(time);
        stores.ui.getState().setMode("preview");
      });

    preview(500);
    pointer("pointerDown", node("a"), [50, 50]);
    pointer("pointerUp", artboard, [50, 50]);
    expect(stores.ui.getState().mode).toBe("edit");
    expect(cue()?.getAttribute("role")).toBe("status");

    preview(600); // playing or scrubbing puts it away
    expect(cue()).toBeNull();

    // Not for a node that doesn't animate, nor where the frame is the resting
    // pose (0 s here, as the track starts from rest), nor from edit mode.
    pointer("pointerDown", node("b"), [150, 50]);
    pointer("pointerUp", artboard, [150, 50]);
    expect(cue()).toBeNull();
    preview(0);
    pointer("pointerDown", node("a"), [50, 50]);
    pointer("pointerUp", artboard, [50, 50]);
    expect(cue()).toBeNull();
    act(() => stores.playback.getState().setTime(500));
    pointer("pointerDown", node("a"), [50, 50]);
    pointer("pointerUp", artboard, [50, 50]);
    expect(cue()).toBeNull();

    // At 0 s a reversed animation shows its last frame, which isn't the resting pose.
    act(() =>
      stores.documents.getState().apply((d) =>
        updateNode(d, "a", {
          animation: {
            ...d.nodes.a.animation,
            timing: { ...d.nodes.a.animation.timing, direction: "reverse" },
          },
        }),
      ),
    );
    preview(0);
    pointer("pointerDown", node("a"), [50, 50]);
    pointer("pointerUp", artboard, [50, 50]);
    expect(cue()).not.toBeNull();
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

  it("draws the grid over the solid background but under the shapes", () => {
    const doc = withShape(emptyDoc(), "a");
    const { artboard } = setup({ ...doc, artboard: { ...doc.artboard, background: "#fafafa" } });
    const background = artboard.querySelector("[data-artboard-background]");
    const grid = artboard.querySelector('[data-overlay="grid"]');
    const shape = artboard.querySelector('[data-node-id="a"]');
    expect(background?.getAttribute("fill")).toBe("#fafafa");
    const follows = (a: Element | null, b: Element | null) =>
      Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(background, grid)).toBe(true);
    expect(follows(grid, shape)).toBe(true);
    // Only one background: the scene itself is built without it.
    expect(artboard.querySelectorAll('rect[fill="#fafafa"]')).toHaveLength(1);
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

  it("pen: the next segment follows the pointer, clicks add points, and Enter (seen first by the tool) closes", () => {
    const { stores, artboard, pointer, doc } = setup();
    act(() => stores.ui.getState().setTool(PEN_TOOL));
    for (const p of [
      [100, 100],
      [200, 100],
      [200, 200],
    ] as [number, number][]) {
      pointer("pointerDown", artboard, p);
      pointer("pointerUp", artboard, p);
    }
    pointer("pointerMove", artboard, [150, 250]);
    const pen = artboard.querySelector('[data-overlay="pen"]')!;
    expect(pen.querySelectorAll("rect")).toHaveLength(3);
    expect(pen.querySelector("[data-pen-next]")?.getAttribute("d")).toBe("M200 200 L150 250");
    expect(pen.querySelector("[data-closing]")).toBeNull();
    pointer("pointerMove", artboard, [101, 102]);
    expect(artboard.querySelector('[data-overlay="pen"] [data-closing]')).not.toBeNull();

    let reached = 0;
    const count = () => reached++;
    window.addEventListener("keydown", count);
    fireEvent.keyDown(window, { key: "Enter" });
    window.removeEventListener("keydown", count);
    expect(reached).toBe(0);
    expect(doc().root).toHaveLength(1);
    expect(artboard.querySelector('[data-overlay="pen"]')).toBeNull();
  });

  it("pen: Esc discards the points; a double-click finishes an open line", () => {
    const { stores, artboard, pointer, doc } = setup();
    act(() => stores.ui.getState().setTool(PEN_TOOL));
    const click = (p: [number, number]) => {
      pointer("pointerDown", artboard, p);
      pointer("pointerUp", artboard, p);
    };
    click([100, 100]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(artboard.querySelector('[data-overlay="pen"]')).toBeNull();
    click([100, 100]);
    click([200, 120]);
    click([200, 120]);
    fireEvent.doubleClick(artboard, at(200, 120));
    expect(doc().root).toHaveLength(1);
    expect(stores.ui.getState().tool).toBe(SELECT_TOOL);
  });

  it("path editing: points and segments are grabbable, resize handles are hidden, Delete removes a point", () => {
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
      { id: "p", transform: { x: 200, y: 150 } },
    );
    const { stores, artboard, drag, doc } = setup(addNode(emptyDoc(), node));
    const pathEl = artboard.querySelector('[data-node-id="p"]')!;
    drag(pathEl, [200, 160], [200, 160]);
    fireEvent.doubleClick(artboard, at(200, 160));
    expect(stores.ui.getState().tool).toBe(PATH_EDIT_TOOL);
    const overlay = () => artboard.querySelector('[data-overlay="path-edit"]')!;
    expect(overlay().querySelectorAll("[data-vertex]")).toHaveLength(3);
    expect(overlay().querySelectorAll("[data-segment]")).toHaveLength(3);
    expect(artboard.querySelector("[data-handle]")).toBeNull();

    // Drag the bottom-right point (250, 190) to (270, 200).
    drag(overlay().querySelector('[data-vertex="0:1:anchor"]')!, [250, 190], [270, 200]);
    const moved = doc().nodes.p;
    expect(moved.kind === "shape" && moved.transform).toMatchObject({ x: 210, y: 155 });

    // Click the left segment to add a point, then delete it again.
    drag(overlay().querySelector('[data-segment="0:2"]')!, [-50 + 200 + 10, 190], [160, 190]);
    expect(overlay().querySelectorAll("[data-vertex]")).toHaveLength(4);
    fireEvent.keyDown(window, { key: "Delete" });
    expect(overlay().querySelectorAll("[data-vertex]")).toHaveLength(3);
    expect("p" in doc().nodes).toBe(true);

    // Double-click the top point: it turns smooth (two handles), then back into a corner.
    const doubleClickTop = () => {
      const top = overlay().querySelector('[data-vertex="0:0:anchor"]')!;
      drag(top, [210, 115], [210, 115]);
      drag(top, [210, 115], [210, 115]);
      fireEvent.doubleClick(artboard, at(210, 115));
    };
    doubleClickTop();
    expect(overlay().querySelectorAll('[data-vertex^="0:0:"]')).toHaveLength(3);
    doubleClickTop();
    expect(overlay().querySelectorAll('[data-vertex^="0:0:"]')).toHaveLength(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(stores.ui.getState().tool).toBe(SELECT_TOOL);
    expect(artboard.querySelector('[data-overlay="path-edit"]')).toBeNull();
  });

  it("path editing: dragging a line's end onto its other end shows a ring, then closes it", () => {
    const node = createShapeNode(
      "path",
      {
        subpaths: [
          {
            nodes: [
              { x: -40, y: -40 },
              { x: -40, y: 40 },
              { x: 40, y: 40 },
              { x: 40, y: -40 },
            ],
            closed: false,
          },
        ],
        fillRule: "nonzero",
      },
      { id: "u", transform: { x: 200, y: 150 } },
    );
    const { stores, artboard, pointer, doc } = setup(addNode(emptyDoc(), node));
    act(() => stores.ui.getState().enterPathEdit("u"));
    const overlay = () => artboard.querySelector('[data-overlay="path-edit"]')!;
    pointer("pointerDown", overlay().querySelector('[data-vertex="0:3:anchor"]')!, [240, 110]);
    pointer("pointerMove", artboard, [162, 111]);
    expect(overlay().querySelector("[data-closing]")).not.toBeNull();
    pointer("pointerUp", artboard, [162, 111]);
    expect(overlay().querySelector("[data-closing]")).toBeNull();
    const g = doc().nodes.u;
    expect(
      g.kind === "shape" && (g.geometry as { subpaths: { closed: boolean }[] }).subpaths[0].closed,
    ).toBe(true);
    expect(overlay().querySelectorAll('[data-vertex$="anchor"]')).toHaveLength(3);
  });

  it("keys on a focused control outside the canvas are left to that control", () => {
    const { stores } = setup(pathDoc());
    act(() => stores.ui.getState().select(["p"]));
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    const enter = fireEvent.keyDown(button, { key: "Enter" });
    expect(enter).toBe(true); // not prevented: the button still gets pressed
    expect(stores.ui.getState().tool).toBe(SELECT_TOOL);
    button.remove();
    // With nothing focused, Enter goes to the tool.
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(stores.ui.getState().tool).toBe(PATH_EDIT_TOOL);
  });

  it("a press away from an edited path selects and drags what it's on, in one motion", () => {
    const { stores, artboard, drag, doc } = setup(
      withShape(pathDoc(), "r", { transform: { x: 400, y: 300 } }),
    );
    act(() => stores.ui.getState().enterPathEdit("p"));
    drag(artboard.querySelector('[data-node-id="r"]')!, [400, 300], [430, 320]);
    expect(stores.ui.getState().tool).toBe(SELECT_TOOL);
    expect(stores.ui.getState().selection).toEqual(["r"]);
    expect(doc().nodes.r.transform).toMatchObject({ x: 430, y: 320 });
  });
});

describe("<Canvas /> panning", () => {
  /** The scrolling element around the artboard (jsdom keeps scroll positions as set). */
  const viewportOf = (artboard: Element) => artboard.parentElement!.parentElement! as HTMLElement;
  const scrollOf = (el: HTMLElement) => ({ left: el.scrollLeft, top: el.scrollTop });
  const press = (target: Element, button: number, clientX: number, clientY: number) =>
    fireEvent.pointerDown(target, { button, pointerId: 7, clientX, clientY });

  it("the hand tool drags the view by screen pixels at any zoom, and nothing else", () => {
    const { stores, artboard, doc } = setup(
      withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }),
    );
    act(() => stores.ui.getState().select(["a"]));
    act(() => stores.ui.getState().setTool(HAND_TOOL));
    const viewport = viewportOf(artboard);
    expect(viewport.getAttribute("data-pan")).toBe("ready");
    const before = doc();

    for (const zoom of [1, 3]) {
      act(() => stores.ui.getState().setZoom(zoom));
      viewport.scrollLeft = 200;
      viewport.scrollTop = 100;
      // Pressing on a shape doesn't select or move it.
      press(artboard.querySelector('[data-node-id="a"]')!, 0, 300, 300);
      expect(viewport.getAttribute("data-pan")).toBe("active");
      fireEvent.pointerMove(viewport, { pointerId: 7, clientX: 260, clientY: 330 });
      expect(scrollOf(viewport)).toEqual({ left: 240, top: 70 });
      fireEvent.pointerUp(viewport, { pointerId: 7, clientX: 260, clientY: 330 });
      expect(viewport.getAttribute("data-pan")).toBe("ready");
      // After the drag, moves no longer pan.
      fireEvent.pointerMove(viewport, { pointerId: 7, clientX: 0, clientY: 0 });
      expect(scrollOf(viewport)).toEqual({ left: 240, top: 70 });
    }

    // On the empty pasteboard too, without a marquee. The press still reaches
    // the page's own listeners: an open menu closes on it.
    let seen = 0;
    const count = () => seen++;
    window.addEventListener("pointerdown", count);
    press(viewport, 0, 10, 10);
    window.removeEventListener("pointerdown", count);
    expect(seen).toBe(1);
    expect(stores.ui.getState().marquee).toBeNull();
    fireEvent.pointerCancel(viewport, { pointerId: 7 });
    expect(viewport.getAttribute("data-pan")).toBe("ready");

    expect(doc()).toBe(before);
    expect(stores.ui.getState().selection).toEqual(["a"]);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
    expect(stores.ui.getState().tool).toBe(HAND_TOOL);
  });

  it("the middle button pans from the pen, leaving its path as it was; it never autoscrolls", () => {
    const { stores, artboard, pointer, doc } = setup();
    act(() => stores.ui.getState().setTool(PEN_TOOL));
    const click = (p: [number, number]) => {
      pointer("pointerDown", artboard, p);
      pointer("pointerUp", artboard, p);
    };
    click([100, 100]);
    click([200, 100]);
    const viewport = viewportOf(artboard);
    expect(viewport.getAttribute("data-pan")).toBeNull();
    const start = scrollOf(viewport);

    // false: the press's default action (the browser's autoscroll) was prevented.
    expect(press(artboard, 1, 400, 300)).toBe(false);
    expect(fireEvent.mouseDown(viewport, { button: 1 })).toBe(false);
    expect(viewport.getAttribute("data-pan")).toBe("active");
    // A main-button press during the pan doesn't add a point.
    pointer("pointerDown", artboard, [150, 150]);
    fireEvent.pointerMove(viewport, { pointerId: 7, clientX: 350, clientY: 320 });
    expect(scrollOf(viewport)).toEqual({ left: start.left + 50, top: start.top - 20 });
    fireEvent.pointerUp(viewport, { pointerId: 7, clientX: 350, clientY: 320 });

    expect(stores.ui.getState().tool).toBe(PEN_TOOL);
    expect(stores.ui.getState().pen?.points).toHaveLength(2);
    expect(doc().root).toEqual([]);
    // The path carries on: one more point, then Enter closes it.
    click([200, 200]);
    expect(stores.ui.getState().pen?.points).toHaveLength(3);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(doc().root).toHaveLength(1);
  });

  it("Fit centers the artboard; zooming keeps the view's center; panning stays out of the history", () => {
    // jsdom has no layout: give the viewport a size, for this test only.
    const proto = window.HTMLElement.prototype;
    const sized = (dim: number) =>
      function (this: HTMLElement) {
        return this.classList.contains("overflow-auto") ? dim : 0;
      };
    Object.defineProperty(proto, "clientWidth", { configurable: true, get: sized(800) });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get: sized(600) });
    try {
      const { stores, artboard } = setup(); // a 400 × 300 artboard
      const viewport = viewportOf(artboard);
      const pad = artboard.parentElement!.style.padding;
      expect(pad).toBe("300px 400px");
      // Fit mode zoomed to fit, with the artboard's center in the middle of the view.
      const zoom = stores.ui.getState().zoom;
      expect(zoom).toBeCloseTo((600 - 64) / 300);
      expect(viewport.scrollLeft).toBeCloseTo(200 * zoom);
      expect(viewport.scrollTop).toBeCloseTo(150 * zoom);

      // Look at artboard point (100, 50), then zoom: it stays in the middle.
      act(() => stores.ui.getState().setZoom(1));
      viewport.scrollLeft = 100;
      viewport.scrollTop = 50;
      fireEvent.scroll(viewport);
      act(() => stores.ui.getState().zoomIn()); // 1.5
      expect(scrollOf(viewport)).toEqual({ left: 150, top: 75 });

      // Fit re-centers, even when fit mode is already on.
      act(() => stores.ui.getState().zoomFit());
      const fitted = stores.ui.getState().zoom;
      expect(viewport.scrollLeft).toBeCloseTo(200 * fitted);
      viewport.scrollLeft = 0;
      fireEvent.scroll(viewport);
      act(() => stores.ui.getState().zoomFit());
      expect(viewport.scrollLeft).toBeCloseTo(200 * fitted);
      expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
    } finally {
      Reflect.deleteProperty(proto, "clientWidth");
      Reflect.deleteProperty(proto, "clientHeight");
    }
  });
});

describe("<Canvas /> zooming and Space", () => {
  const viewportOf = (artboard: Element) => artboard.parentElement!.parentElement! as HTMLElement;

  /** Run `body` with the viewport sized 800 × 600 (jsdom has no layout). */
  function sized(body: () => void) {
    const proto = window.HTMLElement.prototype;
    const dim = (n: number) =>
      function (this: HTMLElement) {
        return this.classList.contains("overflow-auto") ? n : 0;
      };
    Object.defineProperty(proto, "clientWidth", { configurable: true, get: dim(800) });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get: dim(600) });
    try {
      body();
    } finally {
      Reflect.deleteProperty(proto, "clientWidth");
      Reflect.deleteProperty(proto, "clientHeight");
    }
  }

  it("Ctrl/⌘ + wheel zooms around the pointer, not the page; a plain wheel scrolls", () => {
    sized(() => {
      const { stores, artboard } = setup(); // pasteboard 400 × 300 on each side
      const viewport = viewportOf(artboard);
      act(() => stores.ui.getState().setZoom(1));
      viewport.scrollLeft = 100;
      viewport.scrollTop = 50;
      fireEvent.scroll(viewport);
      /** The artboard point under client point (x, y): the viewport's box is at 0, 0 in jsdom. */
      const under = (x: number, y: number) => {
        const zoom = stores.ui.getState().zoom;
        return {
          x: (viewport.scrollLeft + x - 400) / zoom,
          y: (viewport.scrollTop + y - 300) / zoom,
        };
      };
      const before = under(500, 420);

      // Not cancelled: the browser scrolls.
      expect(fireEvent.wheel(viewport, { deltaY: 40, clientX: 500, clientY: 420 })).toBe(true);
      expect(stores.ui.getState().zoom).toBe(1);

      // Cancelled, so the page doesn't zoom. Pinch arrives the same way.
      for (const mods of [{ ctrlKey: true }, { metaKey: true }]) {
        expect(
          fireEvent.wheel(viewport, { deltaY: -20, clientX: 500, clientY: 420, ...mods }),
        ).toBe(false);
      }
      expect(stores.ui.getState().zoom).toBeGreaterThan(1.4);
      expect(stores.ui.getState().zoomToFit).toBe(false);
      const after = under(500, 420);
      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);

      // Clamped to the zoom range.
      for (let i = 0; i < 100; i++) {
        fireEvent.wheel(viewport, { deltaY: 100, ctrlKey: true, clientX: 500, clientY: 420 });
      }
      expect(stores.ui.getState().zoom).toBe(MIN_ZOOM);
      expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
    });
  });

  it("frames a rect: zooms to fit it with a margin and centers it", () => {
    sized(() => {
      const { stores, artboard } = setup();
      const viewport = viewportOf(artboard);
      act(() => stores.ui.getState().frameRect({ x: 100, y: 50, width: 100, height: 50 }));
      // min((800 − 64) / 100, (600 − 64) / 50)
      expect(stores.ui.getState().zoom).toBeCloseTo(7.36);
      // (150, 75) in the middle: scroll = point × zoom + pad − half the view.
      expect(viewport.scrollLeft).toBeCloseTo(150 * 7.36);
      expect(viewport.scrollTop).toBeCloseTo(75 * 7.36);

      // A thin rect zooms as far as it can.
      act(() => stores.ui.getState().frameRect({ x: 10, y: 10, width: 0, height: 0 }));
      expect(stores.ui.getState().zoom).toBe(MAX_ZOOM);
      expect(viewport.scrollLeft).toBeCloseTo(10 * MAX_ZOOM);
    });
  });

  it("the scrolling area takes in layers far off the artboard, and frames them", () => {
    sized(() => {
      const { stores, artboard } = setup(
        withShape(emptyDoc(), "far", { transform: { x: -3000, y: 100 } }),
      );
      const viewport = viewportOf(artboard);
      const padLeft = () => parseFloat(artboard.parentElement!.style.paddingLeft);
      act(() => stores.ui.getState().setZoom(1));
      // Half the viewport, plus the room the shape needs left of the artboard.
      const far = boundsIn(stores.documents.getState().doc, "far")!;
      expect(padLeft()).toBeCloseTo(400 - far.x);

      act(() => stores.ui.getState().frameRect(far));
      // Its center in the middle of the view, within reach.
      const zoom = stores.ui.getState().zoom;
      const centerX = far.x + far.width / 2;
      expect(viewport.scrollLeft).toBeCloseTo(centerX * zoom + padLeft() - 400);
      expect(viewport.scrollLeft).toBeGreaterThan(0);

      // Moved onto the artboard: the area shrinks back.
      const before = padLeft();
      act(() =>
        stores.documents
          .getState()
          .apply((d) => updateNode(d, "far", { transform: { ...d.nodes.far.transform, x: 100 } })),
      );
      act(() => stores.ui.getState().frameRect({ x: 0, y: 0, width: 400, height: 300 }));
      expect(padLeft()).toBeLessThan(before);
      expect(padLeft()).toBe(400);
    });
  });

  it("wheel zoom at the edge keeps the center of what's really shown", () => {
    sized(() => {
      const { stores, artboard } = setup();
      const viewport = viewportOf(artboard);
      act(() => stores.ui.getState().setZoom(2));
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
      fireEvent.scroll(viewport);
      // Zooming out around the left edge would scroll past 0.
      fireEvent.wheel(viewport, { deltaY: 25, ctrlKey: true, clientX: 10, clientY: 10 });
      expect(viewport.scrollLeft).toBeGreaterThanOrEqual(0);
      expect(viewport.scrollTop).toBeGreaterThanOrEqual(0);
      // The +/− buttons then keep the middle of the view where it is.
      const zoom = stores.ui.getState().zoom;
      const pad = (z: number) => ({ x: 400, y: 300, z });
      const middle = (z: number) => ({
        x: (viewport.scrollLeft + 400 - pad(z).x) / z,
        y: (viewport.scrollTop + 300 - pad(z).y) / z,
      });
      const before = middle(zoom);
      act(() => stores.ui.getState().zoomIn());
      const after = middle(stores.ui.getState().zoom);
      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);
    });
  });

  it("with Space held, a drag pans from any tool", () => {
    const { stores, artboard, doc } = setup(
      withShape(emptyDoc(), "a", { transform: { x: 50, y: 50 } }),
    );
    const viewport = viewportOf(artboard);
    expect(viewport.getAttribute("data-pan")).toBeNull();
    act(() => stores.ui.getState().setSpacePan({ used: false }));
    expect(viewport.getAttribute("data-pan")).toBe("ready");
    viewport.scrollLeft = 200;
    viewport.scrollTop = 100;
    fireEvent.pointerDown(artboard.querySelector('[data-node-id="a"]')!, {
      button: 0,
      pointerId: 7,
      clientX: 300,
      clientY: 300,
    });
    fireEvent.pointerMove(viewport, { pointerId: 7, clientX: 260, clientY: 330 });
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([240, 70]);
    fireEvent.pointerUp(viewport, { pointerId: 7, clientX: 260, clientY: 330 });
    expect(stores.ui.getState().selection).toEqual([]);
    expect(doc().nodes.a.transform).toMatchObject({ x: 50, y: 50 });
    act(() => stores.ui.getState().setSpacePan(null));
    expect(viewport.getAttribute("data-pan")).toBeNull();
  });
});

/** A closed triangle path "p" at (200, 150). */
function pathDoc() {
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
    { id: "p", transform: { x: 200, y: 150 } },
  );
  return addNode(emptyDoc(), node);
}
