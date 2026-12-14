import { describe, expect, it } from "vitest";
import { named } from "@/core/animation/easing";
import { upsertKeyframe } from "@/core/animation/tracks";
import { emptyAnimation } from "@/core/model/defaults";
import { sequentialIds } from "@/core/model/ids";
import { updateNode } from "@/core/model/tree";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import {
  addKeyframeAtPlayhead,
  applyPresetTo,
  deleteKeyframe,
  goToStart,
  presetTarget,
  scrubTo,
  togglePlay,
} from "./animation";
import { runAction } from "./commands";
import { resolveShortcut } from "./keymap";

const history = (stores: ReturnType<typeof createEditorStores>) =>
  stores.documents.temporal.getState().pastStates.length;

function animatedStores() {
  // "a" rotates 0 → 90 over 1 s (linear), starting after a 1 s delay.
  const animation = upsertKeyframe(
    upsertKeyframe(
      {
        ...emptyAnimation(),
        timing: {
          ...emptyAnimation().timing,
          duration: 1000,
          delay: 1000,
          iterations: 1,
          easing: named("linear"),
        },
      },
      "rotate",
      { id: "r0", offset: 0, value: 0 },
    ),
    "rotate",
    { id: "r1", offset: 1, value: 90 },
  );
  const doc = updateNode(withShape(emptyDoc(), "a"), "a", { animation });
  const stores = createEditorStores(doc);
  stores.ui.getState().select(["a"]);
  return stores;
}

describe("addKeyframeAtPlayhead", () => {
  it("adds a keyframe at the playhead's offset holding the current value, and selects it", () => {
    const stores = animatedStores();
    stores.playback.getState().setTime(1500);
    const id = addKeyframeAtPlayhead(stores, "a", "rotate", sequentialIds("k"));
    const keyframes = stores.documents.getState().doc.nodes.a.animation.tracks[0].keyframes;
    expect(keyframes.map((k) => [k.offset, k.value])).toEqual([
      [0, 0],
      [0.5, 45],
      [1, 90],
    ]);
    expect(stores.ui.getState().keyframe).toEqual({ nodeId: "a", prop: "rotate", id });
    expect(history(stores)).toBe(1);
  });

  it("at the end of a looping cycle adds a 100% key holding the end value", () => {
    const stores = animatedStores();
    stores.documents.getState().apply((d) =>
      updateNode(d, "a", {
        animation: {
          ...d.nodes.a.animation,
          timing: { ...d.nodes.a.animation.timing, iterations: "infinite" },
          tracks: [{ prop: "rotate", keyframes: [{ id: "r0", offset: 0, value: 0 }] }],
        },
      }),
    );
    stores.playback.getState().setTime(2003);
    addKeyframeAtPlayhead(stores, "a", "rotate", sequentialIds("k"));
    const keyframes = stores.documents.getState().doc.nodes.a.animation.tracks[0].keyframes;
    expect(keyframes.map((k) => [k.offset, k.value])).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it("on an existing keyframe it selects that one; untracked properties hold their rest value", () => {
    const stores = animatedStores();
    stores.playback.getState().setTime(2000);
    expect(addKeyframeAtPlayhead(stores, "a", "rotate", sequentialIds("k"))).toBe("r1");
    addKeyframeAtPlayhead(stores, "a", "scale", sequentialIds("s"));
    const scale = stores.documents.getState().doc.nodes.a.animation.tracks[1];
    expect(scale).toEqual({
      prop: "scale",
      keyframes: [{ id: "s0", offset: 1, value: { x: 1, y: 1 } }],
    });
    expect(addKeyframeAtPlayhead(stores, "missing", "scale")).toBeNull();
  });
});

describe("addKeyframeAtPlayhead on an instant jump", () => {
  it("selects the keyframe that shows there and changes nothing", () => {
    const stores = animatedStores();
    stores.documents.getState().apply((d) => {
      let animation = d.nodes.a.animation;
      animation = upsertKeyframe(animation, "fill", { id: "f0", offset: 0.5, value: "red" });
      animation = upsertKeyframe(animation, "fill", { id: "f1", offset: 0.5, value: "blue" });
      return updateNode(d, "a", { animation });
    });
    const before = stores.documents.getState().doc;
    stores.playback.getState().setTime(1500);
    expect(addKeyframeAtPlayhead(stores, "a", "fill")).toBe("f1");
    expect(stores.documents.getState().doc).toBe(before);
    expect(stores.ui.getState().keyframe).toEqual({ nodeId: "a", prop: "fill", id: "f1" });
  });

  it("a new color keyframe between two colors holds the blended color", () => {
    const stores = animatedStores();
    stores.documents.getState().apply((d) => {
      let animation = d.nodes.a.animation;
      animation = upsertKeyframe(animation, "fill", { id: "f0", offset: 0, value: "#000000" });
      animation = upsertKeyframe(animation, "fill", { id: "f1", offset: 1, value: "#ffffff" });
      return updateNode(d, "a", { animation });
    });
    stores.playback.getState().setTime(1500);
    addKeyframeAtPlayhead(stores, "a", "fill", sequentialIds("c"));
    const fill = stores.documents
      .getState()
      .doc.nodes.a.animation.tracks.find((t) => t.prop === "fill");
    expect(fill?.keyframes[1]).toEqual({ id: "c0", offset: 0.5, value: "#808080" });
  });
});

describe("presets", () => {
  it("applyPresetTo is one undo step and clears the keyframe selection", () => {
    const stores = animatedStores();
    stores.ui.getState().selectKeyframe({ nodeId: "a", prop: "rotate", id: "r0" });
    applyPresetTo(stores, "a", "pulse", sequentialIds("p"));
    const { animation } = stores.documents.getState().doc.nodes.a;
    expect(animation.tracks.map((t) => t.prop)).toEqual(["rotate", "scale"]);
    expect(animation.timing.iterations).toBe("infinite");
    expect(stores.ui.getState().keyframe).toBeNull();
    expect(history(stores)).toBe(1);
    stores.documents.getState().undo();
    expect(stores.documents.getState().doc.nodes.a.animation.tracks.map((t) => t.prop)).toEqual([
      "rotate",
    ]);
  });

  it("presetTarget tells groups and draw support apart", () => {
    const doc = withGroup(withShape(emptyDoc(), "a"), "g");
    expect(presetTarget(doc.nodes.g)).toEqual({ kind: "group", supportsDraw: false });
    expect(presetTarget(doc.nodes.a)).toEqual({ kind: "shape", supportsDraw: true });
    expect(() => applyPresetTo(createEditorStores(doc), "g", "draw-on")).toThrow(
      /can't be applied/,
    );
  });
});

describe("deleteKeyframe", () => {
  it("removes it and clears the selection if it was selected", () => {
    const stores = animatedStores();
    const ref = { nodeId: "a", prop: "rotate" as const, id: "r1" };
    stores.ui.getState().selectKeyframe(ref);
    deleteKeyframe(stores, ref);
    expect(stores.documents.getState().doc.nodes.a.animation.tracks[0].keyframes).toHaveLength(1);
    expect(stores.ui.getState().keyframe).toBeNull();
  });

  it("undoing away a selected keyframe clears the selection", () => {
    const stores = animatedStores();
    stores.playback.getState().setTime(1500);
    addKeyframeAtPlayhead(stores, "a", "rotate");
    expect(stores.ui.getState().keyframe).not.toBeNull();
    stores.documents.getState().undo();
    expect(stores.ui.getState().keyframe).toBeNull();
  });

  it("selecting another node clears the keyframe selection", () => {
    const stores = animatedStores();
    stores.ui.getState().selectKeyframe({ nodeId: "a", prop: "rotate", id: "r1" });
    stores.ui.getState().select(["a"]);
    expect(stores.ui.getState().keyframe).not.toBeNull();
    stores.ui.getState().select([]);
    expect(stores.ui.getState().keyframe).toBeNull();
  });
});

describe("playback commands", () => {
  it("Space toggles play, entering preview mode; at the end it starts over", () => {
    const stores = animatedStores();
    const space = resolveShortcut(
      { key: " ", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false },
      [],
    );
    expect(space).toEqual({ type: "togglePlay" });
    stores.playback.getState().setTime(5000);
    runAction(space!, stores);
    expect(stores.playback.getState()).toMatchObject({ playing: true, time: 0 });
    expect(stores.ui.getState().mode).toBe("preview");
    togglePlay(stores);
    expect(stores.playback.getState().playing).toBe(false);
  });

  it("scrubbing pauses and enters preview mode; switching tools returns to edit mode", () => {
    const stores = animatedStores();
    stores.playback.getState().setPlaying(true);
    scrubTo(stores, 1200);
    expect(stores.playback.getState()).toMatchObject({ playing: false, time: 1200 });
    expect(stores.ui.getState().mode).toBe("preview");
    stores.ui.getState().setTool("rect");
    expect(stores.ui.getState().mode).toBe("edit");
  });

  it("go to start, paused: the playhead moves to 0 in preview mode and stays paused", () => {
    const stores = animatedStores();
    stores.playback.getState().setTime(1500);
    const doc = stores.documents.getState().doc;
    goToStart(stores);
    expect(stores.playback.getState()).toMatchObject({ playing: false, time: 0 });
    expect(stores.ui.getState().mode).toBe("preview");
    expect(stores.documents.getState().doc).toBe(doc);
    expect(history(stores)).toBe(0);
  });

  it("go to start, playing: it restarts from 0 and keeps playing", () => {
    const stores = animatedStores();
    togglePlay(stores);
    stores.playback.getState().setTime(1500);
    goToStart(stores);
    expect(stores.playback.getState()).toMatchObject({ playing: true, time: 0 });
    expect(stores.ui.getState().mode).toBe("preview");
    expect(history(stores)).toBe(0);
  });

  it("Home goes to start", () => {
    const stores = animatedStores();
    const home = resolveShortcut(
      { key: "Home", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false },
      [],
    );
    expect(home).toEqual({ type: "goToStart" });
    stores.playback.getState().setTime(800);
    expect(runAction(home!, stores)).toBe(true);
    expect(stores.playback.getState().time).toBe(0);
  });
});
