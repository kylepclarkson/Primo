import { describe, expect, it } from "vitest";
import { circle } from "./circle";
import { cylinder, cylinderPath } from "./cylinder";
import { line } from "./line";
import { centerPoints, path, type PathGeometry } from "./path";
import { polygon } from "./polygon";
import { rect } from "./rect";
import { star } from "./star";
import { triangle } from "./triangle";

describe("path data snapshots", () => {
  it("triangle", () => {
    expect(triangle.toElement({ width: 100, height: 80 })).toMatchSnapshot();
  });

  it.each([3, 5, 8])("polygon with %i sides", (sides) => {
    expect(polygon.toElement({ width: 100, height: 100, sides })).toMatchSnapshot();
  });

  it.each([
    [5, 0.5],
    [5, 0.38],
    [7, 0.6],
  ])("star with %i points, inner ratio %f", (points, innerRatio) => {
    expect(star.toElement({ width: 100, height: 100, points, innerRatio })).toMatchSnapshot();
  });

  it.each([
    { width: 60, height: 80, capHeight: 18 },
    { width: 100, height: 40, capHeight: 0 },
  ])("cylinder %o", (g) => {
    expect(cylinderPath(g)).toMatchSnapshot();
  });
});

describe("rect", () => {
  it("omits rx when 0 and clamps it to half the shorter side", () => {
    expect(rect.toElement({ width: 40, height: 20, rx: 0 }).attrs).not.toHaveProperty("rx");
    expect(rect.toElement({ width: 40, height: 20, rx: 50 }).attrs.rx).toBe(10);
  });

  it("Shift squares the drag box", () => {
    expect(rect.fromDrag!(30, -80, { shift: true })).toEqual({ width: 80, height: 80, rx: 0 });
  });
});

describe("circle", () => {
  it("fits inside the drag box", () => {
    expect(circle.fromDrag!(80, -30, { shift: false })).toEqual({ r: 15 });
  });
});

describe("line", () => {
  it("keeps the drag direction", () => {
    const g = line.fromDrag!(-40, 20, { shift: false });
    expect(line.toElement(g).attrs).toEqual({ x1: 20, y1: -10, x2: -20, y2: 10 });
    expect(line.resize(g, 100, 10)).toEqual({ dx: -100, dy: 10 });
  });

  it("Shift snaps to 45° steps and keeps the length", () => {
    const g = line.fromDrag!(100, 10, { shift: true });
    expect(g.dy).toBe(0);
    expect(g.dx).toBeCloseTo(Math.hypot(100, 10), 9);
    const d = line.fromDrag!(50, -45, { shift: true });
    expect(d.dx).toBeCloseTo(-d.dy, 9);
  });

  it("has no fill by default", () => {
    expect(line.defaultStyle?.fill).toBe("none");
  });
});

describe("star and polygon", () => {
  it("fill their box exactly, even for odd point counts", () => {
    for (const g of [
      { width: 100, height: 60, sides: 5 },
      { width: 30, height: 90, sides: 3 },
    ]) {
      const pts = polygon.toElement(g).attrs.points as string;
      const xs = pts.split(" ").map((p) => Number(p.split(",")[0]));
      const ys = pts.split(" ").map((p) => Number(p.split(",")[1]));
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(g.width, 2);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(g.height, 2);
    }
  });

  it("star has twice as many vertices as points", () => {
    const pts = star.toElement({ width: 50, height: 50, points: 6, innerRatio: 0.5 }).attrs
      .points as string;
    expect(pts.split(" ")).toHaveLength(12);
  });
});

describe("cylinder", () => {
  it("scales its caps with the height, never beyond it", () => {
    expect(cylinder.resize({ width: 60, height: 80, capHeight: 20 }, 60, 40).capHeight).toBe(10);
    expect(cylinder.resize({ width: 60, height: 0, capHeight: 0 }, 60, 40).capHeight).toBe(18);
  });

  it("rejects caps taller than the cylinder", () => {
    expect(cylinder.schema.safeParse({ width: 10, height: 10, capHeight: 11 }).success).toBe(false);
  });
});

describe("path", () => {
  const open: PathGeometry = {
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ],
    closed: false,
  };

  it("renders closed paths as polygons and open ones as polylines", () => {
    expect(path.toElement(open).tag).toBe("polyline");
    expect(path.toElement(path.example()).tag).toBe("polygon");
  });

  it("requires 2 points when open and 3 when closed", () => {
    expect(path.schema.safeParse(open).success).toBe(true);
    expect(path.schema.safeParse({ ...open, closed: true }).success).toBe(false);
  });

  it("edits vertices without going below the minimum", () => {
    const v = path.vertices!;
    const inserted = v.insert(open, 1, { x: 5, y: 5 });
    expect(v.get(inserted)).toEqual([
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 0 },
    ]);
    expect(v.get(v.set(inserted, 0, { x: -1, y: -1 }))[0]).toEqual({ x: -1, y: -1 });
    expect(v.get(v.remove(inserted, 1))).toEqual(open.points);
    expect(v.remove(open, 0)).toBe(open);
    expect(v.minPoints(open)).toBe(2);
  });

  it("centerPoints recenters and reports the shift", () => {
    const { points, center } = centerPoints([
      { x: 10, y: 10 },
      { x: 30, y: 50 },
    ]);
    expect(center).toEqual({ x: 20, y: 30 });
    expect(points).toEqual([
      { x: -10, y: -20 },
      { x: 10, y: 20 },
    ]);
  });

  it("resize keeps a degenerate axis at 0", () => {
    const vertical: PathGeometry = {
      points: [
        { x: 5, y: -10 },
        { x: 5, y: 10 },
      ],
      closed: false,
    };
    expect(path.resize(vertical, 50, 40).points).toEqual([
      { x: 0, y: -20 },
      { x: 0, y: 20 },
    ]);
  });
});
