import { describe, expect, it } from "vitest";
import { createShapeNode } from "@/core/model/defaults";
import { addNode, removeNodes, updateNode } from "@/core/model/tree";
import { BUILT_IN_SHAPES } from "@/core/shapes";
import { path } from "@/core/shapes/path";
import { createShapeRegistry } from "@/core/shapes/registry";
import { emptyDoc } from "@/core/testing";
import { createDocumentStore, HISTORY_LIMIT } from "./document-store";
import { createEditorStores } from "./editor-stores";
import { createUiStore, SELECT_TOOL } from "./ui-store";

const rect = (id: string) =>
  createShapeNode("rect", { width: 10, height: 10, rx: 0 }, { id, transform: { x: 50, y: 50 } });

const setup = () => {
  const stores = createEditorStores(emptyDoc());
  const docs = stores.documents;
  const history = () => docs.temporal.getState();
  return { stores, docs, history, doc: () => docs.getState().doc };
};

describe("document store", () => {
  it("records one undo step per change, and undo/redo walk them", () => {
    const { docs, history, doc } = setup();
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().apply((d) => addNode(d, rect("b")));
    expect(history().pastStates).toHaveLength(2);

    docs.getState().undo();
    expect(Object.keys(doc().nodes)).toEqual(["a"]);
    docs.getState().undo();
    expect(doc().root).toEqual([]);
    docs.getState().redo();
    docs.getState().redo();
    expect(doc().root).toEqual(["a", "b"]);
  });

  it("applyMerged joins a run of changes with the same key into one undo step", () => {
    const { docs, history, doc } = setup();
    const move = (x: number) => (d: ReturnType<typeof doc>) =>
      updateNode(d, "a", { transform: { ...d.nodes.a.transform, x } });
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().applyMerged("nudge", move(1));
    docs.getState().applyMerged("nudge", move(2));
    expect(history().pastStates).toHaveLength(2);
    // Another key, or anything else changing the document in between, starts a new step.
    docs.getState().applyMerged("other", move(3));
    expect(history().pastStates).toHaveLength(3);
    docs.getState().apply(move(4));
    docs.getState().applyMerged("other", move(5));
    expect(history().pastStates).toHaveLength(5);
    // After undo, the same key doesn't join the undone step.
    docs.getState().undo();
    docs.getState().applyMerged("other", move(6));
    expect(history().pastStates).toHaveLength(5);
    expect(history().futureStates).toHaveLength(0);
    docs.getState().undo();
    expect(doc().nodes.a.transform.x).toBe(4);
  });

  it("ignores recipes that return the same document", () => {
    const { docs, history } = setup();
    docs.getState().apply((d) => d);
    expect(history().pastStates).toHaveLength(0);
  });

  it("turns a whole gesture into exactly one undo step", () => {
    const { docs, history, doc } = setup();
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().beginGesture();
    for (let x = 51; x <= 80; x++) {
      docs
        .getState()
        .apply((d) => updateNode(d, "a", { transform: { ...d.nodes.a.transform, x } }));
    }
    docs.getState().endGesture();
    expect(history().pastStates).toHaveLength(2);
    expect(doc().nodes.a.transform.x).toBe(80);

    docs.getState().undo();
    expect(doc().nodes.a.transform.x).toBe(50);
    docs.getState().redo();
    expect(doc().nodes.a.transform.x).toBe(80);
  });

  it("a gesture that changes nothing records nothing, and nested begins are ignored", () => {
    const { docs, history } = setup();
    docs.getState().beginGesture();
    docs.getState().beginGesture();
    docs.getState().endGesture();
    docs.getState().endGesture();
    expect(history().pastStates).toHaveLength(0);
    expect(history().isTracking).toBe(true);
  });

  it("a new change after undo clears the redo stack, including from a gesture", () => {
    const { docs, history } = setup();
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().undo();
    expect(history().futureStates).toHaveLength(1);
    docs.getState().beginGesture();
    docs.getState().apply((d) => addNode(d, rect("b")));
    docs.getState().endGesture();
    expect(history().futureStates).toHaveLength(0);
  });

  it("cancelGesture restores the starting document and records nothing", () => {
    const { docs, history, doc } = setup();
    const before = doc();
    docs.getState().beginGesture();
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().cancelGesture();
    expect(doc()).toBe(before);
    expect(history().pastStates).toHaveLength(0);
    expect(docs.getState().inGesture()).toBe(false);
  });

  it("undo during a gesture commits the gesture first", () => {
    const { docs, doc } = setup();
    docs.getState().beginGesture();
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().undo();
    expect(doc().root).toEqual([]);
    docs.getState().redo();
    expect(doc().root).toEqual(["a"]);
  });

  it(`keeps at most ${HISTORY_LIMIT} steps, from gestures too`, () => {
    const { docs, history } = setup();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
      docs.getState().beginGesture();
      docs.getState().apply((d) => addNode(d, rect(`n${i}`)));
      docs.getState().endGesture();
    }
    expect(history().pastStates).toHaveLength(HISTORY_LIMIT);
  });

  it("reset starts a new document with an empty history", () => {
    const { docs, history, doc } = setup();
    docs.getState().apply((d) => addNode(d, rect("a")));
    const fresh = emptyDoc();
    docs.getState().reset(fresh);
    expect(doc()).toBe(fresh);
    expect(history().pastStates).toHaveLength(0);
  });
});

describe("ui store", () => {
  it("auto-key on shows the frame at the playhead; off goes back to the resting pose", () => {
    const { stores } = setup();
    stores.ui.getState().setAutoKey(true);
    expect(stores.ui.getState()).toMatchObject({ autoKey: true, mode: "preview" });
    stores.ui.getState().setAutoKey(false);
    expect(stores.ui.getState()).toMatchObject({ autoKey: false, mode: "edit" });
  });

  it("is never part of the undo history", () => {
    const { stores, history } = setup();
    stores.ui.getState().select(["x"]);
    stores.ui.getState().setTool("rect");
    stores.ui.getState().zoomIn();
    stores.ui.getState().setDraft({ shape: "rect", geometry: {}, center: { x: 0, y: 0 } });
    expect(history().pastStates).toHaveLength(0);
  });

  it("drops deleted nodes from the selection, including after undo", () => {
    const { stores, docs } = setup();
    docs.getState().apply((d) => addNode(d, rect("a")));
    docs.getState().apply((d) => addNode(d, rect("b")));
    stores.ui.getState().select(["a", "b"]);

    docs.getState().undo(); // removes "b"
    expect(stores.ui.getState().selection).toEqual(["a"]);
    docs.getState().apply((d) => removeNodes(d, ["a"]));
    expect(stores.ui.getState().selection).toEqual([]);
  });

  it("selecting dedupes ids; changing tool clears the draft and returns to edit mode", () => {
    const { stores } = setup();
    const ui = stores.ui.getState;
    ui().select(["a", "a", "b"]);
    expect(ui().selection).toEqual(["a", "b"]);
    ui().setDraft({ shape: "rect", geometry: {}, center: { x: 0, y: 0 } });
    ui().setMode("preview");
    ui().setTool(SELECT_TOOL);
    expect(ui().draft).toBeNull();
    expect(ui().mode).toBe("edit");
  });

  it("checks the edited path against the editor's own shape registry", () => {
    // "blob" is a point-editable shape only this editor knows.
    const registry = createShapeRegistry([...BUILT_IN_SHAPES, { ...path, type: "blob" }]);
    const docs = createDocumentStore(emptyDoc());
    const ui = createUiStore(docs, registry);
    const geometry = path.example();
    docs
      .getState()
      .apply((d) => addNode(d, createShapeNode("blob", geometry, { id: "b", registry })));
    ui.getState().enterPathEdit("b");
    ui.getState().setPathVertex({ subpath: 0, index: 3 });
    docs.getState().apply((d) => updateNode(d, "b", { name: "Renamed" }));
    expect(ui.getState().pathEdit).toEqual({ id: "b", vertex: { subpath: 0, index: 3 } });
    // The point went away: still editing, with no point selected.
    docs.getState().apply((d) =>
      updateNode(d, "b", {
        geometry: {
          ...geometry,
          subpaths: [{ ...geometry.subpaths[0], nodes: geometry.subpaths[0].nodes.slice(0, 3) }],
        },
      }),
    );
    expect(ui.getState().pathEdit).toEqual({ id: "b", vertex: null });

    // The app's default registry doesn't know "blob": no point editing there.
    const plain = createUiStore(docs);
    plain.getState().enterPathEdit("b");
    docs.getState().apply((d) => updateNode(d, "b", { name: "Again" }));
    expect(plain.getState().pathEdit).toBeNull();
  });

  it("zooms through the presets within limits; fit mode is turned off by manual zoom", () => {
    const { stores } = setup();
    const ui = stores.ui.getState;
    expect(ui().zoomToFit).toBe(true);
    ui().fitZoom(0.8);
    ui().zoomIn();
    expect(ui().zoom).toBe(1);
    expect(ui().zoomToFit).toBe(false);
    ui().zoomOut();
    ui().zoomOut();
    expect(ui().zoom).toBe(0.5);
    ui().setZoom(100);
    expect(ui().zoom).toBe(8);
    ui().zoomIn();
    expect(ui().zoom).toBe(8);
    ui().setZoom(0);
    ui().zoomOut();
    expect(ui().zoom).toBe(0.1);
    expect(ui().fitRequests).toBe(0);
    ui().zoomFit();
    expect(ui().zoomToFit).toBe(true);
    ui().zoomFit(); // already fitted: still counted, so the canvas re-centers
    expect(ui().fitRequests).toBe(2);
  });
});

describe("playback store", () => {
  it("keeps time non-negative", () => {
    const { stores } = setup();
    const p = stores.playback.getState;
    p().setTime(-5);
    expect(p().time).toBe(0);
    p().setTime(250);
    p().setPlaying(true);
    p().setLoop(false);
    expect([p().time, p().playing, p().loop]).toEqual([250, true, false]);
  });
});
