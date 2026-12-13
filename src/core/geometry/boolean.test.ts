import { describe, expect, it } from "vitest";
import { seededRandom } from "../testing";
import { ellipseOutline, pointsOutline } from "../shapes/common";
import { path } from "../shapes/path";
import { cubicAt, subCubic, type Cubic } from "./bezier";
import { BOOLEAN_OPS, combineOutlines, type BooleanOp } from "./boolean";
import {
  mapSubpaths,
  segmentAt,
  segmentCount,
  subpathsBounds,
  type Outline,
  type Subpath,
} from "./path-data";
import type { Vec2 } from "./vec";

const rectOutline = (x: number, y: number, w: number, h: number): Outline =>
  pointsOutline([
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ])!;

const moved = (o: Outline, f: (p: Vec2) => Vec2): Outline => ({
  ...o,
  subpaths: mapSubpaths(o.subpaths, f),
});

const circleOutline = (cx: number, cy: number, r: number) =>
  moved(ellipseOutline(r, r)!, (p) => ({ x: p.x + cx, y: p.y + cy }));

/** The result's rings as fine polylines (curves sampled), for point tests. */
function polylines(subpaths: readonly Subpath[]): Vec2[][] {
  return subpaths.map((s) => {
    const pts: Vec2[] = [];
    for (let i = 0; i < segmentCount(s); i++) {
      const { from, curve } = segmentAt(s, i);
      if (!curve) pts.push(from);
      else for (let k = 0; k < 64; k++) pts.push(cubicAt(curve, k / 64));
    }
    return pts;
  });
}

/** Even-odd point test against the result. */
function inside(subpaths: readonly Subpath[], p: Vec2): boolean {
  let hit = false;
  for (const ring of polylines(subpaths)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        hit = !hit;
      }
    }
  }
  return hit;
}

const curveCount = (subpaths: readonly Subpath[]) =>
  subpaths.reduce((n, s) => n + s.nodes.filter((node) => node.out).length, 0);

const expectValidPath = (subpaths: Subpath[]) => {
  const result = path.schema.safeParse({ subpaths, fillRule: "evenodd" });
  expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
};

describe("combineOutlines", () => {
  it("unions a circle and a square into one outline, keeping the circle's curve", () => {
    const result = combineOutlines("union", [
      rectOutline(0, 0, 100, 100),
      circleOutline(100, 50, 40),
    ]);
    expect(result).toHaveLength(1);
    // The square's four corners plus the circle's outer half: two curves and
    // the two points where the circle crosses the square's edge.
    expect(curveCount(result)).toBe(2);
    expect(result[0].nodes).toHaveLength(7);
    const b = subpathsBounds(result);
    expect(b.x).toBeCloseTo(0, 6);
    expect(b.y).toBeCloseTo(0, 6);
    expect(b.width).toBeCloseTo(140, 6);
    expect(b.height).toBeCloseTo(100, 6);
    // The crossing points sit on the circle, within the flattening tolerance.
    const crossings = result[0].nodes.filter((n) => Math.abs(n.x - 100) < 1e-6);
    expect(crossings.map((n) => n.y).sort((a, b) => a - b)).toEqual([
      expect.closeTo(0, 6),
      expect.closeTo(10, 2),
      expect.closeTo(90, 2),
      expect.closeTo(100, 6),
    ]);
    expectValidPath(result);
  });

  it("subtracts a nested circle to make a ring with a hole", () => {
    const result = combineOutlines("subtract", [circleOutline(0, 0, 50), circleOutline(0, 0, 25)]);
    expect(result).toHaveLength(2);
    expect(inside(result, { x: 0, y: 0 })).toBe(false);
    expect(inside(result, { x: 40, y: 0 })).toBe(true);
    expect(inside(result, { x: 60, y: 0 })).toBe(false);
    // Both circles stay four curves each.
    expect(curveCount(result)).toBe(8);
  });

  it("intersects two circles into a lens of curves, with enough points to be a valid path", () => {
    const result = combineOutlines("intersect", [
      circleOutline(0, 0, 50),
      circleOutline(50, 0, 50),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].nodes.length).toBeGreaterThanOrEqual(3);
    expect(result[0].nodes.every((n) => n.out)).toBe(true);
    expect(inside(result, { x: 25, y: 0 })).toBe(true);
    expect(inside(result, { x: -10, y: 0 })).toBe(false);
    expectValidPath(result);
  });

  it("excludes the overlap of two squares", () => {
    const result = combineOutlines("exclude", [
      rectOutline(0, 0, 100, 100),
      rectOutline(50, 50, 100, 100),
    ]);
    expect(inside(result, { x: 75, y: 75 })).toBe(false);
    expect(inside(result, { x: 25, y: 25 })).toBe(true);
    expect(inside(result, { x: 125, y: 125 })).toBe(true);
    expect(curveCount(result)).toBe(0);
  });

  it("subtracts every upper shape from the bottom one", () => {
    const result = combineOutlines("subtract", [
      rectOutline(0, 0, 100, 100),
      rectOutline(0, 0, 50, 50),
      rectOutline(50, 50, 50, 50),
    ]);
    expect(inside(result, { x: 25, y: 25 })).toBe(false);
    expect(inside(result, { x: 75, y: 75 })).toBe(false);
    expect(inside(result, { x: 75, y: 25 })).toBe(true);
    expect(inside(result, { x: 25, y: 75 })).toBe(true);
  });

  describe("degenerate cases", () => {
    it("merges squares that share an edge into one", () => {
      const result = combineOutlines("union", [
        rectOutline(0, 0, 10, 10),
        rectOutline(10, 0, 10, 10),
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].nodes).toHaveLength(4);
    });

    it("keeps shapes that only touch at a corner as separate pieces", () => {
      const result = combineOutlines("union", [
        rectOutline(0, 0, 10, 10),
        rectOutline(10, 10, 10, 10),
      ]);
      expect(result).toHaveLength(2);
    });

    it("keeps shapes that don't overlap as separate pieces", () => {
      const result = combineOutlines("union", [circleOutline(0, 0, 5), circleOutline(50, 0, 5)]);
      expect(result).toHaveLength(2);
      expect(curveCount(result)).toBe(8);
    });

    it("unions identical shapes into one copy, and subtracts them to nothing", () => {
      const a = circleOutline(0, 0, 20);
      expect(combineOutlines("union", [a, a])).toHaveLength(1);
      expect(combineOutlines("subtract", [a, a])).toEqual([]);
      expect(combineOutlines("exclude", [a, a])).toEqual([]);
    });

    it("unions a fully nested shape into the outer one", () => {
      const result = combineOutlines("union", [
        rectOutline(0, 0, 30, 30),
        rectOutline(10, 10, 10, 10),
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].nodes).toHaveLength(4);
    });

    it("returns nothing when there is no overlap to intersect, or the cut covers everything", () => {
      expect(
        combineOutlines("intersect", [rectOutline(0, 0, 5, 5), rectOutline(20, 0, 5, 5)]),
      ).toEqual([]);
      expect(
        combineOutlines("subtract", [rectOutline(5, 5, 5, 5), rectOutline(0, 0, 30, 30)]),
      ).toEqual([]);
    });

    it("returns nothing for no outlines or outlines with no size", () => {
      expect(combineOutlines("union", [])).toEqual([]);
      expect(
        pointsOutline([
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 0 },
        ]),
      ).toBeNull();
      const flat: Outline = {
        subpaths: [
          {
            nodes: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 5, y: 0 },
            ],
            closed: true,
          },
        ],
        fillRule: "nonzero",
      };
      expect(combineOutlines("union", [flat, flat])).toEqual([]);
    });

    it("subtracts a shape that only touches the edge, leaving the base as it was", () => {
      const result = combineOutlines("subtract", [
        rectOutline(0, 0, 10, 10),
        rectOutline(10, 0, 10, 10),
      ]);
      expect(result).toHaveLength(1);
      expect(subpathsBounds(result)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    });
  });

  describe("fill rules of the inputs", () => {
    /** A 100×100 square with a 50×50 square inside it, wound `inner` relative to the outer one. */
    const framed = (fillRule: "nonzero" | "evenodd", inner: "same" | "reversed"): Outline => {
      const outer = rectOutline(0, 0, 100, 100).subpaths[0];
      const hole = rectOutline(25, 25, 50, 50).subpaths[0];
      const nodes = inner === "same" ? hole.nodes : [...hole.nodes].reverse();
      return { subpaths: [outer, { nodes, closed: true }], fillRule };
    };
    const center = { x: 50, y: 50 };
    const elsewhere = rectOutline(200, 0, 10, 10);

    it("treats an inner piece as a hole under even-odd, either way round", () => {
      for (const way of ["same", "reversed"] as const) {
        const result = combineOutlines("union", [framed("evenodd", way), elsewhere]);
        expect(inside(result, center), way).toBe(false);
        expect(inside(result, { x: 10, y: 10 }), way).toBe(true);
      }
    });

    it("under nonzero, fills an inner piece wound the same way and cuts one wound the other way", () => {
      const same = combineOutlines("union", [framed("nonzero", "same"), elsewhere]);
      expect(inside(same, center)).toBe(true);
      const reversed = combineOutlines("union", [framed("nonzero", "reversed"), elsewhere]);
      expect(inside(reversed, center)).toBe(false);
      expect(inside(reversed, { x: 10, y: 10 })).toBe(true);
    });
  });

  it("under nonzero, judges an inner piece by a point that isn't on the outer piece's edge", () => {
    // The inner rectangle starts on the outer square's right edge; wound the
    // same way, it is filled (winding 2), not a hole.
    const outer = rectOutline(0, 0, 100, 100).subpaths[0];
    const inner = pointsOutline([
      { x: 100, y: 40 },
      { x: 100, y: 60 },
      { x: 50, y: 60 },
      { x: 50, y: 40 },
    ])!.subpaths[0];
    const result = combineOutlines("union", [
      { subpaths: [outer, inner], fillRule: "nonzero" },
      rectOutline(200, 0, 10, 10),
    ]);
    expect(inside(result, { x: 75, y: 50 })).toBe(true);
  });

  it("matches point-by-point expectations for random rotated ellipses and rectangles", () => {
    const random = seededRandom(5);
    type Shape = { outline: Outline; contains: (p: Vec2) => boolean };
    const rotatedAbout = (o: Outline, c: Vec2, a: number) =>
      moved(o, (p) => ({
        x: c.x + p.x * Math.cos(a) - p.y * Math.sin(a),
        y: c.y + p.x * Math.sin(a) + p.y * Math.cos(a),
      }));
    const local = (p: Vec2, c: Vec2, a: number) => {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      return { u: dx * Math.cos(a) + dy * Math.sin(a), v: -dx * Math.sin(a) + dy * Math.cos(a) };
    };
    const shape = (): Shape => {
      const c = { x: random() * 100, y: random() * 100 };
      const a = random() * Math.PI * 2;
      const w = 10 + random() * 60;
      const h = 10 + random() * 60;
      if (random() < 0.5) {
        return {
          outline: rotatedAbout(ellipseOutline(w / 2, h / 2)!, c, a),
          contains: (p) => {
            const { u, v } = local(p, c, a);
            return (u / (w / 2)) ** 2 + (v / (h / 2)) ** 2 < 1;
          },
        };
      }
      return {
        outline: rotatedAbout(rectOutline(-w / 2, -h / 2, w, h), c, a),
        contains: (p) => {
          const { u, v } = local(p, c, a);
          return Math.abs(u) < w / 2 && Math.abs(v) < h / 2;
        },
      };
    };
    const expected: Record<BooleanOp, (hits: boolean[]) => boolean> = {
      union: (hits) => hits.some(Boolean),
      subtract: ([base, ...rest]) => base && !rest.some(Boolean),
      intersect: (hits) => hits.every(Boolean),
      exclude: (hits) => hits.filter(Boolean).length % 2 === 1,
    };

    for (let round = 0; round < 25; round++) {
      const list = Array.from({ length: 2 + Math.floor(random() * 3) }, shape);
      for (const op of BOOLEAN_OPS) {
        const result = combineOutlines(
          op,
          list.map((s) => s.outline),
        );
        let wrong = 0;
        for (let y = -40; y < 140; y += 4.1) {
          for (let x = -40; x < 140; x += 4.1) {
            const p = { x, y };
            if (inside(result, p) !== expected[op](list.map((s) => s.contains(p)))) wrong++;
          }
        }
        // Points within the tolerance of an edge may land either side.
        expect(wrong, `round ${round}, ${op}`).toBeLessThanOrEqual(1);
        if (result.length > 0) expectValidPath(result);
      }
    }
  });
});

describe("subCubic", () => {
  const c: Cubic = [
    { x: 0, y: 0 },
    { x: 10, y: 30 },
    { x: 40, y: 30 },
    { x: 50, y: 0 },
  ];

  it("traces the same points as the original curve between the two parameters", () => {
    const part = subCubic(c, 0.2, 0.7);
    for (const s of [0, 0.3, 0.5, 1]) {
      const p = cubicAt(part, s);
      const q = cubicAt(c, 0.2 + 0.5 * s);
      expect(p.x).toBeCloseTo(q.x, 9);
      expect(p.y).toBeCloseTo(q.y, 9);
    }
  });

  it("runs backwards when the end comes before the start", () => {
    const part = subCubic(c, 0.7, 0.2);
    expect(part[0].x).toBeCloseTo(cubicAt(c, 0.7).x, 9);
    expect(part[3].x).toBeCloseTo(cubicAt(c, 0.2).x, 9);
  });

  it("returns the whole curve for 0…1", () => {
    expect(subCubic(c, 0, 1)).toEqual(c);
  });
});
