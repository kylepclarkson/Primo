import { describe, expect, it } from "vitest";
import { emptyAnimation } from "@/core/model/defaults";
import { MAX_TIMELINE_LENGTH } from "@/core/animation/sample";
import {
  draggedDelay,
  draggedDuration,
  MIN_DRAG_DURATION,
  offsetForTime,
  pixelsToMs,
  tickStep,
  timeAtPointer,
  timeForOffset,
  timeToPercent,
} from "./lane";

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

describe("dragging a bar", () => {
  it("turns pixels moved into ms at the lane's scale, either way", () => {
    expect(pixelsToMs(100, 400, 2000)).toBe(500);
    expect(pixelsToMs(-40, 400, 2000)).toBe(-200);
    expect(pixelsToMs(10, 0, 2000)).toBe(0);
  });

  it("moves the delay, rounded to 10 ms, never before 0 or past the limit", () => {
    expect(draggedDelay(200, 333)).toBe(530);
    expect(draggedDelay(200, -96)).toBe(100);
    expect(draggedDelay(200, -500)).toBe(0);
    expect(draggedDelay(-300, 50)).toBe(0);
    expect(draggedDelay(0, MAX_TIMELINE_LENGTH * 2)).toBe(MAX_TIMELINE_LENGTH);
  });

  it("moves the end to change the duration, never below the minimum", () => {
    expect(draggedDuration(1000, 254)).toBe(1250);
    expect(draggedDuration(1000, -400)).toBe(600);
    expect(draggedDuration(1000, -5000)).toBe(MIN_DRAG_DURATION);
    expect(draggedDuration(1000, MAX_TIMELINE_LENGTH)).toBe(MAX_TIMELINE_LENGTH);
  });
});
