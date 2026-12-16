import { describe, expect, it } from "vitest";
import { upsertKeyframe } from "@/core/animation/tracks";
import type { AnimationTiming } from "@/core/animation/types";
import { emptyAnimation } from "@/core/model/defaults";
import { updateNode } from "@/core/model/tree";
import type { PrimoDocument } from "@/core/model/types";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { overviewRows } from "./overview-rows";

/** Give `id` keyframes at `offsets` (rotate, then opacity if `both`) and the given timing. */
function animate(
  doc: PrimoDocument,
  id: string,
  timing: Partial<AnimationTiming>,
  offsets: number[],
  both = false,
): PrimoDocument {
  let animation = { ...emptyAnimation(), timing: { ...emptyAnimation().timing, ...timing } };
  for (const [i, offset] of offsets.entries()) {
    animation = upsertKeyframe(animation, "rotate", { id: `${id}r${i}`, offset, value: i });
    if (both)
      animation = upsertKeyframe(animation, "opacity", { id: `${id}o${i}`, offset, value: 1 });
  }
  return updateNode(doc, id, { animation });
}

/** root: [still, g: [x, y], ball]; ball 0–1 s, x 0.5–1.5 s, y not animated. */
function scene() {
  let d = withShape(emptyDoc(), "still");
  d = withGroup(d, "g");
  d = withShape(d, "x", { parent: "g" });
  d = withShape(d, "y", { parent: "g" });
  d = withShape(d, "ball");
  d = animate(d, "ball", { delay: 0, duration: 1000, iterations: 1 }, [0, 1]);
  return animate(d, "x", { delay: 500, duration: 1000, iterations: 1 }, [0, 0.5, 1]);
}

describe("overviewRows", () => {
  it("lists animated layers and the groups holding them, top first, and nothing else", () => {
    const rows = overviewRows(scene(), new Set());
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ["ball", 0],
      ["g", 0],
      ["x", 1],
    ]);
    // The group isn't animated itself: a header with no span.
    expect(rows[1]).toMatchObject({ hasChildren: true, collapsed: false, span: null, ticks: [] });
  });

  it("spans run from the delay to the end of every iteration; ticks are first-iteration times", () => {
    let d = scene();
    d = animate(d, "ball", { delay: 200, duration: 400, iterations: 3 }, [0, 0.25]);
    const ball = overviewRows(d, new Set())[0];
    expect(ball.span).toEqual({ start: 200, end: 1400 });
    expect(ball.ticks.map((t) => t.time)).toEqual([200, 300]);
  });

  it("a reversed animation's first keyframe comes last; a negative delay starts at 0", () => {
    const d = animate(
      scene(),
      "ball",
      { delay: -300, duration: 1000, direction: "reverse" },
      [0, 0.2],
    );
    const ball = overviewRows(d, new Set())[0];
    expect(ball.span?.start).toBe(0);
    expect(ball.ticks.map((t) => t.time)).toEqual([500, 700]);
  });

  it("merges keyframes at the same time into one tick naming each property", () => {
    const d = animate(scene(), "ball", { delay: 0, duration: 1000 }, [0, 1], true);
    const ticks = overviewRows(d, new Set())[0].ticks;
    expect(ticks).toHaveLength(2);
    expect(ticks[0]).toMatchObject({
      time: 0,
      props: ["rotate", "opacity"],
      keyframe: { nodeId: "ball", prop: "rotate", id: "ballr0" },
    });
  });

  it("a collapsed group is one row covering everything animated inside it", () => {
    let d = animate(scene(), "y", { delay: 1000, duration: 2000, iterations: 1 }, [1]);
    d = animate(d, "g", { delay: 100, duration: 200, iterations: 1 }, [0]);
    const rows = overviewRows(d, new Set(["g"]));
    expect(rows.map((r) => r.id)).toEqual(["ball", "g"]);
    expect(rows[1]).toMatchObject({ collapsed: true, span: { start: 100, end: 3000 } });
    expect(rows[1].ticks.map((t) => [t.keyframe.nodeId, t.time])).toEqual([
      ["g", 100],
      ["x", 500],
      ["x", 1000],
      ["x", 1500],
      ["y", 3000],
    ]);
  });

  it("an animated group with nothing animated inside is a row; an empty project has none", () => {
    let d = withGroup(emptyDoc(), "g");
    d = withShape(d, "a", { parent: "g" });
    expect(overviewRows(d, new Set())).toEqual([]);
    d = animate(d, "g", { delay: 0, duration: 1000 }, [0]);
    expect(overviewRows(d, new Set()).map((r) => r.id)).toEqual(["g"]);
  });

  it("gives a draggable timing only to a layer's own bar, not a group header or summary", () => {
    let d = animate(scene(), "g", { delay: 100, duration: 200, iterations: 3 }, [0]);
    const open = overviewRows(d, new Set());
    expect(open.map((r) => [r.id, r.timing])).toEqual([
      ["ball", { delay: 0, duration: 1000 }],
      ["g", { delay: 100, duration: 200 }],
      ["x", { delay: 500, duration: 1000 }],
    ]);
    d = animate(d, "g", { delay: 0, duration: 1000 }, []);
    expect(overviewRows(d, new Set()).find((r) => r.id === "g")?.timing).toBeNull();
    expect(overviewRows(d, new Set(["g"])).find((r) => r.id === "g")?.timing).toBeNull();
  });
});
