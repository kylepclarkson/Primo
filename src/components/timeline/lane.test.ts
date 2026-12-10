import { describe, expect, it } from "vitest";
import { emptyAnimation } from "@/core/model/defaults";
import { offsetForTime, tickStep, timeAtPointer, timeForOffset, timeToPercent } from "./lane";

const timing = { ...emptyAnimation().timing, duration: 1000, delay: 200 };
const box = { left: 100, width: 400 } as DOMRect;

describe("lane math", () => {
  it("maps times to percentages and pointers to times, within the lane", () => {
    expect(timeToPercent(500, 2000)).toBe(25);
    expect(timeToPercent(5000, 2000)).toBe(100);
    expect(timeToPercent(-1, 2000)).toBe(0);
    expect(timeToPercent(10, 0)).toBe(0);
    expect(timeAtPointer(box, 200, 2000)).toBe(500);
    expect(timeAtPointer(box, 0, 2000)).toBe(0);
    expect(timeAtPointer(box, 900, 2000)).toBe(2000);
    expect(timeAtPointer({ left: 0, width: 0 } as DOMRect, 50, 2000)).toBe(0);
  });

  it("converts between timeline time and keyframe offset (first iteration)", () => {
    expect(offsetForTime(timing, 700)).toBe(0.5);
    expect(offsetForTime(timing, 0)).toBe(0);
    expect(offsetForTime(timing, 5000)).toBe(1);
    expect(offsetForTime(timing, 533.33)).toBe(0.333);
    expect(offsetForTime({ ...timing, duration: 0 }, 700)).toBe(0);
    expect(timeForOffset(timing, 0.5)).toBe(700);
  });

  it("picks ruler steps giving at most 10 ticks", () => {
    expect(tickStep(400)).toBe(50);
    expect(tickStep(2000)).toBe(200);
    expect(tickStep(4000)).toBe(500);
    expect(tickStep(600_000)).toBe(60_000);
    expect(tickStep(1_800_000)).toBe(180_000);
  });
});

describe("reversed first iteration", () => {
  it("places and drags keyframes where they play", () => {
    for (const direction of ["reverse", "alternate-reverse"] as const) {
      const reversed = { ...timing, direction };
      expect(timeForOffset(reversed, 0.8)).toBeCloseTo(400, 9);
      expect(offsetForTime(reversed, 400)).toBe(0.8);
    }
    expect(timeForOffset({ ...timing, direction: "alternate" }, 0.8)).toBe(1000);
  });
});
