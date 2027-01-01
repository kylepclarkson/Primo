import { describe, expect, it } from "vitest";
import { centeredRect } from "../geometry/bbox";
import {
  addStop,
  convertPaint,
  isPaintProp,
  linearEnds,
  MAX_STOPS,
  PAINT_PROPS,
  moveStop,
  paintPatch,
  paintKind,
  radialCircle,
  remapStopValues,
  removeStop,
  sampleStops,
  stopsProblem,
  type Gradient,
  type GradientStop,
  type RadialGradient,
} from "./paint";

const stops = (...list: [number, string, number?][]): GradientStop[] =>
  list.map(([offset, color, opacity = 1]) => ({ offset, color, opacity }));

const linear = (list: GradientStop[], angle = 0): Gradient => ({
  kind: "linear",
  angle,
  stops: list,
  spread: "pad",
});

const BW = stops([0, "#000000"], [1, "#ffffff"]);

describe("convertPaint", () => {
  it("solid → gradient: from the color to a lighter version of it", () => {
    const g = convertPaint("#000000", "linear");
    expect(g).toEqual({
      kind: "linear",
      angle: 0,
      stops: [
        { offset: 0, color: "#000000", opacity: 1 },
        { offset: 1, color: "#999999", opacity: 1 },
      ],
      spread: "pad",
    });
  });

  it("a color that can't be lightened fades to transparent; no fill starts from the default color", () => {
    expect(convertPaint("currentcolor", "radial")).toMatchObject({
      kind: "radial",
      center: { x: 0.5, y: 0.5 },
      radius: 0.5,
      stops: [
        { color: "currentcolor", opacity: 1 },
        { color: "currentcolor", opacity: 0 },
      ],
    });
    expect(convertPaint("none", "linear")).toMatchObject({
      stops: [{ color: "#6366f1" }, {}],
    });
  });

  it("gradient → solid keeps the first stop, with its opacity folded in", () => {
    expect(convertPaint(linear(BW), "solid")).toBe("#000000");
    expect(convertPaint(linear(stops([0, "#ff0000", 0.5], [1, "#fff"])), "solid")).toBe(
      "rgba(255, 0, 0, 0.5)",
    );
  });

  it("linear ↔ radial keeps the stops and spread; the same kind is unchanged", () => {
    const g = { ...linear(BW), spread: "reflect" as const };
    const r = convertPaint(g, "radial");
    expect(r).toMatchObject({ kind: "radial", stops: BW, spread: "reflect" });
    expect(convertPaint(g, "linear")).toBe(g);
    expect(paintKind(r)).toBe("radial");
    expect(paintKind("#fff")).toBe("solid");
  });
});

describe("stop edits", () => {
  it("samples the gradient between stops, and holds the ends outside them", () => {
    const list = stops([0.2, "#000000", 0], [0.6, "#ffffff", 1]);
    expect(sampleStops(list, 0.4).opacity).toBeCloseTo(0.5);
    expect(sampleStops(list, 0)).toEqual({ color: "#000000", opacity: 0 });
    expect(sampleStops(list, 1)).toEqual({ color: "#ffffff", opacity: 1 });
    // At a hard edge, the later stop wins.
    expect(
      sampleStops(stops([0, "red"], [0.5, "red"], [0.5, "blue"], [1, "blue"]), 0.5).color,
    ).toBe("#0000ff");
  });

  it("adds a stop in order, colored as the gradient is there", () => {
    const edit = addStop(linear(BW), 0.5);
    expect(edit?.index).toBe(1);
    expect(edit?.gradient.stops[1]).toEqual({ offset: 0.5, color: "#808080", opacity: 1 });
    expect(edit?.remap).toEqual({ type: "insert", index: 1, offset: 0.5 });
    // After stops already at that offset; clamped to [0, 1].
    expect(addStop(linear(BW), 0)?.index).toBe(1);
    expect(addStop(linear(BW), 7)?.gradient.stops[2].offset).toBe(1);
  });

  it("won't add past the most stops or remove below the fewest", () => {
    let g = linear(BW);
    while (g.stops.length < MAX_STOPS) g = addStop(g, 0.5)!.gradient;
    expect(addStop(g, 0.5)).toBeNull();
    expect(removeStop(linear(BW), 0)).toBeNull();
    const three = addStop(linear(BW), 0.5)!.gradient;
    expect(removeStop(three, 2)).toMatchObject({
      index: 1,
      remap: { type: "remove", index: 2 },
      gradient: { stops: three.stops.slice(0, 2) },
    });
  });

  it("moves a stop, keeping the stops sorted and reporting its new index", () => {
    const g = linear(stops([0, "#000"], [0.5, "#888"], [1, "#fff"]));
    expect(moveStop(g, 0, 0.75)).toMatchObject({
      index: 1,
      remap: { type: "move", from: 0, to: 1 },
      gradient: { stops: [{ color: "#888" }, { color: "#000", offset: 0.75 }, { color: "#fff" }] },
    });
    // Within its neighbors, or onto one, its place doesn't change.
    expect(moveStop(g, 1, 0.2)).toMatchObject({ index: 1, remap: null });
    expect(moveStop(g, 1, 1)).toMatchObject({ index: 1, remap: null });
    expect(moveStop(g, 1, 0)).toMatchObject({ index: 1, remap: null });
    // Onto another stop's offset from above, it stays above it.
    expect(moveStop(g, 2, -3)).toMatchObject({
      index: 1,
      gradient: { stops: [{ color: "#000" }, { color: "#fff", offset: 0 }, { color: "#888" }] },
    });
  });

  it("finds stops that are out of order or too few or many", () => {
    expect(stopsProblem(BW)).toBeNull();
    expect(stopsProblem(BW.slice(0, 1))).toMatch(/2 to 16/);
    expect(stopsProblem([...BW].reverse())).toMatch(/not in order/);
  });
});

describe("remapStopValues (a fill or stroke keyframe following its stops)", () => {
  const values = [
    { color: "#ff0000", opacity: 1 },
    { color: "#0000ff", opacity: 0 },
  ];

  it("a new stop takes the keyframe's own color at that spot", () => {
    const edit = addStop(linear(BW), 0.5)!;
    // Color and opacity blend apart, as `stop-color` and `stop-opacity` do.
    expect(remapStopValues(values, linear(BW), edit.gradient, edit.remap)).toEqual([
      values[0],
      { color: "#800080", opacity: 0.5 },
      values[1],
    ]);
  });

  it("a removed stop drops its value; a moved one takes its value along", () => {
    const three = linear(stops([0, "#000"], [0.5, "#888"], [1, "#fff"]));
    const v3 = [...values, { color: "#00ff00", opacity: 1 }];
    const removed = removeStop(three, 0)!;
    expect(remapStopValues(v3, three, removed.gradient, removed.remap)).toEqual(v3.slice(1));
    const moved = moveStop(three, 0, 0.9);
    expect(remapStopValues(v3, three, moved.gradient, moved.remap)).toEqual([v3[1], v3[0], v3[2]]);
  });

  it("values that don't line up are fitted to the stops", () => {
    const three = linear(stops([0, "#000"], [0.5, "#888"], [1, "#fff"]));
    expect(remapStopValues(values, three, three, null)).toEqual([
      ...values,
      { color: "#fff", opacity: 1 },
    ]);
    expect(remapStopValues([...values, values[0]], linear(BW), linear(BW), null)).toEqual(values);
  });

  it("a move made on another shape's longer gradient leaves no empty values", () => {
    // Several shapes selected: the remap comes from the edited shape's four
    // stops, but this shape has two.
    const four = linear(stops([0, "#000"], [0.3, "#444"], [0.6, "#888"], [1, "#fff"]));
    const moved = moveStop(four, 3, 0.1);
    const out = remapStopValues(values, linear(BW), moved.gradient, moved.remap);
    expect(out).toHaveLength(4);
    expect(out.every((v) => typeof v?.color === "string")).toBe(true);
  });
});

describe("paint props", () => {
  it("names fill and stroke, and nothing else", () => {
    expect(PAINT_PROPS).toEqual(["fill", "stroke"]);
    expect(isPaintProp("stroke")).toBe(true);
    expect(isPaintProp("opacity")).toBe(false);
    expect(paintPatch("fill", "#fff")).toEqual({ fill: "#fff" });
    expect(paintPatch("stroke", "#fff")).toEqual({ stroke: "#fff" });
  });
});

describe("gradient geometry", () => {
  it("a linear gradient runs at its true angle and reaches the far corners", () => {
    const box = centeredRect(200, 100);
    expect(linearEnds(0, box)).toEqual({ x1: -100, y1: 0, x2: 100, y2: 0 });
    const down = linearEnds(90, box);
    [0, -50, 0, 50].forEach((n, i) =>
      expect([down.x1, down.y1, down.x2, down.y2][i]).toBeCloseTo(n),
    );
    // 45° on a 2:1 box: the line is at 45° (not stretched to the box's diagonal)…
    const { x1, y1, x2, y2 } = linearEnds(45, box);
    expect(x2 - x1).toBeCloseTo(y2 - y1);
    // …and the far corner (100, 50) projects exactly onto its end.
    const d = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    expect(100 * d.x + 50 * d.y).toBeCloseTo(x2 * d.x + y2 * d.y);
  });

  it("follows the box off the origin, and draws nothing broken on an empty box", () => {
    const left = linearEnds(180, { x: 10, y: 20, width: 40, height: 0 });
    [50, 20, 10, 20].forEach((n, i) =>
      expect([left.x1, left.y1, left.x2, left.y2][i]).toBeCloseTo(n),
    );
    const flat = linearEnds(30, centeredRect(0, 0));
    expect(Object.values(flat).every((n) => n === 0)).toBe(true);
  });

  it("a radial gradient's center and focus are fractions of the box, its radius of the longer side", () => {
    const g: RadialGradient = {
      kind: "radial",
      center: { x: 0.5, y: 0.5 },
      radius: 0.5,
      stops: BW,
      spread: "pad",
    };
    const box = centeredRect(200, 100);
    expect(radialCircle(g, box)).toEqual({ cx: 0, cy: 0, r: 100, fx: 0, fy: 0 });
    expect(radialCircle({ ...g, center: { x: 0, y: 1 }, focus: { x: 0.25, y: 0 } }, box)).toEqual({
      cx: -100,
      cy: 50,
      r: 100,
      fx: -50,
      fy: -50,
    });
  });
});
