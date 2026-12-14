// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { worldMatrix } from "@/core/model/selectors";
import { updateNode } from "@/core/model/tree";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { serializeNodes } from "@/core/persistence/project-file";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores, type EditorStores } from "@/store/editor-stores";
import { createClipboardHandler } from "./clipboard";
import { pastePlacement, runAction } from "./commands";

/** a and b at the top level, g (rotated, scaled) holding x. */
function scene(): PrimoDocument {
  let doc = withShape(emptyDoc(), "a", { transform: { x: 50, y: 40 } });
  doc = withShape(doc, "b", { shape: "star", transform: { x: 150, y: 80, rotation: 20 } });
  doc = withGroup(doc, "g", { transform: { x: 200, y: 200, rotation: 30, scaleX: 2, scaleY: 2 } });
  doc = withShape(doc, "x", { parent: "g", transform: { x: 10, y: 5 } });
  return updateNode(doc, "a", {
    style: { fill: "#ff0000" },
    animation: {
      timing: doc.nodes.a.animation.timing,
      tracks: [{ prop: "rotate", keyframes: [{ id: "k1", offset: 0, value: 90 }] }],
    },
  });
}

const setup = (doc = scene()) => {
  const stores = createEditorStores(doc);
  return {
    stores,
    doc: () => stores.documents.getState().doc,
    selection: () => stores.ui.getState().selection,
    select: (ids: NodeId[]) => stores.ui.getState().select(ids),
    undoSteps: () => stores.documents.temporal.getState().pastStates.length,
  };
};

const position = (doc: PrimoDocument, id: NodeId) => {
  const m = worldMatrix(doc, id);
  return { x: m.e, y: m.f };
};

describe("copy, cut and paste commands", () => {
  it("copy then paste keeps geometry, style and animation, with new ids, offset and selected", () => {
    const h = setup();
    h.select(["a"]);
    expect(runAction({ type: "copy" }, h.stores)).toBe(true);
    expect(h.undoSteps()).toBe(0);
    expect(runAction({ type: "paste", inPlace: false }, h.stores)).toBe(true);
    const [copy] = h.selection();
    expect(copy).not.toBe("a");
    const doc = h.doc();
    expect(doc.root).toEqual(["a", copy, "b", "g"]);
    const { transform: ta, animation: aa, ...a } = doc.nodes.a;
    const { transform: tc, animation: ac, ...c } = doc.nodes[copy];
    expect(c).toEqual({ ...a, id: copy });
    expect(tc).toEqual({ ...ta, x: ta.x + 10, y: ta.y + 10 });
    expect(ac.tracks[0].keyframes[0]).toMatchObject({ offset: 0, value: 90 });
    expect(ac.tracks[0].keyframes[0].id).not.toBe(aa.tracks[0].keyframes[0].id);
    expect(h.undoSteps()).toBe(1);
  });

  it("repeated pastes keep stepping; paste in place doesn't", () => {
    const h = setup();
    h.select(["a"]);
    runAction({ type: "copy" }, h.stores);
    const pasteAt = (inPlace: boolean) => {
      runAction({ type: "paste", inPlace }, h.stores);
      return position(h.doc(), h.selection()[0]);
    };
    expect(pasteAt(false)).toEqual({ x: 60, y: 50 });
    expect(pasteAt(false)).toEqual({ x: 70, y: 60 });
    expect(pasteAt(true)).toEqual({ x: 50, y: 40 });
    expect(pasteAt(false)).toEqual({ x: 80, y: 70 });
    // Copying again starts over.
    runAction({ type: "copy" }, h.stores);
    expect(pasteAt(false)).toEqual({ x: 90, y: 80 });
  });

  it("pastes above the topmost selected node, inside its group, keeping the place", () => {
    const h = setup();
    h.select(["b"]);
    runAction({ type: "copy" }, h.stores);
    h.select(["x", "a"]);
    runAction({ type: "paste", inPlace: true }, h.stores);
    const [copy] = h.selection();
    const g = h.doc().nodes.g;
    expect(g.kind === "group" && g.children).toEqual(["x", copy]);
    const after = worldMatrix(h.doc(), copy);
    const before = worldMatrix(h.doc(), "b");
    for (const k of ["a", "b", "c", "d", "e", "f"] as const)
      expect(after[k]).toBeCloseTo(before[k]);
  });

  it("pastes at the top of the top level with nothing selected, or into a locked group", () => {
    const h = setup(updateNode(scene(), "g", { locked: true }));
    expect(pastePlacement(h.doc(), [])).toEqual({ parent: null, index: 3 });
    expect(pastePlacement(h.doc(), ["x"])).toEqual({ parent: null, index: 3 });
    expect(pastePlacement(h.doc(), ["a"])).toEqual({ parent: null, index: 1 });
  });

  it("cut removes the selection in one step; paste puts it back where it was; undo restores it exactly", () => {
    const h = setup();
    const original = h.doc();
    h.select(["x"]);
    expect(runAction({ type: "cut" }, h.stores)).toBe(true);
    expect(h.doc().nodes.x).toBeUndefined();
    expect(h.undoSteps()).toBe(1);
    runAction({ type: "paste", inPlace: false }, h.stores);
    const [copy] = h.selection();
    expect(position(h.doc(), copy).x).toBeCloseTo(position(original, "x").x);
    expect(position(h.doc(), copy).y).toBeCloseTo(position(original, "x").y);
    runAction({ type: "undo" }, h.stores);
    runAction({ type: "undo" }, h.stores);
    expect(h.doc()).toEqual(original);
  });

  it("cut leaves locked layers, and says so", () => {
    const h = setup(updateNode(scene(), "b", { locked: true }));
    h.select(["a", "b"]);
    runAction({ type: "cut" }, h.stores);
    expect(h.doc().nodes.a).toBeUndefined();
    expect(h.doc().nodes.b).toBeDefined();
    expect(h.stores.ui.getState().clipboard?.nodes.root).toEqual(["a"]);
    expect(h.stores.ui.getState().notice?.message).toMatch(/weren't cut/);

    // Nothing cut: false, so the system clipboard isn't touched.
    h.select(["b"]);
    expect(runAction({ type: "cut" }, h.stores)).toBe(false);
    expect(h.doc().nodes.b).toBeDefined();
    expect(h.stores.ui.getState().clipboard?.nodes.root).toEqual(["a"]);
    expect(h.stores.ui.getState().notice?.message).toMatch(/can't be cut/);
  });

  it("pastes layers copied in another tab, and ignores other text", () => {
    const source = setup();
    source.select(["g"]);
    runAction({ type: "copy" }, source.stores);
    const text = source.stores.ui.getState().clipboard!.text;

    const h = setup(emptyDoc());
    expect(runAction({ type: "paste", inPlace: true, text }, h.stores)).toBe(true);
    const [copy] = h.selection();
    expect(h.doc().nodes[copy].kind).toBe("group");
    expect(Object.keys(h.doc().nodes)).toHaveLength(2);

    const before = h.doc();
    for (const junk of ["hello", "{}", text.replace('"x"', '"BAD ID"')]) {
      h.stores.ui.getState().setClipboard(null);
      expect(runAction({ type: "paste", inPlace: false, text: junk }, h.stores)).toBe(false);
    }
    expect(h.doc()).toBe(before);
    expect(h.stores.ui.getState().notice).toBeNull();
  });

  it("other text copied since this tab's copy means there are no layers to paste", () => {
    const h = setup();
    h.select(["a"]);
    runAction({ type: "copy" }, h.stores);
    const before = h.doc();
    expect(runAction({ type: "paste", inPlace: false, text: "hello" }, h.stores)).toBe(false);
    expect(h.doc()).toBe(before);
    // The system clipboard still holding this tab's copy pastes it.
    const text = h.stores.ui.getState().clipboard!.text;
    expect(runAction({ type: "paste", inPlace: false, text }, h.stores)).toBe(true);
    expect(h.doc().root).toHaveLength(4);
  });

  it("copy, cut and paste need something to work on", () => {
    const h = setup();
    for (const type of ["copy", "cut"] as const) expect(runAction({ type }, h.stores)).toBe(false);
    expect(runAction({ type: "paste", inPlace: false }, h.stores)).toBe(false);
    expect(h.undoSteps()).toBe(0);
  });

  it("pastes at the top of the top level when the selected layer's group is scaled to zero", () => {
    const h = setup();
    h.select(["a"]);
    runAction({ type: "copy" }, h.stores);
    h.stores.documents
      .getState()
      .apply((d) => updateNode(d, "g", { transform: { ...d.nodes.g.transform, scaleY: 0 } }));
    h.select(["x"]);
    expect(runAction({ type: "paste", inPlace: false }, h.stores)).toBe(true);
    const [copy] = h.selection();
    expect(h.doc().root).toEqual(["a", "b", "g", copy]);
    expect(h.stores.ui.getState().notice).toBeNull();
  });
});

describe("align and distribute commands", () => {
  it("align is one undo step, and reports when nothing can move", () => {
    const h = setup();
    h.select(["a", "b"]);
    expect(runAction({ type: "align", edge: "left" }, h.stores)).toBe(true);
    expect(h.undoSteps()).toBe(1);
    h.select([]);
    expect(runAction({ type: "align", edge: "left" }, h.stores)).toBe(false);
    expect(runAction({ type: "distribute", axis: "x" }, h.stores)).toBe(false);
  });

  it("distribute needs three layers", () => {
    const h = setup();
    h.select(["a", "b"]);
    expect(runAction({ type: "distribute", axis: "x" }, h.stores)).toBe(false);
    h.select(["a", "b", "g"]);
    expect(runAction({ type: "distribute", axis: "x" }, h.stores)).toBe(true);
    expect(h.undoSteps()).toBe(1);
  });
});

/** A clipboard event with a working `clipboardData`, which jsdom lacks. */
function clipboardEvent(type: "copy" | "cut" | "paste", text = "") {
  const data = new Map<string, string>([["text/plain", text]]);
  const event = new Event(type, { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (format: string) => data.get(format) ?? "",
      setData: (format: string, value: string) => data.set(format, value),
    },
  });
  return { event, data };
}

describe("createClipboardHandler", () => {
  let stores: EditorStores;
  let handler: ReturnType<typeof createClipboardHandler>;
  const doc = () => stores.documents.getState().doc;

  beforeEach(() => {
    vi.useFakeTimers();
    stores = createEditorStores(scene());
    handler = createClipboardHandler(stores);
    stores.ui.getState().select(["a"]);
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
    window.getSelection()?.removeAllRanges();
  });

  it("copy writes the layers to the system clipboard and cancels the event", () => {
    handler.onShortcut({ type: "copy" });
    const { event, data } = clipboardEvent("copy");
    handler.onEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(data.get("text/plain")).toBe(serializeNodes(stores.ui.getState().clipboard!.nodes));
    vi.runAllTimers();
    expect(doc().root).toHaveLength(3);
  });

  it("cut removes the layers once, even after the fallback timer", () => {
    handler.onShortcut({ type: "cut" });
    handler.onEvent(clipboardEvent("cut").event);
    vi.runAllTimers();
    expect(doc().nodes.a).toBeUndefined();
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
  });

  it("paste reads the system clipboard; Ctrl+Shift+V pastes in place", () => {
    const other = createEditorStores(scene());
    other.ui.getState().select(["b"]);
    runAction({ type: "copy" }, other);
    const text = other.ui.getState().clipboard!.text;

    handler.onShortcut({ type: "paste", inPlace: true });
    const { event } = clipboardEvent("paste", text);
    handler.onEvent(event);
    vi.runAllTimers();
    expect(event.defaultPrevented).toBe(true);
    const [copy] = stores.ui.getState().selection;
    expect(doc().nodes[copy]).toMatchObject({ kind: "shape", shape: "star" });
    expect(doc().nodes[copy].transform).toEqual(doc().nodes.b.transform);
  });

  it("a paste from the browser's menu, with no shortcut, pastes with the offset", () => {
    runAction({ type: "copy" }, stores);
    handler.onEvent(clipboardEvent("paste", stores.ui.getState().clipboard!.text).event);
    const [copy] = stores.ui.getState().selection;
    expect(doc().nodes[copy].transform).toMatchObject({ x: 60, y: 50 });
  });

  it("cutting only locked layers leaves the system clipboard alone", () => {
    runAction({ type: "copy" }, stores);
    stores.documents.getState().apply((d) => updateNode(d, "b", { locked: true }));
    stores.ui.getState().select(["b"]);
    handler.onShortcut({ type: "cut" });
    const { event, data } = clipboardEvent("cut", "a link from another app");
    handler.onEvent(event);
    vi.runAllTimers();
    expect(event.defaultPrevented).toBe(false);
    expect(data.get("text/plain")).toBe("a link from another app");
    expect(doc().nodes.b).toBeDefined();
  });

  it("without an event (Safari), the shortcut runs on this tab's clipboard", () => {
    handler.onShortcut({ type: "copy" });
    vi.runAllTimers();
    expect(stores.ui.getState().clipboard?.nodes.root).toEqual(["a"]);
    handler.onShortcut({ type: "paste", inPlace: false });
    vi.runAllTimers();
    expect(doc().root).toHaveLength(4);
  });

  it("leaves typing in fields, and copying selected page text, to the browser", () => {
    const input = document.body.appendChild(document.createElement("input"));
    const typing = clipboardEvent("paste", "hello");
    input.dispatchEvent(typing.event);
    handler.onEvent(typing.event);
    expect(typing.event.defaultPrevented).toBe(false);

    const p = document.body.appendChild(document.createElement("p"));
    p.textContent = "Some text";
    window.getSelection()!.selectAllChildren(p);
    handler.onShortcut({ type: "copy" });
    const { event } = clipboardEvent("copy");
    handler.onEvent(event);
    vi.runAllTimers();
    expect(event.defaultPrevented).toBe(false);
    expect(stores.ui.getState().clipboard).toBeNull();
  });

  it("a cancelled click (on the canvas) clears selected page text, as a click normally does", () => {
    const p = document.body.appendChild(document.createElement("p"));
    p.textContent = "Some text";
    const press = (button: number, cancelled: boolean) => {
      window.getSelection()!.selectAllChildren(p);
      const e = new MouseEvent("pointerdown", { button, cancelable: true });
      if (cancelled) e.preventDefault();
      handler.onPress(e);
      return window.getSelection()!.toString();
    };
    // Not cancelled: the browser deals with the selection itself.
    expect(press(0, false)).toBe("Some text");
    // A right click keeps it, for the browser's Copy menu item.
    expect(press(2, true)).toBe("Some text");
    expect(press(0, true)).toBe("");
    handler.onShortcut({ type: "copy" });
    const { event } = clipboardEvent("copy");
    handler.onEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(stores.ui.getState().clipboard?.nodes.root).toEqual(["a"]);
  });
});
