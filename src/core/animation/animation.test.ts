import { describe, expect, it } from "vitest";
import { emptyAnimation } from "../model/defaults";
import { sequentialIds } from "../model/ids";
import { bezier, easingToCss, named, NAMED_EASINGS, parseEasing } from "./easing";
import { applyPreset, getPreset, PRESETS, presetsFor, presetTracks } from "./presets";
import {
  getTrack,
  moveKeyframe,
  removeKeyframe,
  removeTrack,
  setTrack,
  sortKeyframes,
  upsertKeyframe,
} from "./tracks";
import { timingProblems } from "./timing";
import { ANIM_PROPS, GROUP_ANIM_PROPS, type Animation } from "./types";
import { updateNode } from "../model/tree";
import { validateDocument } from "../model/validate";
import { emptyDoc, withShape } from "../testing";

describe("easing", () => {
  it("named easings round-trip", () => {
    for (const name of NAMED_EASINGS)
      expect(parseEasing(easingToCss(named(name)))).toEqual(named(name));
  });

  it("bezier easings round-trip", () => {
    const e = bezier(0.34, 1.56, 0.64, 1);
    expect(easingToCss(e)).toBe("cubic-bezier(0.34, 1.56, 0.64, 1)");
    expect(parseEasing(easingToCss(e))).toEqual(e);
  });

  it("clamps bezier x values to [0, 1] (y may overshoot)", () => {
    expect(bezier(-1, -2, 3, 4)).toEqual({ kind: "bezier", p: [0, -2, 1, 4] });
    expect(easingToCss({ kind: "bezier", p: [1.5, 0, -0.2, 1] })).toBe("cubic-bezier(1, 0, 0, 1)");
  });

  it("rejects anything it didn't produce", () => {
    for (const bad of [
      "steps(4)",
      "cubic-bezier(2, 0, 0, 1)",
      "cubic-bezier(a, b, c, d)",
      "cubic-bezier( , 0, 1, 1)",
      "cubic-bezier(0x1, 0, 1, 1)",
      "bouncy",
      "",
    ]) {
      expect(parseEasing(bad), bad).toBeNull();
    }
  });
});

describe("timing", () => {
  const ok = emptyAnimation().timing;

  it("accepts the defaults, zero duration, negative delay and infinite iterations", () => {
    expect(timingProblems(ok)).toEqual([]);
    expect(timingProblems({ ...ok, duration: 0, delay: -100, iterations: "infinite" })).toEqual([]);
  });

  it("flags values CSS would drop", () => {
    expect(timingProblems({ ...ok, duration: -1 })).toHaveLength(1);
    expect(timingProblems({ ...ok, delay: NaN })).toHaveLength(1);
    expect(timingProblems({ ...ok, iterations: -2 })).toHaveLength(1);
    expect(timingProblems({ ...ok, iterations: Infinity })).toHaveLength(1);
  });

  it("validateDocument reports bad timing", () => {
    const doc = updateNode(withShape(emptyDoc(), "a"), "a", {
      animation: { ...emptyAnimation(), timing: { ...ok, duration: -5 } },
    });
    expect(validateDocument(doc).join("\n")).toMatch(/Node "a": timing: duration -5/);
  });
});

describe("tracks", () => {
  const base: Animation = emptyAnimation();
  const kf = (id: string, offset: number, value = 0) => ({ id, offset, value });

  it("setTrack sorts, clamps and replaces by property", () => {
    let a = setTrack(base, { prop: "rotate", keyframes: [kf("b", 1.5), kf("a", -1)] });
    expect(getTrack(a, "rotate")!.keyframes.map((k) => [k.id, k.offset])).toEqual([
      ["a", 0],
      ["b", 1],
    ]);
    a = setTrack(a, { prop: "rotate", keyframes: [kf("c", 0.5)] });
    expect(a.tracks).toHaveLength(1);
    expect(base.tracks).toHaveLength(0); // input untouched
  });

  it("upsert, move and remove keyframes", () => {
    let a = upsertKeyframe(base, "scale", kf("a", 0.5, 1));
    a = upsertKeyframe(a, "scale", kf("b", 0.2, 2));
    a = upsertKeyframe(a, "scale", kf("a", 0.9, 3)); // replaces "a"
    expect(getTrack(a, "scale")!.keyframes.map((k) => k.id)).toEqual(["b", "a"]);
    a = moveKeyframe(a, "scale", "b", 2);
    expect(getTrack(a, "scale")!.keyframes.map((k) => [k.id, k.offset])).toEqual([
      ["a", 0.9],
      ["b", 1],
    ]);
    expect(moveKeyframe(a, "rotate", "b", 0)).toBe(a);
    a = removeKeyframe(a, "scale", "a");
    expect(getTrack(a, "scale")!.keyframes).toHaveLength(1);
    a = removeKeyframe(a, "scale", "b");
    expect(getTrack(a, "scale")).toBeUndefined(); // last keyframe removes the track
    expect(removeKeyframe(a, "rotate", "x")).toBe(a);
    expect(removeTrack(setTrack(base, { prop: "fill", keyframes: [] }), "fill").tracks).toEqual([]);
  });

  it("sortKeyframes is stable", () => {
    expect(sortKeyframes([kf("a", 0.5), kf("b", 0.5), kf("c", 0)]).map((k) => k.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});

describe("presets", () => {
  const shape = { kind: "shape" as const, supportsDraw: true };
  const group = { kind: "group" as const, supportsDraw: false };

  it.each(PRESETS.map((p) => [p.id, p] as const))(
    "%s produces valid, sorted tracks",
    (_id, preset) => {
      const tracks = presetTracks(preset, sequentialIds("k"));
      expect(tracks.length).toBeGreaterThan(0);
      for (const t of tracks) {
        expect(ANIM_PROPS).toContain(t.prop);
        const offsets = t.keyframes.map((k) => k.offset);
        expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
        expect(offsets[0]).toBe(0);
        expect(offsets.at(-1)).toBe(1);
      }
      expect(preset.timing.duration).toBeGreaterThan(0);
    },
  );

  it("gives every keyframe a fresh id each time", () => {
    const ids = sequentialIds("k");
    const a = presetTracks(getPreset("shake"), ids).flatMap((t) => t.keyframes.map((k) => k.id));
    const b = presetTracks(getPreset("shake"), ids).flatMap((t) => t.keyframes.map((k) => k.id));
    expect(new Set([...a, ...b]).size).toBe(a.length + b.length);
  });

  it("only offers presets a node can use", () => {
    expect(presetsFor(shape).map((p) => p.id)).toContain("draw-on");
    expect(presetsFor({ kind: "shape", supportsDraw: false }).map((p) => p.id)).not.toContain(
      "draw-on",
    );
    for (const p of presetsFor(group)) {
      for (const t of presetTracks(p)) expect(GROUP_ANIM_PROPS).toContain(t.prop);
    }
  });

  it("applyPreset replaces same-property tracks, keeps others, and patches timing", () => {
    let a = setTrack(emptyAnimation(), {
      prop: "fill",
      keyframes: [{ id: "f", offset: 0, value: "red" }],
    });
    a = setTrack(a, { prop: "rotate", keyframes: [{ id: "r", offset: 0, value: 45 }] });
    const spun = applyPreset(a, getPreset("spin"), shape, sequentialIds("k"));
    expect(spun.tracks.map((t) => t.prop)).toEqual(["fill", "rotate"]);
    expect(getTrack(spun, "rotate")!.keyframes.map((k) => k.value)).toEqual([0, 360]);
    expect(spun.timing.duration).toBe(2000);
    expect(spun.timing.iterations).toBe("infinite");
  });

  it("refuses presets that don't apply", () => {
    expect(() => applyPreset(emptyAnimation(), getPreset("draw-on"), group)).toThrow(
      /can't be applied/,
    );
    expect(() => getPreset("wobble")).toThrow(/Unknown preset/);
  });

  it("refuses a preset with paint tracks on a group even if it claims to apply", () => {
    const sneaky = { ...getPreset("draw-on"), appliesTo: () => true };
    expect(() => applyPreset(emptyAnimation(), sneaky, group)).toThrow(/groups don't have/);
  });
});
