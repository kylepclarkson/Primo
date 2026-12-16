import { describe, expect, it } from "vitest";
import { createGroupNode, emptyAnimation } from "../model/defaults";
import { updateNode } from "../model/tree";
import { shapes } from "../shapes";
import { emptyDoc, withShape } from "../testing";
import { bezier, named, NAMED_EASINGS } from "./easing";
import {
  activeEnd,
  animatableProps,
  authoringOffsetAtTime,
  bezierPoints,
  DEFAULT_TIMELINE_LENGTH,
  easingFunction,
  effectiveLength,
  MAX_TIMELINE_LENGTH,
  MIN_TIMELINE_LENGTH,
  nodeValueAt,
  offsetAtTime,
  restValue,
  timelineLength,
  valueAt,
} from "./sample";
import { keyframeAt, patchKeyframe, setValueAt, upsertKeyframe } from "./tracks";
import { ANIM_PROPS, GROUP_ANIM_PROPS, type AnimationTiming, type Track } from "./types";

const timing = (patch: Partial<AnimationTiming> = {}): AnimationTiming => ({
  ...emptyAnimation().timing,
  duration: 1000,
  delay: 0,
  iterations: 1,
  direction: "normal",
  ...patch,
});

describe("easingFunction", () => {
  it("linear is the identity; every easing runs 0 → 1", () => {
    const linear = easingFunction(named("linear"));
    for (const p of [0, 0.1, 0.5, 0.93, 1]) expect(linear(p)).toBe(p);
    expect(linear(-1)).toBe(0);
    for (const name of NAMED_EASINGS) {
      const f = easingFunction(named(name));
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      expect(f(-1)).toBe(0);
      expect(f(2)).toBe(1);
    }
  });

  it("matches the browser's named curves", () => {
    // Reference values from Chrome's getComputedTiming() for these easings.
    expect(easingFunction(named("ease"))(0.5)).toBeCloseTo(0.8024, 3);
    expect(easingFunction(named("ease-in"))(0.5)).toBeCloseTo(0.3153, 3);
    expect(easingFunction(named("ease-out"))(0.5)).toBeCloseTo(0.6847, 3);
    expect(easingFunction(named("ease-in-out"))(0.5)).toBeCloseTo(0.5, 5);
    expect(easingFunction(named("ease-in-out"))(0.25)).toBeCloseTo(0.1291, 3);
    // Headless Chromium, "Fade in" scrubbed to 200, 400 and 600 ms of 800 (ease-out).
    const easeOut = easingFunction(named("ease-out"));
    expect(easeOut(0.25)).toBeCloseTo(0.378138, 5);
    expect(easeOut(0.5)).toBeCloseTo(0.684643, 5);
    expect(easeOut(0.75)).toBeCloseTo(0.906535, 5);
  });

  it("handles overshooting and flat curves", () => {
    const back = easingFunction(bezier(0.34, 1.56, 0.64, 1));
    expect(Math.max(...[0.3, 0.5, 0.7].map(back))).toBeGreaterThan(1);
    const step = easingFunction({ kind: "bezier", p: [1, 0, 1, 0] });
    // x(t) = 1 − (1 − t)³ = 0.5 at t = 1 − 0.5^(1/3); y(t) = t³.
    expect(step(0.5)).toBeCloseTo((1 - 0.5 ** (1 / 3)) ** 3, 6);
    expect(easingFunction({ kind: "bezier", p: [0, 1, 0, 1] })(0.5)).toBeCloseTo(1 - step(0.5), 6);
  });

  it("bezierPoints converts named easings", () => {
    expect(bezierPoints(named("linear"))).toEqual([0, 0, 1, 1]);
    expect(bezierPoints(bezier(0.1, 0.2, 0.3, 0.4))).toEqual([0.1, 0.2, 0.3, 0.4]);
  });
});

describe("authoringOffsetAtTime", () => {
  it("puts the end of a loop at 100%, not at the start of the next cycle", () => {
    const loop = timing({ iterations: "infinite" });
    expect(offsetAtTime(loop, 1000)).toBe(0);
    expect(authoringOffsetAtTime(loop, 1000)).toBe(1);
    expect(authoringOffsetAtTime(loop, 1003)).toBe(1);
    expect(authoringOffsetAtTime(loop, 997)).toBe(1);
    expect(authoringOffsetAtTime(loop, 3000)).toBe(1);
  });

  it("snaps to the start of the first cycle, after any delay", () => {
    const t = timing({ delay: 500, iterations: "infinite" });
    expect(authoringOffsetAtTime(t, 503)).toBe(0);
    expect(authoringOffsetAtTime(t, 0)).toBe(0);
  });

  it("follows the direction at the boundary", () => {
    const at = (direction: AnimationTiming["direction"]) =>
      authoringOffsetAtTime(timing({ iterations: "infinite", direction }), 1000);
    expect(at("normal")).toBe(1);
    expect(at("reverse")).toBe(0);
    expect(at("alternate")).toBe(1);
    expect(at("alternate-reverse")).toBe(0);
  });

  it("matches offsetAtTime away from boundaries and past the end", () => {
    const loop = timing({ iterations: "infinite" });
    expect(authoringOffsetAtTime(loop, 1250)).toBe(offsetAtTime(loop, 1250));
    expect(authoringOffsetAtTime(loop, 1010)).toBeCloseTo(0.01);
    const partial = timing({ iterations: 2.5 });
    expect(authoringOffsetAtTime(partial, 2000)).toBe(1);
    expect(authoringOffsetAtTime(partial, 3000)).toBe(offsetAtTime(partial, 3000));
    expect(authoringOffsetAtTime(timing({ duration: 0 }), 10)).toBe(
      offsetAtTime(timing({ duration: 0 }), 10),
    );
  });
});

describe("offsetAtTime", () => {
  it("follows delay and holds the first and last frame", () => {
    const t = timing({ delay: 500 });
    expect(offsetAtTime(t, 0)).toBe(0);
    expect(offsetAtTime(t, 750)).toBe(0.25);
    expect(offsetAtTime(t, 1500)).toBe(1);
    expect(offsetAtTime(t, 9000)).toBe(1);
  });

  it("repeats, and plays every direction", () => {
    expect(offsetAtTime(timing({ iterations: 3 }), 2250)).toBe(0.25);
    expect(offsetAtTime(timing({ iterations: "infinite" }), 10_400)).toBeCloseTo(0.4);
    expect(offsetAtTime(timing({ direction: "reverse" }), 250)).toBe(0.75);
    const alternate = timing({ direction: "alternate", iterations: 4 });
    expect(offsetAtTime(alternate, 250)).toBe(0.25);
    expect(offsetAtTime(alternate, 1250)).toBe(0.75);
    const altReverse = timing({ direction: "alternate-reverse", iterations: 4 });
    expect(offsetAtTime(altReverse, 250)).toBe(0.75);
    expect(offsetAtTime(altReverse, 1250)).toBe(0.25);
  });

  it("ends where the last iteration ends, including fractional counts", () => {
    expect(offsetAtTime(timing({ iterations: 2.5 }), 5000)).toBe(0.5);
    expect(offsetAtTime(timing({ iterations: 2, direction: "alternate" }), 5000)).toBe(0);
    expect(offsetAtTime(timing({ iterations: 3, direction: "alternate" }), 5000)).toBe(1);
  });

  it("copes with zero duration or iterations", () => {
    expect(offsetAtTime(timing({ duration: 0 }), 10)).toBe(1);
    expect(offsetAtTime(timing({ duration: 0, delay: 100 }), 10)).toBe(0);
    expect(offsetAtTime(timing({ iterations: 0 }), 10)).toBe(1);
  });
});

describe("valueAt", () => {
  const linear = named("linear");
  const track = (keyframes: [number, number][]): Track => ({
    prop: "rotate",
    keyframes: keyframes.map(([offset, value], i) => ({ id: `k${i}`, offset, value })),
  });

  it("interpolates between keyframes, with rest values for missing ends", () => {
    const t = track([[0.5, 100]]);
    expect(valueAt(t, 0, linear, 0)).toBe(0);
    expect(valueAt(t, 0.25, linear, 0)).toBe(50);
    expect(valueAt(t, 0.5, linear, 0)).toBe(100);
    expect(valueAt(t, 0.75, linear, 0)).toBe(50);
    expect(valueAt({ prop: "rotate", keyframes: [] }, 0.3, linear, 7)).toBe(7);
  });

  it("uses the starting keyframe's easing, or the default", () => {
    const t = track([
      [0, 0],
      [1, 100],
    ]);
    expect(valueAt(t, 0.5, named("ease"), 0)).toBeCloseTo(80.24, 1);
    t.keyframes[0].easing = linear;
    expect(valueAt(t, 0.5, named("ease"), 0)).toBe(50);
  });

  it("interpolates vectors, holds colors, and takes the later of two keyframes at one offset", () => {
    const move: Track = {
      prop: "translate",
      keyframes: [
        { id: "a", offset: 0, value: { x: 0, y: 0 } },
        { id: "b", offset: 1, value: { x: 10, y: -20 } },
      ],
    };
    expect(valueAt(move, 0.5, linear, { x: 0, y: 0 })).toEqual({ x: 5, y: -10 });
    const fill: Track = {
      prop: "fill",
      keyframes: [
        { id: "a", offset: 0, value: "red" },
        { id: "b", offset: 1, value: "blue" },
      ],
    };
    // Colors blend like the browser's (sRGB); the result is a color export accepts.
    expect(valueAt(fill, 0.5, linear, "black")).toBe("#800080");
    expect(valueAt(fill, 1, linear, "black")).toBe("blue");
    const paint: Track = {
      prop: "fill",
      keyframes: [
        { id: "a", offset: 0, value: "none" },
        { id: "b", offset: 1, value: "red" },
      ],
    };
    // `none` can't be blended: it switches half-way, as CSS does.
    expect(valueAt(paint, 0.49, linear, "black")).toBe("none");
    expect(valueAt(paint, 0.5, linear, "black")).toBe("red");
    const jump = track([
      [0, 0],
      [0.5, 10],
      [0.5, 90],
      [1, 100],
    ]);
    expect(valueAt(jump, 0.5, linear, 0)).toBe(90);
  });
});

describe("nodes", () => {
  const shapeDoc = withShape(emptyDoc(), "a");
  const node = shapeDoc.nodes.a;

  it("rest values are the static pose", () => {
    expect(restValue(node, "translate")).toEqual({ x: 0, y: 0 });
    expect(restValue(node, "scale")).toEqual({ x: 1, y: 1 });
    expect(restValue(node, "fill")).toBe(node.kind === "shape" && node.style.fill);
    expect(restValue(createGroupNode({ id: "g" }), "stroke")).toBe("none");
  });

  it("nodeValueAt reads the node's own timing", () => {
    const animation = upsertKeyframe(
      { ...emptyAnimation(), timing: timing({ delay: 1000, easing: named("linear") }) },
      "rotate",
      { id: "k", offset: 1, value: 90 },
    );
    const animated = updateNode(shapeDoc, "a", { animation }).nodes.a;
    expect(nodeValueAt(animated, "rotate", 1500)).toBe(45);
    expect(nodeValueAt(animated, "scale", 1500)).toEqual({ x: 1, y: 1 });
  });

  it("animatableProps leaves out paint for groups and draw-on where unsupported", () => {
    expect(animatableProps(createGroupNode({ id: "g" }), shapes)).toEqual(GROUP_ANIM_PROPS);
    expect(animatableProps(node, shapes)).toEqual(ANIM_PROPS);
    const circle = withShape(emptyDoc(), "c", { shape: "circle" }).nodes.c;
    const draws = shapes.get("circle").supportsDraw;
    expect(animatableProps(circle, shapes).includes("draw")).toBe(draws);
  });
});

describe("timeline length", () => {
  it("is the latest end of any animation, infinite counting one cycle", () => {
    const doc = emptyDoc();
    expect(timelineLength(doc)).toBe(DEFAULT_TIMELINE_LENGTH);
    const animate = (t: Partial<AnimationTiming>) =>
      upsertKeyframe({ ...emptyAnimation(), timing: timing(t) }, "rotate", {
        id: "k",
        offset: 1,
        value: 90,
      });
    let d = withShape(withShape(doc, "a"), "b");
    // A node with timing but no keyframes doesn't count.
    d = updateNode(d, "a", {
      animation: { ...emptyAnimation(), timing: timing({ duration: 9e4 }) },
    });
    expect(timelineLength(d)).toBe(DEFAULT_TIMELINE_LENGTH);
    d = updateNode(d, "b", { animation: animate({ delay: 500, iterations: 3 }) });
    expect(timelineLength(d)).toBe(3500);
    d = updateNode(d, "a", { animation: animate({ duration: 7000, iterations: "infinite" }) });
    expect(timelineLength(d)).toBe(7000);
    expect(effectiveLength(d, 1234)).toBe(1234);
    expect(effectiveLength(d, null)).toBe(7000);
  });

  it("counts one full loop of an infinite animation, whatever its delay", () => {
    const loop = (delay: number) => timing({ duration: 8000, delay, iterations: "infinite" });
    expect(activeEnd(loop(0))).toBe(8000);
    expect(activeEnd(loop(-4000))).toBe(8000);
    expect(activeEnd(loop(-20000))).toBe(8000);
    expect(activeEnd(loop(500))).toBe(8500);
    // An alternating loop only repeats after it has come back: two cycles.
    for (const direction of ["alternate", "alternate-reverse"] as const) {
      expect(activeEnd({ ...loop(0), direction })).toBe(16000);
      expect(activeEnd({ ...loop(-4000), direction })).toBe(16000);
    }
    expect(activeEnd({ ...loop(0), direction: "reverse" })).toBe(8000);
    // Finite ones are unchanged: delay plus every iteration.
    expect(activeEnd(timing({ duration: 1000, delay: 500, iterations: 2 }))).toBe(2500);
  });

  it("stays within limits", () => {
    expect(activeEnd(timing({ delay: -5000 }))).toBe(0);
    const anim = (t: Partial<AnimationTiming>) =>
      upsertKeyframe({ ...emptyAnimation(), timing: timing(t) }, "rotate", {
        id: "k",
        offset: 1,
        value: 1,
      });
    const short = updateNode(withShape(emptyDoc(), "a"), "a", {
      animation: anim({ duration: 10 }),
    });
    expect(timelineLength(short)).toBe(MIN_TIMELINE_LENGTH);
    const long = updateNode(withShape(emptyDoc(), "a"), "a", {
      animation: anim({ duration: 600_000, iterations: 1000 }),
    });
    expect(timelineLength(long)).toBe(MAX_TIMELINE_LENGTH);
  });
});

describe("keyframe helpers", () => {
  it("keyframeAt finds the later of two keyframes at one spot", () => {
    let a = upsertKeyframe(emptyAnimation(), "fill", { id: "x", offset: 0.5, value: "red" });
    a = upsertKeyframe(a, "fill", { id: "y", offset: 0.5, value: "blue" });
    expect(keyframeAt(a, "fill", 0.5002)?.id).toBe("y");
    expect(keyframeAt(a, "fill", 0.6)).toBeUndefined();
    expect(setValueAt(a, "fill", 0.5, "green", "z").id).toBe("y");
  });

  it("setValueAt updates a keyframe at (nearly) the same offset, or adds one", () => {
    let a = setValueAt(emptyAnimation(), "rotate", 0.5, 10, "k1");
    expect(a.id).toBe("k1");
    a = setValueAt(a.animation, "rotate", 0.5002, 20, "k2");
    expect(a.id).toBe("k1");
    expect(a.animation.tracks[0].keyframes).toEqual([{ id: "k1", offset: 0.5, value: 20 }]);
    a = setValueAt(a.animation, "rotate", 2, 30, "k3");
    expect(a.animation.tracks[0].keyframes.map((k) => [k.id, k.offset])).toEqual([
      ["k1", 0.5],
      ["k3", 1],
    ]);
  });

  it("patchKeyframe changes fields, removes an easing set to undefined, and ignores unknown ids", () => {
    const base = upsertKeyframe(emptyAnimation(), "opacity", {
      id: "k",
      offset: 0.2,
      value: 0.5,
      easing: named("ease-in"),
    });
    const patched = patchKeyframe(base, "opacity", "k", { value: 0.1, easing: undefined });
    expect(patched.tracks[0].keyframes[0]).toEqual({ id: "k", offset: 0.2, value: 0.1 });
    expect(patchKeyframe(base, "opacity", "nope", { value: 1 })).toBe(base);
    expect(patchKeyframe(base, "scale", "k", { value: 1 })).toBe(base);
  });
});
