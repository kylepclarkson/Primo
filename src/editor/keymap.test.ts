// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { addNode } from "@/core/model/tree";
import { createShapeNode } from "@/core/model/defaults";
import { emptyDoc, withShape } from "@/core/testing";
import { updateNode } from "@/core/model/tree";
import { createEditorStores } from "@/store/editor-stores";
import { SELECT_TOOL } from "@/store/ui-store";
import { runAction } from "./commands";
import { controlOwnsKey, isTypingTarget, resolveShortcut, type KeyInput } from "./keymap";
import { toolList } from "./tools";

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});
const tools = toolList();
const resolve = (k: string, mods: Partial<KeyInput> = {}) => resolveShortcut(key(k, mods), tools);

describe("resolveShortcut", () => {
  it.each([
    ["v", {}, { type: "tool", tool: "select" }],
    ["V", {}, { type: "tool", tool: "select" }],
    ["r", {}, { type: "tool", tool: "rect" }],
    ["o", {}, { type: "tool", tool: "ellipse" }],
    ["l", {}, { type: "tool", tool: "line" }],
    ["z", { ctrlKey: true }, { type: "undo" }],
    ["z", { metaKey: true }, { type: "undo" }],
    ["Z", { ctrlKey: true, shiftKey: true }, { type: "redo" }],
    ["z", { metaKey: true, shiftKey: true }, { type: "redo" }],
    ["y", { ctrlKey: true }, { type: "redo" }],
    ["a", { metaKey: true }, { type: "selectAll" }],
    ["Delete", {}, { type: "delete" }],
    ["Backspace", {}, { type: "delete" }],
    ["Escape", {}, { type: "escape" }],
    ["ArrowLeft", {}, { type: "nudge", dx: -1, dy: 0 }],
    ["ArrowDown", {}, { type: "nudge", dx: 0, dy: 1 }],
    ["ArrowUp", { shiftKey: true }, { type: "nudge", dx: 0, dy: -10 }],
    ["ArrowRight", { shiftKey: true }, { type: "nudge", dx: 10, dy: 0 }],
    ["=", { ctrlKey: true }, { type: "zoomIn" }],
    ["+", { metaKey: true, shiftKey: true }, { type: "zoomIn" }],
    ["-", { ctrlKey: true }, { type: "zoomOut" }],
    ["0", { ctrlKey: true }, { type: "zoomFit" }],
  ] as const)("%s %o → %o", (k, mods, expected) => {
    expect(resolve(k, mods)).toEqual(expected);
  });

  it.each([
    ["q", {}],
    ["r", { shiftKey: true }],
    ["r", { altKey: true }],
    ["r", { ctrlKey: true }],
    ["z", { ctrlKey: true, altKey: true }],
    ["ArrowLeft", { altKey: true }],
    ["y", { ctrlKey: true, shiftKey: true }],
  ] as const)("%s %o does nothing", (k, mods) => {
    expect(resolve(k, mods)).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("is true for text fields and false for buttons, checkboxes, sliders and the page", () => {
    const el = (html: string) => {
      const div = document.createElement("div");
      div.innerHTML = html;
      return div.firstElementChild;
    };
    expect(isTypingTarget(el('<input type="text">'))).toBe(true);
    expect(isTypingTarget(el('<input type="number">'))).toBe(true);
    expect(isTypingTarget(el("<textarea></textarea>"))).toBe(true);
    expect(isTypingTarget(el("<select></select>"))).toBe(true);
    expect(isTypingTarget(el('<div contenteditable="true"></div>'))).toBe(false); // jsdom lacks isContentEditable
    expect(isTypingTarget(el('<input type="range">'))).toBe(false);
    expect(isTypingTarget(el('<input type="checkbox">'))).toBe(false);
    expect(isTypingTarget(el("<button></button>"))).toBe(false);
    expect(isTypingTarget(document.body)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("controlOwnsKey", () => {
  const el = (html: string) => {
    const div = document.createElement("div");
    div.innerHTML = html;
    return div.firstElementChild;
  };
  it("gives arrows, Delete and Backspace to a focused slider, checkbox or button", () => {
    for (const html of ['<input type="range">', '<input type="checkbox">', "<button></button>"]) {
      for (const k of ["ArrowLeft", "ArrowDown", "Delete", "Backspace"]) {
        expect(controlOwnsKey(el(html), k), `${html} ${k}`).toBe(true);
      }
      expect(controlOwnsKey(el(html), "z"), html).toBe(false);
      expect(controlOwnsKey(el(html), "Escape"), html).toBe(false);
    }
  });
  it("gives every key to a text field, and none to the page", () => {
    expect(controlOwnsKey(el('<input type="text">'), "z")).toBe(true);
    expect(controlOwnsKey(document.body, "ArrowLeft")).toBe(false);
    expect(controlOwnsKey(null, "Delete")).toBe(false);
  });
});

describe("runAction", () => {
  const setup = () => {
    let doc = withShape(withShape(emptyDoc(), "a", { transform: { x: 10, y: 10 } }), "b");
    doc = addNode(doc, createShapeNode("rect", { width: 5, height: 5, rx: 0 }, { id: "c" }));
    doc = updateNode(doc, "c", { locked: true });
    return createEditorStores(doc);
  };

  it("nudges the selection by one undo step per press, skipping locked nodes", () => {
    const stores = setup();
    stores.ui.getState().select(["a", "c"]);
    expect(runAction({ type: "nudge", dx: 10, dy: -1 }, stores)).toBe(true);
    const { nodes } = stores.documents.getState().doc;
    expect(nodes.a.transform).toMatchObject({ x: 20, y: 9 });
    expect(nodes.c.transform).toMatchObject({ x: 0, y: 0 });
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
  });

  it("deletes the selection, and undo brings it back", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    runAction({ type: "delete" }, stores);
    expect(stores.documents.getState().doc.nodes.a).toBeUndefined();
    expect(stores.ui.getState().selection).toEqual([]);
    runAction({ type: "undo" }, stores);
    expect(stores.documents.getState().doc.nodes.a).toBeDefined();
    runAction({ type: "redo" }, stores);
    expect(stores.documents.getState().doc.nodes.a).toBeUndefined();
  });

  it("reports when there is nothing to delete or nudge", () => {
    const stores = setup();
    expect(runAction({ type: "delete" }, stores)).toBe(false);
    expect(runAction({ type: "nudge", dx: 1, dy: 0 }, stores)).toBe(false);
  });

  it("select all picks the visible, unlocked top-level nodes", () => {
    const stores = setup();
    runAction({ type: "selectAll" }, stores);
    expect(stores.ui.getState().selection).toEqual(["a", "b"]);
  });

  it("escape leaves a draw tool first, then clears the selection", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    runAction({ type: "tool", tool: "rect" }, stores);
    runAction({ type: "escape" }, stores);
    expect(stores.ui.getState().tool).toBe(SELECT_TOOL);
    expect(stores.ui.getState().selection).toEqual(["a"]);
    runAction({ type: "escape" }, stores);
    expect(stores.ui.getState().selection).toEqual([]);
  });

  it("zoom actions drive the UI store", () => {
    const stores = setup();
    runAction({ type: "zoomIn" }, stores);
    expect(stores.ui.getState().zoom).toBe(1.5);
    runAction({ type: "zoomOut" }, stores);
    runAction({ type: "zoomOut" }, stores);
    expect(stores.ui.getState().zoom).toBe(0.75);
    runAction({ type: "zoomFit" }, stores);
    expect(stores.ui.getState().zoomToFit).toBe(true);
  });
});
