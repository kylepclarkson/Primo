// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { apply } from "@/core/geometry/matrix";
import { union } from "@/core/geometry/bbox";
import { boundsIn, worldMatrix } from "@/core/model/selectors";
import { addNode } from "@/core/model/tree";
import { createShapeNode } from "@/core/model/defaults";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { sequentialIds } from "@/core/model/ids";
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
    ["h", {}, { type: "tool", tool: "hand" }],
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
    ["g", { ctrlKey: true }, { type: "group" }],
    ["G", { metaKey: true, shiftKey: true }, { type: "ungroup" }],
    ["d", { metaKey: true }, { type: "duplicate" }],
    ["c", { ctrlKey: true }, { type: "copy" }],
    ["x", { metaKey: true }, { type: "cut" }],
    ["v", { ctrlKey: true }, { type: "paste", inPlace: false }],
    ["V", { metaKey: true, shiftKey: true }, { type: "paste", inPlace: true }],
    [" ", {}, { type: "togglePlay" }],
    ["@", { shiftKey: true, code: "Digit2" }, { type: "zoomSelection" }],
    ['"', { shiftKey: true, code: "Digit2" }, { type: "zoomSelection" }],
    ["]", {}, { type: "layer", delta: 1 }],
    ["[", {}, { type: "layer", delta: -1 }],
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
    ["d", { ctrlKey: true, shiftKey: true }],
    ["c", { ctrlKey: true, shiftKey: true }],
    ["x", { ctrlKey: true, shiftKey: true }],
    ["v", { ctrlKey: true, altKey: true }],
    ["]", { altKey: true }],
    ["2", { code: "Digit2" }],
    ["@", { shiftKey: true }],
    ["@", { shiftKey: true, altKey: true, code: "Digit2" }],
    [" ", { shiftKey: true }],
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
  it("gives Home and End to a focused slider only", () => {
    for (const k of ["Home", "End"]) {
      expect(controlOwnsKey(el('<input type="range">'), k)).toBe(true);
      expect(controlOwnsKey(el("<button></button>"), k)).toBe(false);
      expect(controlOwnsKey(el('<input type="checkbox">'), k)).toBe(false);
      expect(controlOwnsKey(document.body, k)).toBe(false);
    }
    expect(resolve("Home")).toEqual({ type: "goToStart" });
    expect(resolve("Home", { shiftKey: true })).toBeNull();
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

  it("with auto-key, nudges key translate at the playhead, a run of them one undo step", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    stores.ui.getState().setAutoKey(true);
    stores.playback.getState().setTime(500);
    const env = { newId: sequentialIds("k") };
    runAction({ type: "nudge", dx: 1, dy: 0 }, stores, env);
    runAction({ type: "nudge", dx: 0, dy: 10 }, stores, env);
    const node = () => stores.documents.getState().doc.nodes.a;
    expect(node().transform).toMatchObject({ x: 10, y: 10 });
    expect(node().animation.tracks[0].keyframes.map((k) => [k.offset, k.value])).toEqual([
      [0, { x: 0, y: 0 }],
      [0.5, { x: 1, y: 10 }],
    ]);
    expect(stores.ui.getState().mode).toBe("preview");
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
    // During playback, a nudge stops it first and keys the frame it stopped on.
    stores.playback.getState().setPlaying(true);
    runAction({ type: "nudge", dx: 1, dy: 0 }, stores, env);
    expect(stores.playback.getState()).toMatchObject({ playing: false, time: 500 });
    // At another time, a new step.
    stores.playback.getState().setTime(250);
    runAction({ type: "nudge", dx: 1, dy: 0 }, stores, env);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(2);
    runAction({ type: "undo" }, stores);
    runAction({ type: "undo" }, stores);
    expect(node().animation.tracks).toEqual([]);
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

  it("never deletes a locked layer, and says so", () => {
    const stores = setup();
    stores.ui.getState().select(["a", "c"]);
    expect(runAction({ type: "delete" }, stores)).toBe(true);
    expect(stores.documents.getState().doc.nodes.a).toBeUndefined();
    expect(stores.documents.getState().doc.nodes.c).toBeDefined();
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
    expect(stores.ui.getState().notice?.message).toBe(
      "Locked layers, and groups with a locked layer inside, weren't deleted.",
    );

    stores.ui.getState().select(["c"]);
    expect(runAction({ type: "delete" }, stores)).toBe(true);
    expect(stores.documents.getState().doc.nodes.c).toBeDefined();
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
    expect(stores.ui.getState().notice?.message).toMatch(/can't be deleted/);
  });

  it("protects layers inside a locked group, and groups holding a locked layer", () => {
    const base = withShape(withShape(withGroup(emptyDoc(), "g"), "x", { parent: "g" }), "y", {
      parent: "g",
    });
    const lockedChild = createEditorStores(updateNode(base, "y", { locked: true }));
    lockedChild.ui.getState().select(["g"]);
    runAction({ type: "delete" }, lockedChild);
    expect(lockedChild.documents.getState().doc.nodes.g).toBeDefined();
    lockedChild.ui.getState().select(["x"]);
    runAction({ type: "delete" }, lockedChild);
    expect(lockedChild.documents.getState().doc.nodes.x).toBeUndefined();

    const lockedGroup = createEditorStores(updateNode(base, "g", { locked: true }));
    lockedGroup.ui.getState().select(["x"]);
    runAction({ type: "delete" }, lockedGroup);
    expect(lockedGroup.documents.getState().doc.nodes.x).toBeDefined();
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

  it("zoom to selection asks the canvas to frame the selection's bounds", () => {
    const stores = setup();
    expect(runAction({ type: "zoomSelection" }, stores)).toBe(false);
    expect(stores.ui.getState().frame).toBeNull();
    stores.ui.getState().select(["a", "c"]);
    expect(runAction({ type: "zoomSelection" }, stores)).toBe(true);
    const doc = stores.documents.getState().doc;
    const expected = union([boundsIn(doc, "a")!, boundsIn(doc, "c")!]);
    expect(stores.ui.getState().frame).toEqual({ rect: expected, request: 1 });
    // Asking again is a new request, even for the same rect.
    runAction({ type: "zoomSelection" }, stores);
    expect(stores.ui.getState().frame?.request).toBe(2);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
  });

  it("zoom to selection frames the pose on screen while previewing an animation", () => {
    const stores = setup();
    stores.documents.getState().apply((d) =>
      updateNode(d, "b", {
        animation: {
          timing: { ...d.nodes.b.animation.timing, duration: 1000, delay: 0 },
          tracks: [
            {
              prop: "translate",
              keyframes: [
                { id: "t0", offset: 0, value: { x: 800, y: 0 } },
                { id: "t1", offset: 1, value: { x: 800, y: 0 } },
              ],
            },
          ],
        },
      }),
    );
    stores.ui.getState().select(["b"]);
    const rest = boundsIn(stores.documents.getState().doc, "b")!;
    runAction({ type: "zoomSelection" }, stores);
    expect(stores.ui.getState().frame?.rect).toEqual(rest);
    stores.ui.getState().setMode("preview");
    stores.playback.getState().setTime(500);
    runAction({ type: "zoomSelection" }, stores);
    expect(stores.ui.getState().frame?.rect.x).toBeCloseTo(rest.x + 800);
  });

  it("groups the selection as one undo step, selecting the new group", () => {
    const stores = setup();
    const world = (id: string) =>
      apply(worldMatrix(stores.documents.getState().doc, id), { x: 0, y: 0 });
    const before = [world("a"), world("b")];
    stores.ui.getState().select(["a", "b"]);
    expect(runAction({ type: "group" }, stores)).toBe(true);
    const doc = stores.documents.getState().doc;
    const [groupId] = stores.ui.getState().selection;
    expect(doc.nodes[groupId]).toMatchObject({ kind: "group", children: ["a", "b"] });
    expect(doc.root).toEqual([groupId, "c"]);
    expect([world("a"), world("b")]).toEqual(before);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
  });

  it("ungroups, selecting the children; asks first when the group is animated", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 50, rotation: 30 } });
    doc = withShape(doc, "x", { parent: "g" });
    doc = withShape(doc, "y", { parent: "g" });
    doc = withShape(doc, "z");
    const animated = updateNode(doc, "g", {
      animation: {
        ...doc.nodes.g.animation,
        tracks: [{ prop: "opacity", keyframes: [{ id: "k0", offset: 0, value: 1 }] }],
      },
    });

    const plain = createEditorStores(doc);
    plain.ui.getState().select(["g", "z"]);
    const never = () => {
      throw new Error("should not ask");
    };
    runAction({ type: "ungroup" }, plain, { confirm: never });
    expect(plain.documents.getState().doc.root).toEqual(["x", "y", "z"]);
    expect(plain.ui.getState().selection).toEqual(["z", "x", "y"]);

    const stores = createEditorStores(animated);
    stores.ui.getState().select(["g"]);
    const asked: string[] = [];
    runAction({ type: "ungroup" }, stores, { confirm: (m) => (asked.push(m), false) });
    expect(asked[0]).toContain('"Group"');
    expect(stores.documents.getState().doc.nodes.g).toBeDefined();
    runAction({ type: "ungroup" }, stores, { confirm: () => true });
    expect(stores.documents.getState().doc.nodes.g).toBeUndefined();
    expect(stores.ui.getState().selection).toEqual(["x", "y"]);
  });

  it("combines the selection into one shape as one undo step, selecting it", () => {
    const stores = setup();
    stores.ui.getState().select(["a", "b"]);
    const never = () => {
      throw new Error("should not ask");
    };
    expect(runAction({ type: "combine", op: "union" }, stores, { confirm: never })).toBe(true);
    const doc = stores.documents.getState().doc;
    const [id] = stores.ui.getState().selection;
    expect(doc.nodes[id]).toMatchObject({ kind: "shape", shape: "path", name: "Union" });
    expect(doc.root).toEqual([id, "c"]);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(1);
    runAction({ type: "undo" }, stores);
    expect(stores.documents.getState().doc.root).toEqual(["a", "b", "c"]);
  });

  it("combine does nothing with fewer than two shapes with an area", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    expect(runAction({ type: "combine", op: "union" }, stores)).toBe(false);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
  });

  it("combine asks before dropping animations, and changes nothing if declined", () => {
    let doc = withShape(withShape(emptyDoc(), "a"), "b", { transform: { x: 10 } });
    doc = updateNode(doc, "b", {
      name: "Spinner",
      animation: {
        ...doc.nodes.b.animation,
        tracks: [{ prop: "opacity", keyframes: [{ id: "k0", offset: 0, value: 1 }] }],
      },
    });
    const stores = createEditorStores(doc);
    stores.ui.getState().select(["a", "b"]);
    const asked: string[] = [];
    runAction({ type: "combine", op: "union" }, stores, { confirm: (m) => (asked.push(m), false) });
    expect(asked).toEqual(['Combining drops the animation on "Spinner". Combine anyway?']);
    expect(stores.documents.getState().doc).toBe(doc);
    runAction({ type: "combine", op: "union" }, stores, { confirm: () => true });
    expect(stores.documents.getState().doc.root).toHaveLength(1);
  });

  it("combine asks before moving a piece into or out of an animated group", () => {
    let doc = withShape(emptyDoc(), "a");
    doc = withGroup(doc, "g");
    doc = withShape(doc, "b", { parent: "g", transform: { x: 10 } });
    doc = withShape(doc, "other", { parent: "g", transform: { x: 50 } });
    doc = updateNode(doc, "g", {
      name: "Spinner",
      animation: {
        ...doc.nodes.g.animation,
        tracks: [{ prop: "opacity", keyframes: [{ id: "k0", offset: 0, value: 1 }] }],
      },
    });
    const stores = createEditorStores(doc);
    stores.ui.getState().select(["a", "b"]);
    const asked: string[] = [];
    runAction({ type: "combine", op: "union" }, stores, { confirm: (m) => (asked.push(m), false) });
    expect(asked).toEqual([
      'The result goes into the topmost shape\'s group, so the animation on "Spinner" will move ' +
        "different parts of it than before. Combine anyway?",
    ]);
    expect(stores.documents.getState().doc).toBe(doc);
  });

  it("combine leaves the shapes alone and says so when nothing would be left", () => {
    const stores = setup();
    stores.ui.getState().select(["a", "c"]);
    stores.documents
      .getState()
      .apply((d) => updateNode(d, "c", { transform: { ...d.nodes.c.transform, x: 500, y: 500 } }));
    const before = stores.documents.getState().doc;
    expect(runAction({ type: "combine", op: "intersect" }, stores)).toBe(true);
    expect(stores.documents.getState().doc).toBe(before);
    expect(stores.ui.getState().notice?.message).toBe(
      "Intersect would leave nothing, so the shapes are unchanged.",
    );
    expect(stores.ui.getState().selection).toEqual(["a", "c"]);
  });

  it("combine says why when the shapes are in a group scaled to 0", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { scaleX: 0 } });
    doc = withShape(doc, "a", { parent: "g" });
    doc = withShape(doc, "b", { parent: "g", transform: { x: 10 } });
    const stores = createEditorStores(doc);
    stores.ui.getState().select(["a", "b"]);
    expect(runAction({ type: "combine", op: "union" }, stores)).toBe(true);
    expect(stores.documents.getState().doc).toBe(doc);
    expect(stores.ui.getState().notice).toMatchObject({
      kind: "error",
      message: "These shapes are in a group scaled to 0, so they can't be combined.",
    });
  });

  it("ungroup does nothing without a selected group", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    expect(runAction({ type: "ungroup" }, stores)).toBe(false);
  });

  it("duplicates with new ids and a small offset, selecting the copies", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    runAction({ type: "duplicate" }, stores);
    const doc = stores.documents.getState().doc;
    const [copy] = stores.ui.getState().selection;
    expect(copy).not.toBe("a");
    expect(doc.root).toEqual(["a", copy, "b", "c"]);
    expect(doc.nodes[copy].transform).toMatchObject({ x: 20, y: 20 });
    expect(doc.nodes[copy].name).toBe(`${doc.nodes.a.name} copy`);
  });

  it("moves the selection a layer up or down", () => {
    const stores = setup();
    stores.ui.getState().select(["a"]);
    runAction({ type: "layer", delta: 1 }, stores);
    expect(stores.documents.getState().doc.root).toEqual(["b", "a", "c"]);
    runAction({ type: "layer", delta: -1 }, stores);
    expect(stores.documents.getState().doc.root).toEqual(["a", "b", "c"]);
  });

  it("group, duplicate and layer moves need a selection", () => {
    const stores = setup();
    for (const type of ["group", "duplicate"] as const) {
      expect(runAction({ type }, stores)).toBe(false);
    }
    expect(runAction({ type: "layer", delta: 1 }, stores)).toBe(false);
    expect(stores.documents.temporal.getState().pastStates).toHaveLength(0);
  });

  it("ungrouping a group with a selected group inside it never selects a deleted id", () => {
    let doc = withGroup(emptyDoc(), "outer");
    doc = withGroup(doc, "inner", { parent: "outer" });
    doc = withShape(doc, "x", { parent: "inner" });
    doc = withShape(doc, "y", { parent: "outer" });
    const stores = createEditorStores(doc);
    stores.ui.getState().select(["outer", "inner"]);
    runAction({ type: "ungroup" }, stores);
    const after = stores.documents.getState().doc;
    expect(after.root).toEqual(["x", "y"]);
    expect(stores.ui.getState().selection).toEqual(["y", "x"]);
  });
});
