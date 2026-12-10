import { describe, expect, it } from "vitest";
import { apply, fromTransform, shiftOrigin } from "../geometry/matrix";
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
    expect(line.defaultStyle?.(line.example()).fill).toBe("none");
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

  it("edits vertices, keeping points centered and reporting the shift", () => {
    const v = path.vertices!;
    // open: (0,0) → (10,0), centered on (5,0) in its own frame.
    const inserted = v.insert(open, 1, { x: 5, y: 10 });
    expect(inserted.shift).toEqual({ x: 5, y: 5 });
    expect(v.get(inserted.geometry)).toEqual([
      { x: -5, y: -5 },
      { x: 0, y: 5 },
      { x: 5, y: -5 },
    ]);
    const moved = v.set(inserted.geometry, 0, { x: -25, y: -5 });
    expect(moved.shift).toEqual({ x: -10, y: 0 });
    expect(path.bounds(moved.geometry)).toEqual({ x: -15, y: -5, width: 30, height: 10 });
    const removed = v.remove(moved.geometry, 1);
    expect(path.bounds(removed.geometry).y).toBe(0);
    expect(v.minPoints(open)).toBe(2);
  });

  it("refuses to remove below the minimum point count", () => {
    const result = path.vertices!.remove(open, 0);
    expect(result.geometry).toBe(open);
    expect(result.shift).toEqual({ x: 0, y: 0 });
  });

  it("applying the shift with shiftOrigin keeps every vertex where it was on screen", () => {
    const v = path.vertices!;
    const g = path.example();
    const t = { x: 120, y: 80, rotation: 35, scaleX: 2, scaleY: 0.5 };
    const edit = v.set(g, 1, { x: 90, y: 60 });
    const after = shiftOrigin(t, edit.shift);
    const worldBefore = [...g.points.slice(0, 1), { x: 90, y: 60 }, ...g.points.slice(2)].map((p) =>
      apply(fromTransform(t), p),
    );
    const worldAfter = v.get(edit.geometry).map((p) => apply(fromTransform(after), p));
    worldAfter.forEach((p, i) => {
      expect(p.x).toBeCloseTo(worldBefore[i].x, 9);
      expect(p.y).toBeCloseTo(worldBefore[i].y, 9);
    });
  });

  it("open paths default to no fill; closed ones keep the default", () => {
    expect(path.defaultStyle?.(open)).toEqual({ fill: "none" });
    expect(path.defaultStyle?.(path.example())).toEqual({});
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
