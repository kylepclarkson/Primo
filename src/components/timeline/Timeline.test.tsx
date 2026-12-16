// @vitest-environment jsdom
/**
 * The timeline and the Inspector's animation sections, in the full editor.
 * jsdom has no layout: lanes are stubbed to sit at client x 0–1000.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { named } from "@/core/animation/easing";
import { upsertKeyframe } from "@/core/animation/tracks";
import type { Animation } from "@/core/animation/types";
import { buildIR, emitCss } from "@/core/export";
import { emptyAnimation } from "@/core/model/defaults";
import { addNode, updateNode } from "@/core/model/tree";
import type { PrimoDocument } from "@/core/model/types";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { TIMELINE_HEIGHT, TIMELINE_MIN_HEIGHT } from "@/store/ui-store";
import { Editor } from "../Editor";
import { maxTimelineHeight } from "@/editor/layout";

const LANE_WIDTH = 1000;

beforeAll(() => {
  const el = window.Element.prototype as unknown as Record<string, unknown>;
  el.setPointerCapture = () => {};
  el.hasPointerCapture = () => true;
  el.releasePointerCapture = () => {};
  const svg = window.SVGElement.prototype as unknown as Record<string, unknown>;
  svg.getScreenCTM = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  vi.spyOn(window.Element.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: LANE_WIDTH,
    bottom: 20,
    width: LANE_WIDTH,
    height: 20,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
});
afterEach(cleanup);

/** "a": rotate 0 → 90 at 0% and 100%, 1 s, once, no delay. The timeline is then 1 s long. */
function animatedDoc(): PrimoDocument {
  let animation: Animation = {
    ...emptyAnimation(),
    timing: { ...emptyAnimation().timing, duration: 1000, iterations: 1, easing: named("linear") },
  };
  animation = upsertKeyframe(animation, "rotate", { id: "r0", offset: 0, value: 0 });
  animation = upsertKeyframe(animation, "rotate", { id: "r1", offset: 1, value: 90 });
  return updateNode(withShape(emptyDoc(), "a"), "a", { animation, name: "Box" });
}

function setup(doc = animatedDoc(), select: string[] = ["a"]) {
  const stores = createEditorStores(doc);
  act(() => stores.ui.getState().select(select));
  render(<Editor stores={stores} />);
  const timeline = within(screen.getByRole("region", { name: "Timeline" }));
  const inspector = within(screen.getByRole("complementary", { name: "Inspector" }));
  return {
    stores,
    timeline,
    inspector,
    doc: () => stores.documents.getState().doc,
    animation: (id = "a") => stores.documents.getState().doc.nodes[id].animation,
    undoSteps: () => stores.documents.temporal.getState().pastStates.length,
    marker: (name: string) => timeline.getByRole("button", { name }),
  };
}

const css = (doc: PrimoDocument) => emitCss(buildIR(doc), { reducedMotion: false });

describe("track rows", () => {
  it("shows a row per property the layer can animate", () => {
    const { timeline } = setup();
    expect(timeline.getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual([
      "Move track",
      "Rotate track",
      "Scale track",
      "Opacity track",
      "Fill track",
      "Stroke track",
      "Draw on track",
    ]);
    expect(timeline.getByText("Box")).toBeTruthy();
  });

  it("groups get transform and opacity rows only; several layers get a hint", () => {
    const doc = withGroup(withShape(emptyDoc(), "a"), "g");
    setup(doc, ["g"]);
    const timeline = within(screen.getByRole("region", { name: "Timeline" }));
    expect(timeline.getAllByRole("group")).toHaveLength(4);
    cleanup();
    const multi = setup(withShape(withShape(emptyDoc(), "a"), "b"), ["a", "b"]);
    expect(multi.timeline.queryAllByRole("group")).toHaveLength(0);
    expect(multi.timeline.getByText("Select one layer to edit its animation.")).toBeTruthy();
  });
});

/**
 * root: [still, g: [x], a]. "a" (Box) runs 0–1 s as in `animatedDoc`; "x"
 * (Ball) rotates from 0.5 s to 1.5 s; "still" isn't animated.
 */
function overviewDoc(): PrimoDocument {
  let d = withShape(emptyDoc(), "still");
  d = withGroup(d, "g");
  d = withShape(d, "x", { parent: "g" });
  d = updateNode(d, "g", { name: "Team" });
  let ball: Animation = {
    ...emptyAnimation(),
    timing: { ...emptyAnimation().timing, delay: 500, duration: 1000, iterations: 1 },
  };
  ball = upsertKeyframe(ball, "rotate", { id: "x0", offset: 0, value: 0 });
  ball = upsertKeyframe(ball, "rotate", { id: "x1", offset: 1, value: 90 });
  d = updateNode(d, "x", { animation: ball, name: "Ball" });
  const box = animatedDoc().nodes.a;
  return addNode(d, box, { parent: null });
}

describe("overview", () => {
  const rowNames = (timeline: ReturnType<typeof setup>["timeline"]) =>
    timeline.getAllByRole("group").map((g) => g.getAttribute("aria-label"));

  it("with nothing selected, shows a row per animated layer and the groups holding them", () => {
    const { timeline } = setup(overviewDoc(), []);
    expect(rowNames(timeline)).toEqual(["Box animation", "Team animation", "Ball animation"]);
    expect(timeline.getByText("Select a layer to animate it.")).toBeTruthy();
  });

  it("spans run from the delay to the end; the timeline is 1.5 s long here", () => {
    const { timeline } = setup(overviewDoc(), []);
    const span = (name: string) =>
      within(timeline.getByRole("group", { name })).getByTestId("span").style;
    expect(parseFloat(span("Ball animation").left)).toBeCloseTo((500 / 1500) * 100);
    expect(parseFloat(span("Ball animation").width)).toBeCloseTo((1000 / 1500) * 100);
    expect(parseFloat(span("Box animation").width)).toBeCloseTo((1000 / 1500) * 100);
    expect(
      within(timeline.getByRole("group", { name: "Team animation" })).queryByTestId("span"),
    ).toBeNull();
  });

  it("clicking a row selects its layer and shows its tracks; All layers goes back, keeping it", () => {
    const { stores, timeline } = setup(overviewDoc(), []);
    fireEvent.click(timeline.getByRole("button", { name: "Ball" }), { detail: 1 });
    expect(stores.ui.getState().selection).toEqual(["x"]);
    expect(timeline.getByRole("group", { name: "Rotate track" })).toBeTruthy();

    fireEvent.click(timeline.getByRole("button", { name: "All layers" }), { detail: 1 });
    expect(stores.ui.getState().selection).toEqual(["x"]);
    expect(rowNames(timeline)).toContain("Ball animation");
    expect(timeline.getByRole("button", { name: "Ball" }).getAttribute("aria-current")).toBe(
      "true",
    );

    // Selecting another layer shows its tracks again.
    act(() => stores.ui.getState().select(["a"]));
    expect(timeline.getByRole("group", { name: "Rotate track" })).toBeTruthy();
    expect(timeline.getByText("Box")).toBeTruthy();
  });

  it("clicking a keyframe selects its layer and that keyframe", () => {
    const { stores, timeline } = setup(overviewDoc(), []);
    fireEvent.click(timeline.getByRole("button", { name: "Ball: Rotate keyframe at 1.50 s" }), {
      detail: 1,
    });
    expect(stores.ui.getState().selection).toEqual(["x"]);
    expect(stores.ui.getState().keyframe).toEqual({ nodeId: "x", prop: "rotate", id: "x1" });
    expect(timeline.getByRole("button", { name: "Rotate keyframe at 100%" })).toBeTruthy();
  });

  it("several layers selected: the overview, with their rows highlighted", () => {
    const { timeline } = setup(overviewDoc(), ["a", "x"]);
    const highlighted = timeline
      .getAllByRole("group")
      .filter((g) => g.hasAttribute("data-selected"))
      .map((g) => g.getAttribute("aria-label"));
    expect(highlighted).toEqual(["Box animation", "Ball animation"]);
  });

  it("collapsing a group sums it up in one row, and collapses it in the Layers panel too", () => {
    const { timeline } = setup(overviewDoc(), []);
    fireEvent.click(timeline.getByRole("button", { name: "Collapse Team" }), { detail: 1 });
    expect(rowNames(timeline)).toEqual(["Box animation", "Team animation"]);
    const team = within(timeline.getByRole("group", { name: "Team animation" }));
    expect(team.getByRole("button", { name: "Ball: Rotate keyframe at 0.50 s" })).toBeTruthy();
    const layers = within(screen.getByRole("tree"));
    expect(layers.queryByRole("treeitem", { name: "Ball" })).toBeNull();
    fireEvent.click(layers.getByRole("button", { name: "Expand Team" }), { detail: 1 });
    expect(rowNames(timeline)).toContain("Ball animation");
  });

  it("from the keyboard, focus follows to All layers and back to the row", () => {
    const { timeline } = setup(overviewDoc(), []);
    fireEvent.click(timeline.getByRole("button", { name: "Ball" }), { detail: 0 });
    expect(document.activeElement).toBe(timeline.getByRole("button", { name: "All layers" }));
    fireEvent.click(timeline.getByRole("button", { name: "All layers" }), { detail: 0 });
    expect(document.activeElement).toBe(timeline.getByRole("button", { name: "Ball" }));
  });

  it("from the keyboard, All layers focuses a collapsed group holding the layer, or the playhead", () => {
    const { stores, timeline } = setup(overviewDoc(), ["x"]);
    act(() => stores.ui.getState().setGroupCollapsed("g", true));
    fireEvent.click(timeline.getByRole("button", { name: "All layers" }), { detail: 0 });
    expect(document.activeElement).toBe(timeline.getByRole("button", { name: "Team" }));
    cleanup();
    // "still" has no keyframes, so no row.
    const still = setup(overviewDoc(), ["still"]);
    fireEvent.click(still.timeline.getByRole("button", { name: "All layers" }), { detail: 0 });
    expect(document.activeElement).toBe(still.timeline.getByRole("slider", { name: "Playhead" }));
  });

  it("has one playhead line for all its rows, plus the ruler's", () => {
    const { timeline } = setup(overviewDoc(), []);
    expect(timeline.getAllByTestId("playhead")).toHaveLength(2);
  });

  it("says so when nothing is animated", () => {
    const { timeline } = setup(withShape(emptyDoc(), "a"), []);
    expect(timeline.getByText("No layer is animated yet.")).toBeTruthy();
  });
});

describe("retiming in the overview", () => {
  // overviewDoc's timeline is 1.5 s over a 1000 px lane: 1 px is 1.5 ms.
  const timingOf = (stores: ReturnType<typeof setup>["stores"], id: string) =>
    stores.documents.getState().doc.nodes[id].animation.timing;
  const bar = (timeline: ReturnType<typeof setup>["timeline"], row: string) =>
    within(timeline.getByRole("group", { name: `${row} animation` })).getByTestId("span");
  const drag = (el: HTMLElement, from: number, to: number[]) => {
    fireEvent.pointerDown(el, { button: 0, clientX: from, pointerId: 1 });
    for (const x of to) fireEvent.pointerMove(el, { clientX: x, pointerId: 1 });
    fireEvent.pointerUp(el, { clientX: to.at(-1) ?? from, pointerId: 1 });
  };

  it("dragging a bar changes the layer's delay, as one undo step, without opening it", () => {
    const { stores, timeline, undoSteps } = setup(overviewDoc(), []);
    const before = undoSteps();
    drag(bar(timeline, "Ball"), 500, [550, 600, 700]);
    expect(timingOf(stores, "x").delay).toBe(800);
    expect(undoSteps()).toBe(before + 1);
    expect(stores.ui.getState().selection).toEqual([]);
    expect(timeline.queryByRole("group", { name: "Rotate track" })).toBeNull();
    act(() => stores.documents.getState().undo());
    expect(timingOf(stores, "x").delay).toBe(500);
  });

  it("dragging left stops at 0", () => {
    const { stores, timeline } = setup(overviewDoc(), []);
    drag(bar(timeline, "Ball"), 500, [0]);
    expect(timingOf(stores, "x").delay).toBe(0);
  });

  it("a press without moving still opens the layer's tracks", () => {
    const { stores, timeline, undoSteps } = setup(overviewDoc(), []);
    const before = undoSteps();
    drag(bar(timeline, "Ball"), 500, [501]);
    expect(undoSteps()).toBe(before);
    expect(stores.ui.getState().selection).toEqual(["x"]);
    expect(timeline.getByRole("group", { name: "Rotate track" })).toBeTruthy();
  });

  it("dragging the end changes the duration; keyframe offsets stay", () => {
    const { stores, timeline, undoSteps } = setup(overviewDoc(), []);
    const offsets = () =>
      stores.documents
        .getState()
        .doc.nodes.x.animation.tracks.flatMap((t) => t.keyframes.map((k) => k.offset));
    const before = undoSteps();
    const end = within(timeline.getByRole("group", { name: "Ball animation" })).getByTestId(
      "duration-handle",
    );
    drag(end, 1000, [900, 800]);
    expect(timingOf(stores, "x")).toMatchObject({ delay: 500, duration: 700 });
    expect(offsets()).toEqual([0, 1]);
    expect(undoSteps()).toBe(before + 1);
  });

  it("mid-drag, undo can't split the drag; Escape puts the bar back", () => {
    const { stores, timeline, undoSteps } = setup(overviewDoc(), []);
    const before = undoSteps();
    const ball = bar(timeline, "Ball");
    fireEvent.pointerDown(ball, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(ball, { clientX: 600, pointerId: 1 });
    fireEvent.keyDown(document.activeElement ?? ball, { key: "z", ctrlKey: true });
    fireEvent.pointerMove(ball, { clientX: 650, pointerId: 1 });
    fireEvent.pointerMove(ball, { clientX: 700, pointerId: 1 });
    fireEvent.pointerUp(ball, { clientX: 700, pointerId: 1 });
    expect(timingOf(stores, "x").delay).toBe(800);
    expect(undoSteps()).toBe(before + 1);

    fireEvent.pointerDown(ball, { button: 0, clientX: 700, pointerId: 1 });
    fireEvent.pointerMove(ball, { clientX: 900, pointerId: 1 });
    fireEvent.keyDown(document.activeElement ?? ball, { key: "Escape" });
    fireEvent.pointerUp(ball, { clientX: 900, pointerId: 1 });
    expect(timingOf(stores, "x").delay).toBe(800);
    expect(undoSteps()).toBe(before + 1);
    expect(stores.ui.getState().selection).toEqual([]);
  });

  it("the end handle sits under the ticks, so a keyframe at the end stays clickable", () => {
    const { timeline } = setup(overviewDoc(), []);
    const row = timeline.getByRole("group", { name: "Ball animation" });
    const handle = within(row).getByTestId("duration-handle");
    const lastTick = within(row).getByRole("button", { name: "Ball: Rotate keyframe at 1.50 s" });
    expect(handle.className).not.toMatch(/\bz-/);
    expect(lastTick.className).toMatch(/\bz-10\b/);
    expect(
      handle.compareDocumentPosition(lastTick) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("the arrow keys move a focused bar's delay, Alt+arrows its duration; one step each", () => {
    // Two layers selected (so the overview shows), which the arrows would otherwise nudge.
    const { stores, timeline, undoSteps } = setup(overviewDoc(), ["x", "a"]);
    const before = undoSteps();
    fireEvent.keyDown(bar(timeline, "Ball"), { key: "ArrowRight" });
    expect(timingOf(stores, "x").delay).toBe(550);
    fireEvent.keyDown(bar(timeline, "Ball"), { key: "ArrowLeft", shiftKey: true });
    expect(timingOf(stores, "x").delay).toBe(50);
    fireEvent.keyDown(bar(timeline, "Ball"), { key: "ArrowLeft", altKey: true });
    expect(timingOf(stores, "x")).toMatchObject({ delay: 50, duration: 950 });
    expect(undoSteps()).toBe(before + 3);
    // The arrows don't also nudge the selection on the canvas.
    for (const id of ["x", "a"]) {
      expect(stores.documents.getState().doc.nodes[id].transform).toEqual(
        overviewDoc().nodes[id].transform,
      );
    }
  });

  it("Enter on a bar opens the layer's tracks and focuses All layers", () => {
    const { stores, timeline } = setup(overviewDoc(), []);
    const ball = timeline.getByRole("button", { name: "Ball: starts at 0.50 s, lasts 1.00 s" });
    fireEvent.click(ball, { detail: 0 });
    expect(stores.ui.getState().selection).toEqual(["x"]);
    expect(document.activeElement).toBe(timeline.getByRole("button", { name: "All layers" }));
  });

  it("a collapsed group's summary bar can't be dragged", () => {
    const { stores, timeline } = setup(overviewDoc(), []);
    act(() => stores.ui.getState().setGroupCollapsed("g", true));
    const summary = bar(timeline, "Team");
    expect(summary.tagName).toBe("DIV");
    expect(
      within(timeline.getByRole("group", { name: "Team animation" })).queryByTestId(
        "duration-handle",
      ),
    ).toBeNull();
    drag(summary, 500, [800]);
    expect(timingOf(stores, "x").delay).toBe(500);
  });
});

describe("stagger", () => {
  /** overviewDoc plus two more 1 s layers, "c" and "d" (d on top), all four starting at 0 except Ball. */
  function fourDoc(): PrimoDocument {
    let d = overviewDoc();
    for (const id of ["c", "d"]) {
      d = addNode(d, { ...animatedDoc().nodes.a, id, name: id.toUpperCase() }, { parent: null });
    }
    return d;
  }
  const delays = (stores: ReturnType<typeof setup>["stores"], ids: string[]) =>
    ids.map((id) => stores.documents.getState().doc.nodes[id].animation.timing.delay);
  const openStagger = (timeline: ReturnType<typeof setup>["timeline"]) => {
    fireEvent.click(timeline.getByRole("button", { name: "Stagger…" }), { detail: 1 });
    return within(screen.getByRole("dialog", { name: "Stagger layers" }));
  };

  it("is disabled with fewer than two animated layers selected", () => {
    const button = (select: string[]) => {
      cleanup();
      const { timeline } = setup(overviewDoc(), select);
      return (timeline.getByRole("button", { name: "Stagger…" }) as HTMLButtonElement).disabled;
    };
    expect(button([])).toBe(true);
    expect(button(["x"])).toBe(true);
    // "still" and the group "g" aren't animated themselves.
    expect(button(["x", "still", "g"])).toBe(true);
    expect(button(["x", "a"])).toBe(false);
  });

  it("starts the layers 100 ms apart, top layer first, as one undo step", () => {
    const { stores, timeline, undoSteps } = setup(fourDoc(), ["a", "x", "c", "d"]);
    const before = undoSteps();
    const dialog = openStagger(timeline);
    fireEvent.click(dialog.getByRole("button", { name: "Stagger" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // Layer order, top first: D, C, Box, then Ball inside Team.
    expect(delays(stores, ["d", "c", "a", "x"])).toEqual([0, 100, 200, 300]);
    expect(undoSteps()).toBe(before + 1);
    expect(css(stores.documents.getState().doc)).toContain("animation-delay: 300ms");
  });

  it("can follow selection order, with another step", () => {
    const { stores, timeline } = setup(fourDoc(), ["x", "c", "a", "d"]);
    const dialog = openStagger(timeline);
    fireEvent.click(dialog.getByRole("radio", { name: "The order you selected them in" }));
    fireEvent.change(dialog.getByRole("spinbutton", { name: "Time between starts" }), {
      target: { value: "250" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Stagger" }));
    expect(delays(stores, ["x", "c", "a", "d"])).toEqual([0, 250, 500, 750]);
  });

  it("can start each when the one before ends", () => {
    const { stores, timeline } = setup(fourDoc(), ["x", "a", "c"]);
    const dialog = openStagger(timeline);
    fireEvent.click(
      dialog.getByRole("checkbox", { name: "Start each when the one before it ends" }),
    );
    expect(
      (dialog.getByRole("spinbutton", { name: "Time between starts" }) as HTMLInputElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(dialog.getByRole("button", { name: "Stagger" }));
    // Top first: C, Box, Ball; each lasts 1 s.
    expect(delays(stores, ["c", "a", "x"])).toEqual([0, 1000, 2000]);
  });

  it("won't stagger with an invalid step, and Cancel changes nothing", () => {
    const { stores, timeline, undoSteps } = setup(fourDoc(), ["x", "a"]);
    const before = undoSteps();
    const dialog = openStagger(timeline);
    fireEvent.change(dialog.getByRole("spinbutton", { name: "Time between starts" }), {
      target: { value: "-5" },
    });
    expect((dialog.getByRole("button", { name: "Stagger" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(undoSteps()).toBe(before);
    expect(delays(stores, ["x", "a"])).toEqual([500, 0]);
  });
});

describe("keyframes", () => {
  it("adds a keyframe at the playhead with the current value, and edits it in the Inspector", () => {
    const { stores, timeline, inspector, animation } = setup();
    act(() => stores.playback.getState().setTime(250));
    fireEvent.click(timeline.getByRole("button", { name: "Add Rotate keyframe at playhead" }));
    const keyframes = animation().tracks[0].keyframes;
    expect(keyframes.map((k) => [k.offset, k.value])).toEqual([
      [0, 0],
      [0.25, 22.5],
      [1, 90],
    ]);
    expect(
      timeline.getByRole("button", { name: "Rotate keyframe at 25%" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(stores.ui.getState().mode).toBe("preview");

    // The Inspector edits the selected keyframe.
    const section = within(
      inspector.getByRole("heading", { name: "Rotate keyframe" }).closest("section")!,
    );
    const value = section.getByLabelText("Rotate");
    fireEvent.focus(value);
    fireEvent.change(value, { target: { value: "45" } });
    fireEvent.blur(value);
    expect(animation().tracks[0].keyframes[1].value).toBe(45);
    fireEvent.change(section.getByLabelText("Easing"), { target: { value: "ease-out" } });
    expect(animation().tracks[0].keyframes[1].easing).toEqual(named("ease-out"));
    fireEvent.change(section.getByLabelText("Easing"), { target: { value: "inherit" } });
    expect(animation().tracks[0].keyframes[1]).not.toHaveProperty("easing");
    fireEvent.click(section.getByRole("button", { name: "Delete keyframe" }));
    expect(animation().tracks[0].keyframes).toHaveLength(2);
    expect(inspector.queryByRole("heading", { name: "Rotate keyframe" })).toBeNull();
  });

  it("edits scale as one value, or per axis once X and Y are unlinked", () => {
    const { stores, timeline, inspector, animation, doc } = setup();
    act(() => stores.playback.getState().setTime(500));
    fireEvent.click(timeline.getByRole("button", { name: "Add Scale keyframe at playhead" }));
    const scale = () => animation().tracks.find((t) => t.prop === "scale")!.keyframes[0].value;
    expect(scale()).toEqual({ x: 1, y: 1 });
    const section = within(
      inspector.getByRole("heading", { name: "Scale keyframe" }).closest("section")!,
    );
    const same = section.getByLabelText("Same X and Y") as HTMLInputElement;
    expect(same.checked).toBe(true);
    const set = (label: string, value: string) => {
      const field = section.getByLabelText(label);
      fireEvent.focus(field);
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
    };
    set("Scale", "2");
    expect(scale()).toEqual({ x: 2, y: 2 });

    fireEvent.click(same);
    expect(section.queryByLabelText("Scale")).toBeNull();
    set("Scale Y", "0.5");
    expect(scale()).toEqual({ x: 2, y: 0.5 });
    expect(css(doc())).toContain("scale: 2 0.5;");

    // Linking again makes Y match X.
    fireEvent.click(same);
    expect(scale()).toEqual({ x: 2, y: 2 });
  });

  it("dragging a keyframe moves it as one undo step", () => {
    const { marker, animation, undoSteps, stores } = setup();
    const k = marker("Rotate keyframe at 100%");
    fireEvent.pointerDown(k, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(k, { clientX: 800, pointerId: 1 });
    fireEvent.pointerMove(k, { clientX: 600, pointerId: 1 });
    fireEvent.pointerUp(k, { clientX: 600, pointerId: 1 });
    expect(animation().tracks[0].keyframes.map((x) => x.offset)).toEqual([0, 0.6]);
    expect(undoSteps()).toBe(1);
    expect(stores.ui.getState().keyframe?.id).toBe("r1");
    act(() => stores.documents.getState().undo());
    expect(animation().tracks[0].keyframes.map((x) => x.offset)).toEqual([0, 1]);
  });

  it("a focused keyframe moves with the arrow keys, is deleted with Delete, and lets Space play", () => {
    const { marker, animation, stores } = setup();
    fireEvent.keyDown(marker("Rotate keyframe at 0%"), { key: "ArrowRight", shiftKey: true });
    expect(animation().tracks[0].keyframes[0].offset).toBe(0.1);
    fireEvent.keyDown(marker("Rotate keyframe at 10%"), { key: "ArrowLeft" });
    expect(animation().tracks[0].keyframes[0].offset).toBe(0.09);
    // Once, when Space comes up: holding it (auto-repeat) doesn't flicker.
    fireEvent.keyDown(marker("Rotate keyframe at 9%"), { key: " " });
    fireEvent.keyDown(marker("Rotate keyframe at 9%"), { key: " ", repeat: true });
    fireEvent.keyDown(marker("Rotate keyframe at 9%"), { key: " ", repeat: true });
    expect(stores.playback.getState().playing).toBe(false);
    fireEvent.keyUp(marker("Rotate keyframe at 9%"), { key: " " });
    expect(stores.playback.getState().playing).toBe(true);
    fireEvent.keyDown(marker("Rotate keyframe at 9%"), { key: "Delete" });
    expect(animation().tracks[0].keyframes.map((k) => k.id)).toEqual(["r1"]);
    // The layer itself wasn't deleted.
    expect(stores.documents.getState().doc.nodes.a).toBeDefined();
  });

  it("clicking a timeline button doesn't take focus, so Space still plays", () => {
    const { timeline, stores } = setup();
    const buttons = [
      timeline.getByRole("button", { name: "Go to start (0 s)" }),
      timeline.getByRole("button", { name: "Play" }),
      timeline.getByRole("button", { name: "Loop" }),
      timeline.getByRole("button", { name: "Add Rotate keyframe at playhead" }),
      timeline.getByRole("button", { name: "Presets ▾" }),
    ];
    for (const button of buttons) {
      // fireEvent returns false when the default (focusing the button) was prevented.
      expect(fireEvent.mouseDown(button), button.getAttribute("aria-label") ?? "").toBe(false);
    }
    fireEvent.click(timeline.getByRole("button", { name: "Presets ▾" }));
    expect(fireEvent.mouseDown(screen.getByRole("menuitem", { name: "Spin" }))).toBe(false);

    // Play toggles when Space comes back up (held, it pans the canvas).
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyUp(window, { key: " " });
    expect(stores.playback.getState().playing).toBe(true);
  });

  it("clicking a timeline button still commits a field being edited", () => {
    const { timeline, stores } = setup();
    const length = timeline.getByRole("textbox", { name: "Timeline length in seconds" });
    act(() => length.focus());
    fireEvent.change(length, { target: { value: "5" } });
    fireEvent.mouseDown(timeline.getByRole("button", { name: "Play" }));
    expect(document.activeElement).not.toBe(length);
    expect(stores.playback.getState().lengthOverride).toBe(5000);
  });
});

describe("presets", () => {
  it("offers only the presets a layer can use and applies one as one undo step", () => {
    const { timeline, animation, undoSteps } = setup();
    fireEvent.click(timeline.getByRole("button", { name: "Presets ▾" }));
    const menu = within(timeline.getByRole("menu", { name: "Presets" }));
    expect(menu.getAllByRole("menuitem").map((m) => m.textContent)).toContain("Draw on");
    fireEvent.click(menu.getByRole("menuitem", { name: "Pulse" }));
    expect(animation().tracks.map((t) => t.prop)).toEqual(["rotate", "scale"]);
    expect(timeline.queryByRole("menu")).toBeNull();
    expect(undoSteps()).toBe(1);
  });

  it("groups aren't offered paint presets", () => {
    const { timeline } = setup(withGroup(withShape(emptyDoc(), "a"), "g"), ["g"]);
    fireEvent.click(timeline.getByRole("button", { name: "Presets ▾" }));
    const items = within(timeline.getByRole("menu"))
      .getAllByRole("menuitem")
      .map((m) => m.textContent);
    expect(items).toContain("Spin");
    expect(items).not.toContain("Draw on");
  });

  it("is disabled with no single layer selected", () => {
    const { timeline } = setup(animatedDoc(), []);
    expect(
      (timeline.getByRole("button", { name: "Presets ▾" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe("playhead and modes", () => {
  it("time is amber and selection is blue: playhead, keyframes and spans use the time colour", () => {
    const { timeline } = setup();
    const playheads = timeline.getAllByTestId("playhead");
    expect(playheads.length).toBeGreaterThan(1);
    for (const p of playheads) expect(p.className).toContain("bg-time");
    // Only the ruler's copy has a head.
    expect(playheads.filter((p) => p.firstElementChild).length).toBe(1);

    const key = timeline.getByRole("button", { name: "Rotate keyframe at 0%" });
    expect(key.className).toContain("bg-time");
    fireEvent.pointerDown(key, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerUp(key, { clientX: 0, pointerId: 1 });
    const selected = timeline.getByRole("button", { name: "Rotate keyframe at 0%" });
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    expect(selected.className).toContain("bg-accent");
    expect(selected.className).not.toContain("bg-time");
  });

  it("the ruler scrubs (entering preview mode); a pointer down on the canvas returns to edit mode", () => {
    const { timeline, stores } = setup();
    const ruler = timeline.getByRole("slider", { name: "Playhead" });
    fireEvent.pointerDown(ruler, { button: 0, clientX: 250, pointerId: 1 });
    expect(stores.playback.getState().time).toBe(250);
    expect(stores.ui.getState().mode).toBe("preview");
    fireEvent.pointerMove(ruler, { clientX: 400, pointerId: 1 });
    expect(stores.playback.getState().time).toBe(400);
    fireEvent.keyDown(ruler, { key: "End" });
    expect(stores.playback.getState().time).toBe(1000);
    fireEvent.keyDown(ruler, { key: "ArrowLeft", shiftKey: true });
    expect(stores.playback.getState().time).toBe(900);
    // The arrow didn't also nudge the layer.
    expect(stores.documents.getState().doc.nodes.a.transform.x).toBe(
      animatedDoc().nodes.a.transform.x,
    );

    fireEvent.pointerDown(screen.getByRole("application", { name: "Artboard" }), {
      button: 0,
      clientX: 5,
      clientY: 5,
      pointerId: 2,
    });
    expect(stores.ui.getState().mode).toBe("edit");
  });

  it("preview mode hides the handles and selection outline", () => {
    const { stores } = setup();
    const artboard = screen.getByRole("application", { name: "Artboard" });
    expect(artboard.querySelector("[data-overlay=selection] polygon")).not.toBeNull();
    act(() => stores.ui.getState().setMode("preview"));
    expect(artboard.getAttribute("data-mode")).toBe("preview");
    expect(artboard.querySelector("[data-overlay=selection] polygon")).toBeNull();
    expect(artboard.querySelector("[data-handle]")).toBeNull();
  });

  it("auto-key: the toggle fills in the time colour and shows the frame; colour and opacity edits key it", () => {
    const { timeline, inspector, stores, animation, undoSteps } = setup();
    const toggle = timeline.getByRole("button", { name: /Auto-key/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.className).toContain("aria-pressed:bg-time");
    expect(toggle.className).not.toContain("aria-pressed:bg-accent");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(stores.ui.getState()).toMatchObject({ autoKey: true, mode: "preview" });
    act(() => stores.playback.getState().setTime(500));

    const swatch = inspector.getByLabelText("Fill swatch");
    fireEvent.focus(swatch);
    fireEvent.change(swatch, { target: { value: "#00ff00" } });
    fireEvent.change(swatch, { target: { value: "#0000ff" } });
    fireEvent.blur(swatch);
    const node = stores.documents.getState().doc.nodes.a;
    const fill = animation().tracks.find((t) => t.prop === "fill")!;
    expect(fill.keyframes.map((k) => [k.offset, k.value])).toEqual([
      [0, node.kind === "shape" && node.style.fill],
      [0.5, "#0000ff"],
    ]);
    // The field shows the frame at the playhead; one undo step covers the key and its new track.
    expect((inspector.getByLabelText("Fill") as HTMLInputElement).value).toBe("#0000ff");
    expect(undoSteps()).toBe(1);

    fireEvent.change(inspector.getByLabelText("Opacity"), { target: { value: "0.25" } });
    const opacity = animation().tracks.find((t) => t.prop === "opacity")!;
    expect(opacity.keyframes.at(-1)).toMatchObject({ offset: 0.5, value: 0.25 });

    // When the canvas shows the resting pose, so do the fields.
    act(() => stores.ui.getState().setMode("edit"));
    expect((inspector.getByLabelText("Fill") as HTMLInputElement).value).toBe(
      node.kind === "shape" ? node.style.fill : "",
    );
    act(() => stores.ui.getState().setMode("preview"));

    act(() => stores.documents.getState().undo());
    act(() => stores.documents.getState().undo());
    expect(animation().tracks.map((t) => t.prop)).toEqual(["rotate"]);

    fireEvent.click(toggle);
    expect(stores.ui.getState().autoKey).toBe(false);
  });

  it("transport: play and pause, loop, and a length override", () => {
    const { timeline, stores } = setup();
    fireEvent.click(timeline.getByRole("button", { name: "Play" }));
    expect(stores.playback.getState().playing).toBe(true);
    fireEvent.click(timeline.getByRole("button", { name: "Pause" }));
    expect(stores.playback.getState().playing).toBe(false);
    const loop = timeline.getByRole("button", { name: "Loop" });
    expect(loop.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(loop);
    expect(stores.playback.getState().loop).toBe(false);
    expect(loop.getAttribute("aria-pressed")).toBe("false");

    const length = timeline.getByLabelText("Timeline length in seconds");
    expect(length.getAttribute("placeholder")).toBe("Auto · 1");
    expect(length.getAttribute("title")).toBe(
      "Fits the longest animation. Type a length to override.",
    );
    for (const bad of ["abc", "0", "9999"]) {
      fireEvent.change(length, { target: { value: bad } });
      fireEvent.blur(length);
      expect(stores.playback.getState().lengthOverride).toBeNull();
    }
    fireEvent.change(length, { target: { value: "2.5" } });
    fireEvent.blur(length);
    expect(stores.playback.getState().lengthOverride).toBe(2500);
    expect(timeline.getByLabelText("Playhead time").textContent).toBe("0.00 s / 2.50 s");
    fireEvent.change(length, { target: { value: "" } });
    fireEvent.blur(length);
    expect(stores.playback.getState().lengthOverride).toBeNull();
  });

  it("go to start: paused it stays paused, playing it keeps playing, the document never changes", () => {
    const { timeline, stores, doc } = setup();
    const before = doc();
    const pastStates = () => stores.documents.temporal.getState().pastStates.length;
    const steps = pastStates();
    const start = timeline.getByRole("button", { name: "Go to start (0 s)" });
    expect(start.getAttribute("aria-keyshortcuts")).toBe("Home");
    // Already at 0 and paused: nothing to do.
    expect(start.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(start);
    expect(stores.ui.getState().mode).toBe("edit");

    act(() => stores.playback.getState().setTime(600));
    expect(start.getAttribute("aria-disabled")).toBe("false");
    // Before Play in the header.
    const buttons = timeline.getAllByRole("button");
    expect(buttons.indexOf(start)).toBe(
      buttons.indexOf(timeline.getByRole("button", { name: "Play" })) - 1,
    );
    fireEvent.click(start);
    expect(stores.playback.getState()).toMatchObject({ time: 0, playing: false });
    expect(stores.ui.getState().mode).toBe("preview");
    expect(timeline.getByLabelText("Playhead time").textContent).toBe("0.00 s / 1.00 s");

    fireEvent.click(timeline.getByRole("button", { name: "Play" }));
    act(() => stores.playback.getState().setTime(700));
    expect(start.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(start);
    expect(stores.playback.getState()).toMatchObject({ time: 0, playing: true });

    // Home on the page does the same; the ruler keeps its own Home.
    act(() => stores.playback.getState().setTime(400));
    fireEvent.keyDown(document.body, { key: "Home" });
    expect(stores.playback.getState()).toMatchObject({ time: 0, playing: true });

    expect(doc()).toBe(before);
    expect(pastStates()).toBe(steps);
  });

  it("a new project starts with the playhead at 0, automatic length and nothing playing", async () => {
    const { stores } = setup();
    act(() => {
      stores.playback.getState().setLengthOverride(500);
      stores.playback.getState().setTime(300);
      stores.playback.getState().setPlaying(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Project ▾" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "New project" }));
    // Switching waits for the open project to be saved.
    await act(async () => {});
    expect(stores.playback.getState()).toMatchObject({
      time: 0,
      playing: false,
      lengthOverride: null,
    });
    expect(stores.ui.getState().mode).toBe("edit");
  });

  it("the playhead comes back inside when the timeline gets shorter", () => {
    const { stores } = setup();
    act(() => stores.playback.getState().setTime(900));
    act(() =>
      stores.documents.getState().apply((d) =>
        updateNode(d, "a", {
          animation: {
            ...d.nodes.a.animation,
            timing: { ...d.nodes.a.animation.timing, duration: 500 },
          },
        }),
      ),
    );
    expect(stores.playback.getState().time).toBe(500);
  });
});

describe("TimingForm", () => {
  const field = (inspector: ReturnType<typeof setup>["inspector"], label: string) =>
    inspector.getByLabelText(label) as HTMLInputElement;
  const type = (input: HTMLElement, value: string) => {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };

  it("stores valid values only, and every field reaches the export", () => {
    const { inspector, animation, doc } = setup();
    type(field(inspector, "Duration"), "-5");
    type(field(inspector, "Duration"), "0");
    expect(animation().timing.duration).toBe(1000);
    type(field(inspector, "Duration"), "2500");
    type(field(inspector, "Delay"), "-200");
    expect(animation().timing.delay).toBe(0);
    type(field(inspector, "Delay"), "200");
    type(field(inspector, "Iterations"), "0");
    expect(animation().timing.iterations).toBe(1);
    type(field(inspector, "Iterations"), "2.5");
    fireEvent.change(field(inspector, "Direction"), { target: { value: "alternate" } });
    fireEvent.change(field(inspector, "Fill mode"), { target: { value: "forwards" } });
    expect(animation().timing).toMatchObject({
      duration: 2500,
      delay: 200,
      iterations: 2.5,
      direction: "alternate",
      fillMode: "forwards",
    });
    const exported = css(doc());
    for (const declaration of [
      "animation-duration: 2500ms",
      "animation-delay: 200ms",
      "animation-iteration-count: 2.5",
      "animation-direction: alternate",
      "animation-fill-mode: forwards",
    ]) {
      expect(exported).toContain(declaration);
    }

    fireEvent.click(field(inspector, "Infinite"));
    expect(animation().timing.iterations).toBe("infinite");
    expect(inspector.queryByLabelText("Iterations")).toBeNull();
    fireEvent.click(field(inspector, "Infinite"));
    expect(animation().timing.iterations).toBe(1);
  });
});

describe("EasingEditor", () => {
  it("a keyframe's custom curve starts from the animation's easing it was using", () => {
    const { stores, inspector, animation } = setup();
    act(() => stores.ui.getState().selectKeyframe({ nodeId: "a", prop: "rotate", id: "r0" }));
    const section = within(
      inspector.getByRole("heading", { name: "Rotate keyframe" }).closest("section")!,
    );
    fireEvent.change(section.getByLabelText("Easing"), { target: { value: "cubic-bezier" } });
    // The animation is linear, so the curve starts straight and nothing moves differently.
    expect(animation().tracks[0].keyframes[0].easing).toEqual({ kind: "bezier", p: [0, 0, 1, 1] });
  });

  it("losing pointer capture ends a handle drag's undo step", () => {
    const { inspector, undoSteps, stores } = setup();
    const timing = within(
      inspector.getByRole("heading", { name: "Animation timing" }).closest("section")!,
    );
    fireEvent.change(timing.getByLabelText("Easing"), { target: { value: "cubic-bezier" } });
    const before = undoSteps();
    const handle = timing.getByTestId("bezier-handle-1");
    fireEvent.pointerDown(handle, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 300, clientY: 10 });
    fireEvent(handle, new Event("lostpointercapture"));
    expect(stores.documents.getState().inGesture()).toBe(false);
    expect(undoSteps()).toBe(before + 1);
  });

  it("unmounting mid-drag ends the undo step", () => {
    const { inspector, stores } = setup();
    const timing = within(
      inspector.getByRole("heading", { name: "Animation timing" }).closest("section")!,
    );
    fireEvent.change(timing.getByLabelText("Easing"), { target: { value: "cubic-bezier" } });
    fireEvent.pointerDown(timing.getByTestId("bezier-handle-1"), { button: 0, pointerId: 1 });
    expect(stores.documents.getState().inGesture()).toBe(true);
    act(() => stores.ui.getState().select([]));
    expect(stores.documents.getState().inGesture()).toBe(false);
  });

  it("a custom curve starts from the current easing; dragging a handle clamps x to [0, 1] in one undo step", () => {
    const { inspector, animation, undoSteps, doc } = setup();
    const timing = within(
      inspector.getByRole("heading", { name: "Animation timing" }).closest("section")!,
    );
    fireEvent.change(timing.getByLabelText("Easing"), { target: { value: "cubic-bezier" } });
    expect(animation().timing.easing).toEqual({ kind: "bezier", p: [0, 0, 1, 1] });
    const before = undoSteps();

    // The graph is stubbed to 1000 × 20 px; far outside it in any direction clamps.
    const handle = timing.getByTestId("bezier-handle-2");
    fireEvent.pointerDown(handle, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 5000, clientY: 10 });
    fireEvent.pointerMove(handle, { clientX: 1200, clientY: -50 });
    fireEvent.pointerUp(handle, {});
    const [x1, , x2, y2] = (animation().timing.easing as { p: number[] }).p;
    expect(x1).toBe(0);
    expect(x2).toBe(1);
    expect(y2).toBe(1.5); // y is clamped to its own range, not 0–1
    expect(undoSteps()).toBe(before + 1);
    expect(css(doc())).toContain("cubic-bezier(0, 0, 1, 1.5)");

    // Number fields refuse x outside 0–1.
    const x1Field = timing.getByLabelText("x1");
    fireEvent.focus(x1Field);
    fireEvent.change(x1Field, { target: { value: "1.5" } });
    fireEvent.blur(x1Field);
    expect((animation().timing.easing as { p: number[] }).p[0]).toBe(0);
    fireEvent.focus(x1Field);
    fireEvent.change(x1Field, { target: { value: "0.3" } });
    fireEvent.blur(x1Field);
    expect((animation().timing.easing as { p: number[] }).p[0]).toBe(0.3);
  });
});

describe("timeline panel size", () => {
  const panel = () => screen.getByRole("region", { name: "Timeline" });
  const handle = () => screen.getByRole("separator", { name: "Resize timeline" });

  it("dragging the top edge resizes it, within limits", () => {
    const { stores } = setup();
    expect(panel().style.height).toBe(`${TIMELINE_HEIGHT}px`);
    fireEvent.pointerDown(handle(), { button: 0, clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientY: 400, pointerId: 1 });
    expect(stores.ui.getState().panels.timeline.size).toBe(TIMELINE_HEIGHT + 100);
    expect(panel().style.height).toBe(`${TIMELINE_HEIGHT + 100}px`);
    // Up past the window's limit (jsdom's window is 768 px tall).
    fireEvent.pointerMove(handle(), { clientY: -2000, pointerId: 1 });
    expect(stores.ui.getState().panels.timeline.size).toBe(maxTimelineHeight(window.innerHeight));
    fireEvent.pointerMove(handle(), { clientY: 3000, pointerId: 1 });
    expect(stores.ui.getState().panels.timeline.size).toBe(TIMELINE_MIN_HEIGHT);
    fireEvent.pointerUp(handle(), { pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientY: 0, pointerId: 1 });
    expect(stores.ui.getState().panels.timeline.size).toBe(TIMELINE_MIN_HEIGHT);
  });

  it("resizes from the keyboard without nudging the selection", () => {
    const { stores } = setup();
    fireEvent.keyDown(handle(), { key: "ArrowUp" });
    expect(stores.ui.getState().panels.timeline.size).toBe(TIMELINE_HEIGHT + 16);
    fireEvent.keyDown(handle(), { key: "ArrowDown", shiftKey: true });
    expect(stores.ui.getState().panels.timeline.size).toBe(TIMELINE_HEIGHT + 16 - 64);
    fireEvent.keyDown(handle(), { key: "Home" });
    expect(stores.ui.getState().panels.timeline.size).toBe(TIMELINE_MIN_HEIGHT);
    expect(stores.documents.getState().doc.nodes.a.transform).toEqual(
      animatedDoc().nodes.a.transform,
    );
  });

  it("collapses to its header and expands again, keeping its height", () => {
    const { stores, timeline } = setup();
    act(() => stores.ui.getState().setPanelSize("timeline", 300));
    fireEvent.click(timeline.getByRole("button", { name: "Collapse timeline" }));
    expect(timeline.queryByRole("slider", { name: "Playhead" })).toBeNull();
    expect(timeline.queryAllByRole("group")).toHaveLength(0);
    expect(panel().style.height).toBe("");
    // The transport still works while collapsed.
    fireEvent.click(timeline.getByRole("button", { name: "Play" }));
    expect(stores.playback.getState().playing).toBe(true);
    act(() => stores.playback.getState().setTime(500));
    fireEvent.click(timeline.getByRole("button", { name: "Go to start (0 s)" }));
    expect(stores.playback.getState()).toMatchObject({ time: 0, playing: true });

    const expand = timeline.getByRole("button", { name: "Expand timeline" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    expect(panel().style.height).toBe("300px");

    fireEvent.doubleClick(handle());
    expect(stores.ui.getState().panels.timeline.collapsed).toBe(true);
    fireEvent.keyDown(handle(), { key: "Enter" });
    expect(stores.ui.getState().panels.timeline.collapsed).toBe(false);
  });

  it("dragging a collapsed timeline's edge opens it", () => {
    const { stores } = setup();
    act(() => stores.ui.getState().setPanelCollapsed("timeline", true));
    fireEvent.pointerDown(handle(), { button: 0, clientY: 600, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientY: 598, pointerId: 1 });
    expect(stores.ui.getState().panels.timeline.collapsed).toBe(true); // a 2 px wobble isn't a drag
    fireEvent.pointerMove(handle(), { clientY: 500, pointerId: 1 });
    expect(stores.ui.getState().panels.timeline).toEqual({
      collapsed: false,
      size: TIMELINE_MIN_HEIGHT + 100,
    });
  });
});
