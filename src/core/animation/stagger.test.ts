import { describe, expect, it } from "vitest";
import { emptyAnimation } from "../model/defaults";
import { updateNode } from "../model/tree";
import type { PrimoDocument } from "../model/types";
import { deepFreeze, emptyDoc, withGroup, withShape } from "../testing";
import { MAX_TIMELINE_LENGTH } from "./sample";
import { staggerDelays, staggerOrder } from "./stagger";
import type { AnimationTiming } from "./types";

const time = (doc: PrimoDocument, patch: Record<string, Partial<AnimationTiming>>) => {
  let d = doc;
  for (const [id, timing] of Object.entries(patch)) {
    const base = emptyAnimation();
    d = updateNode(d, id, { animation: { ...base, timing: { ...base.timing, ...timing } } });
  }
  return d;
};

/** Layers a, b, c, d (d on top), each 1 s long, with delays out of order. */
function four(): PrimoDocument {
  let d = emptyDoc();
  for (const id of ["a", "b", "c", "d"]) d = withShape(d, id);
  return deepFreeze(
    time(d, {
      a: { delay: 300, duration: 1000, iterations: 1 },
      b: { delay: 0, duration: 1000, iterations: 1 },
      c: { delay: 700, duration: 1000, iterations: 1 },
      d: { delay: 50, duration: 1000, iterations: 1 },
    }),
  );
}

const delays = (doc: PrimoDocument, ids: string[]) =>
  ids.map((id) => doc.nodes[id].animation.timing.delay);

describe("staggerOrder", () => {
  it("lists layers top first, groups before their children", () => {
    let d = withShape(emptyDoc(), "a");
    d = withGroup(d, "g");
    d = withShape(d, "x", { parent: "g" });
    d = withShape(d, "y", { parent: "g" });
    expect(staggerOrder(d, ["a", "x", "y", "g"], "layers")).toEqual(["g", "y", "x", "a"]);
  });

  it("keeps the given order for selection order, dropping repeats and missing ids", () => {
    expect(staggerOrder(four(), ["b", "d", "b", "nope", "a"], "selection")).toEqual([
      "b",
      "d",
      "a",
    ]);
  });
});

describe("staggerDelays", () => {
  it("in layer order, starts each layer 100 ms after the one above, from the earliest delay", () => {
    const next = staggerDelays(four(), ["a", "b", "c", "d"], { step: 100, order: "layers" });
    expect(delays(next, ["d", "c", "b", "a"])).toEqual([0, 100, 200, 300]);
  });

  it("in selection order, follows the order the layers were selected in", () => {
    const next = staggerDelays(four(), ["b", "d", "a", "c"], { step: 100, order: "selection" });
    expect(delays(next, ["b", "d", "a", "c"])).toEqual([0, 100, 200, 300]);
  });

  it("starts from the earliest current delay", () => {
    const next = staggerDelays(four(), ["a", "c"], { step: 250, order: "selection" });
    expect(delays(next, ["a", "c"])).toEqual([300, 550]);
  });

  it("after the previous one ends: chains on each layer's active end", () => {
    let doc = four();
    doc = time(doc, { c: { delay: 700, duration: 400, iterations: 2 } });
    const next = staggerDelays(doc, ["c", "a", "b"], {
      step: 100,
      order: "selection",
      afterPrevious: true,
    });
    // c starts at 0 (the earliest, b's) and runs 2 × 400 ms; a then runs 1 s.
    expect(delays(next, ["c", "a", "b"])).toEqual([0, 800, 1800]);
  });

  it("changes only delays, and leaves other layers alone", () => {
    const doc = four();
    const next = staggerDelays(doc, ["c", "d"], { step: 100, order: "layers" });
    expect(next.nodes.a).toBe(doc.nodes.a);
    expect(next.nodes.c.animation.timing).toEqual({ ...doc.nodes.c.animation.timing, delay: 150 });
    expect(next.nodes.c.animation.tracks).toEqual(doc.nodes.c.animation.tracks);
  });

  it("returns the same document when nothing changes", () => {
    const doc = four();
    expect(staggerDelays(doc, [], { step: 100, order: "layers" })).toBe(doc);
    expect(staggerDelays(doc, ["b"], { step: 100, order: "layers" })).toBe(doc);
  });

  it("treats a negative step as 0 and keeps delays within the timeline's limit", () => {
    const doc = four();
    expect(
      delays(staggerDelays(doc, ["a", "c"], { step: -50, order: "layers" }), ["a", "c"]),
    ).toEqual([300, 300]);
    const far = staggerDelays(doc, ["b", "a", "c"], {
      step: MAX_TIMELINE_LENGTH,
      order: "selection",
    });
    expect(delays(far, ["b", "a", "c"])).toEqual([0, MAX_TIMELINE_LENGTH, MAX_TIMELINE_LENGTH]);
  });
});
