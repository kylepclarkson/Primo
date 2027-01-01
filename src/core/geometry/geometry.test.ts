import { describe, expect, it } from "vitest";
import { seededRandom } from "../testing";
import {
  center,
  centeredRect,
  fromPoints,
  inflate,
  intersects,
  transformRect,
  union,
} from "./bbox";
import { HANDLE_DIRECTIONS, HANDLE_IDS, resizeFromHandle, rotateFromPointer } from "./handles";
import {
  apply,
  fromTransform,
  IDENTITY,
  invert,
  matricesClose,
  multiply,
  normalizeDegrees,
  rotation,
  shiftOrigin,
  toTransform,
  type Transform,
} from "./matrix";
import { formatPoints, round3 } from "./num";
import { snap, snapAngle, snapPoint } from "./snap";
import { add, distance, rotate, scale, sub } from "./vec";

const rand = seededRandom(42);
const randomTransform = (): Transform => ({
  x: rand() * 400 - 200,
  y: rand() * 400 - 200,
  rotation: rand() * 360 - 180,
  scaleX: 0.25 + rand() * 3,
  scaleY: (rand() < 0.2 ? -1 : 1) * (0.25 + rand() * 3),
});

describe("matrix", () => {
  it("m · m⁻¹ is the identity", () => {
    for (let i = 0; i < 50; i++) {
      const m = fromTransform(randomTransform());
      expect(matricesClose(multiply(m, invert(m)), IDENTITY, 1e-9)).toBe(true);
      expect(matricesClose(multiply(invert(m), m), IDENTITY, 1e-9)).toBe(true);
    }
  });

  it("toTransform inverts fromTransform (including mirrored scale)", () => {
    for (let i = 0; i < 50; i++) {
      const m = fromTransform(randomTransform());
      expect(matricesClose(fromTransform(toTransform(m)), m, 1e-9)).toBe(true);
    }
  });

  it("applies translate · rotate · scale in SVG order", () => {
    const m = fromTransform({ x: 10, y: 20, rotation: 90, scaleX: 2, scaleY: 1 });
    const p = apply(m, { x: 1, y: 0 });
    expect(p.x).toBeCloseTo(10, 9);
    expect(p.y).toBeCloseTo(22, 9);
  });

  it("toTransform keeps scaleY and rotation when scaleX is 0", () => {
    const m = fromTransform({ x: 5, y: 6, rotation: 30, scaleX: 0, scaleY: 2 });
    const t = toTransform(m);
    expect(t.scaleX).toBe(0);
    expect(t.scaleY).toBeCloseTo(2, 9);
    expect(t.rotation).toBeCloseTo(30, 9);
    expect(matricesClose(fromTransform(t), m, 1e-9)).toBe(true);
    expect(toTransform(fromTransform({ x: 1, y: 2, rotation: 45, scaleX: 0, scaleY: 0 }))).toEqual({
      x: 1,
      y: 2,
      rotation: 0,
      scaleX: 0,
      scaleY: 0,
    });
  });

  it("shiftOrigin moves the origin along the node's own axes", () => {
    const t = { x: 10, y: 20, rotation: 90, scaleX: 2, scaleY: 1 };
    const shifted = shiftOrigin(t, { x: 5, y: 0 });
    expect(shifted.x).toBeCloseTo(10, 9);
    expect(shifted.y).toBeCloseTo(30, 9);
    expect(shifted.rotation).toBe(90);
  });

  it("refuses to invert a singular matrix", () => {
    expect(() => invert({ a: 0, b: 0, c: 0, d: 0, e: 1, f: 1 })).toThrow(/not invertible/);
  });

  it("normalizes angles into (-180, 180]", () => {
    expect(normalizeDegrees(180)).toBe(180);
    expect(normalizeDegrees(-180)).toBe(180);
    expect(normalizeDegrees(370)).toBe(10);
    expect(normalizeDegrees(-190)).toBe(170);
    expect(Object.is(normalizeDegrees(-360), 0)).toBe(true);
  });

  it("rotation matrix turns clockwise on screen", () => {
    const p = apply(rotation(90), { x: 1, y: 0 });
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(1, 9);
  });
});

describe("bbox", () => {
  it("bounds of a rotated rect", () => {
    const r = transformRect(centeredRect(4, 2), rotation(90));
    expect(r.width).toBeCloseTo(2, 9);
    expect(r.height).toBeCloseTo(4, 9);
    expect(center(r).x).toBeCloseTo(0, 9);
  });

  it("bounds of a rotated, scaled, translated rect", () => {
    const m = fromTransform({ x: 100, y: 50, rotation: 45, scaleX: 2, scaleY: 2 });
    const r = transformRect(centeredRect(10, 10), m);
    expect(r.width).toBeCloseTo(20 * Math.SQRT2, 9);
    expect(center(r)).toEqual({ x: expect.closeTo(100, 9), y: expect.closeTo(50, 9) });
  });

  it("union, intersection and empty input", () => {
    expect(union([])).toBeNull();
    expect(
      union([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 20, y: -5, width: 5, height: 5 },
      ]),
    ).toEqual({ x: 0, y: -5, width: 25, height: 15 });
    expect(fromPoints([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(
      intersects({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 10, width: 5, height: 5 }),
    ).toBe(true);
    expect(
      intersects({ x: 0, y: 0, width: 10, height: 10 }, { x: 11, y: 0, width: 5, height: 5 }),
    ).toBe(false);
    // Growing a flat rect (a straight line's bounds) gives it height.
    expect(inflate(centeredRect(200, 0), 6)).toEqual({ x: -106, y: -6, width: 212, height: 12 });
  });
});

describe("snap", () => {
  it("rounds to the grid and never returns -0", () => {
    expect(snap(14, 10)).toBe(10);
    expect(snap(15, 10)).toBe(20);
    expect(Object.is(snap(-4, 10), 0)).toBe(true);
    expect(snap(7.3, 0)).toBe(7.3);
    expect(snapPoint({ x: 12, y: -17 }, 5)).toEqual({ x: 10, y: -15 });
  });

  it("snaps angles to 15° by default", () => {
    expect(snapAngle(22)).toBe(15);
    expect(snapAngle(23)).toBe(30);
    expect(snapAngle(50, 45)).toBe(45);
  });
});

describe("num and vec", () => {
  it("rounds to 3 decimals without -0", () => {
    expect(round3(1.23456)).toBe(1.235);
    expect(Object.is(round3(-0.0001), 0)).toBe(true);
    expect(formatPoints([{ x: 1.00001, y: -2.5 }])).toBe("1,-2.5");
  });

  it("vector helpers", () => {
    expect(add({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual({ x: 4, y: 6 });
    expect(sub({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual({ x: -2, y: -2 });
    expect(scale({ x: 1, y: 2 }, 3)).toEqual({ x: 3, y: 6 });
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(rotate({ x: 0, y: 1 }, 90).x).toBeCloseTo(-1, 9);
  });
});

describe("resizeFromHandle", () => {
  /** World position of a point given in the node's local (unscaled) frame. */
  const worldPoint = (t: Transform, local: { x: number; y: number }) =>
    apply(fromTransform(t), local);

  /** The point that must stay fixed: the edge or corner opposite the handle. */
  const anchorOf = (width: number, height: number, handle: keyof typeof HANDLE_DIRECTIONS) => {
    const h = HANDLE_DIRECTIONS[handle];
    return { x: (-h.x * width) / 2, y: (-h.y * height) / 2 };
  };

  const transforms: Transform[] = [
    { x: 100, y: 80, rotation: 0, scaleX: 1, scaleY: 1 },
    { x: 100, y: 80, rotation: 30, scaleX: 1, scaleY: 1 },
    { x: -40, y: 200, rotation: -120, scaleX: 2, scaleY: 0.5 },
    { x: 10, y: 10, rotation: 75, scaleX: -1.5, scaleY: 1 },
  ];

  it.each(HANDLE_IDS)("keeps the opposite side fixed when dragging %s", (handle) => {
    for (const t of transforms) {
      const width = 80;
      const height = 50;
      const h = HANDLE_DIRECTIONS[handle];
      // Drag the handle 20 local units further out.
      const handleLocal = { x: (h.x * (width + 40)) / 2, y: (h.y * (height + 40)) / 2 };
      const pointer = worldPoint(t, handleLocal);
      const r = resizeFromHandle({ width, height, transform: t, handle, pointer });

      const before = worldPoint(t, anchorOf(width, height, handle));
      const after = worldPoint({ ...t, x: r.x, y: r.y }, anchorOf(r.width, r.height, handle));
      expect(after.x).toBeCloseTo(before.x, 6);
      expect(after.y).toBeCloseTo(before.y, 6);
      expect(r.width).toBeCloseTo(h.x !== 0 ? width + 20 : width, 6);
      expect(r.height).toBeCloseTo(h.y !== 0 ? height + 20 : height, 6);
    }
  });

  it("keeps the aspect ratio with Shift", () => {
    const t = transforms[1];
    for (const handle of ["se", "e", "n"] as const) {
      const pointer = worldPoint(t, { x: 100, y: 200 });
      const r = resizeFromHandle({
        width: 80,
        height: 40,
        transform: t,
        handle,
        pointer,
        keepAspect: true,
      });
      expect(r.width / r.height).toBeCloseTo(2, 9);
    }
  });

  it("resizes about the center with Alt", () => {
    const t = transforms[2];
    const pointer = worldPoint(t, { x: 60, y: 45 });
    const r = resizeFromHandle({
      width: 80,
      height: 50,
      transform: t,
      handle: "se",
      pointer,
      fromCenter: true,
    });
    expect(r.x).toBeCloseTo(t.x, 9);
    expect(r.y).toBeCloseTo(t.y, 9);
    expect(r.width).toBeCloseTo(120, 6);
    expect(r.height).toBeCloseTo(90, 6);
  });

  it("keeps both sides at least minSize when Shift scales a thin shape down", () => {
    const t = transforms[0];
    for (const handle of ["e", "n", "se"] as const) {
      const r = resizeFromHandle({
        width: 100,
        height: 2,
        transform: t,
        handle,
        pointer: { x: t.x - 500, y: t.y + 500 },
        keepAspect: true,
        minSize: 1,
      });
      expect(r.width, handle).toBeGreaterThanOrEqual(1);
      expect(r.height, handle).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(r.width / r.height, handle).toBeCloseTo(50, 9);
    }
  });

  it("never flips: dragging past the anchor clamps to the minimum size", () => {
    const t = transforms[0];
    const r = resizeFromHandle({
      width: 80,
      height: 50,
      transform: t,
      handle: "e",
      pointer: { x: t.x - 500, y: t.y },
      minSize: 2,
    });
    expect(r.width).toBe(2);
  });
});

describe("rotateFromPointer", () => {
  it("adds the swept angle to the start rotation", () => {
    expect(rotateFromPointer({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, 10)).toBeCloseTo(
      100,
      9,
    );
  });

  it("snaps to 15° with Shift", () => {
    const p = { x: Math.cos((50 * Math.PI) / 180), y: Math.sin((50 * Math.PI) / 180) };
    expect(rotateFromPointer({ x: 0, y: 0 }, { x: 1, y: 0 }, p, 0, { snap: true })).toBe(45);
  });
});
