import { afterEach, describe, expect, it } from "vitest";
import { apply, fromTransform, shiftOrigin } from "../geometry/matrix";
import { formatPathData, isSmooth, segmentAt, type Subpath } from "../geometry/path-data";
import { cubicAt } from "../geometry/bezier";
import { circle } from "./circle";
import { cylinder, cylinderPath } from "./cylinder";
import { line } from "./line";
import { centeredPath, path, pathFromPoints, type PathGeometry } from "./path";
import { polygon } from "./polygon";
import { rect } from "./rect";
import { star } from "./star";
import {
  estimateText,
  measureText,
  setTextMeasurer,
  text,
  type TextFont,
  type TextGeometry,
} from "./text";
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

  it.each(["start", "middle", "end"] as const)("text anchored at the %s", (anchor) => {
    expect(
      text.toElement(
        measureText({
          content: "Hello",
          fontSize: 20,
          fontFamily: "serif",
          fontWeight: anchor === "end" ? "bold" : "normal",
          anchor,
        }),
      ),
    ).toMatchSnapshot();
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

const straight = (points: [number, number][], closed: boolean): Subpath => ({
  nodes: points.map(([x, y]) => ({ x, y })),
  closed,
});

describe("path", () => {
  const open: PathGeometry = {
    subpaths: [
      straight(
        [
          [0, 0],
          [10, 0],
        ],
        false,
      ),
    ],
    fillRule: "nonzero",
  };
  /** A closed curve: a lens from (-20,0) to (20,0) bulging up to y = -15. */
  const lens: PathGeometry = {
    subpaths: [
      {
        nodes: [
          { x: -20, y: 0, out: { x: -10, y: -20 } },
          { x: 20, y: 0, in: { x: 10, y: -20 } },
        ],
        closed: false,
      },
    ],
    fillRule: "nonzero",
  };
  const first = { subpath: 0, index: 0 };

  it("renders path data: lines, curves, closing segments and the fill rule", () => {
    expect(path.toElement(open)).toEqual({ tag: "path", attrs: { d: "M0 0 L10 0" } });
    expect(path.toElement(path.example()).attrs.d).toBe("M0 -30 L35 30 L-10 10 L-35 20 Z");
    expect(path.toElement(lens).attrs.d).toBe("M-20 0 C-10 -20 10 -20 20 0");
    // A curved closing segment is drawn as a curve before Z.
    const closedCurve: Subpath = {
      nodes: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10, out: { x: 0, y: 20 } },
      ],
      closed: true,
    };
    expect(formatPathData([closedCurve])).toBe("M0 0 L10 0 L10 10 C0 20 0 0 0 0 Z");
    const twoPieces: PathGeometry = {
      subpaths: [
        closedCurve,
        straight(
          [
            [1, 1],
            [2, 2],
            [3, 1],
          ],
          true,
        ),
      ],
      fillRule: "evenodd",
    };
    expect(path.toElement(twoPieces).attrs).toEqual({
      d: "M0 0 L10 0 L10 10 C0 20 0 0 0 0 Z M1 1 L2 2 L3 1 Z",
      "fill-rule": "evenodd",
    });
  });

  it("validates point counts, subpaths and the fill rule", () => {
    expect(path.schema.safeParse(open).success).toBe(true);
    expect(path.schema.safeParse(lens).success).toBe(true);
    const closedTwo = { ...open, subpaths: [{ ...open.subpaths[0], closed: true }] };
    expect(path.schema.safeParse(closedTwo).success).toBe(false);
    expect(path.schema.safeParse({ ...open, subpaths: [] }).success).toBe(false);
    expect(path.schema.safeParse({ ...open, fillRule: "winding" }).success).toBe(false);
    expect(path.schema.safeParse({ points: [], closed: true }).success).toBe(false);
  });

  it("bounds include curves but not handles", () => {
    // The lens peaks at y = -15 (3/4 of the way to the handles), not -20.
    expect(path.bounds(lens)).toEqual({ x: -20, y: -15, width: 40, height: 15 });
  });

  it("pathFromPoints and centeredPath center the bounds and report where they were", () => {
    const { geometry, center } = pathFromPoints(
      [
        { x: 10, y: 10 },
        { x: 30, y: 50 },
      ],
      false,
    );
    expect(center).toEqual({ x: 20, y: 30 });
    expect(geometry.subpaths[0].nodes).toEqual([
      { x: -10, y: -20 },
      { x: 10, y: 20 },
    ]);
    const curved = centeredPath(lens.subpaths, "evenodd");
    expect(curved.center).toEqual({ x: 0, y: -7.5 });
    expect(curved.geometry.fillRule).toBe("evenodd");
    expect(curved.geometry.subpaths[0].nodes[0].out).toEqual({ x: -10, y: -12.5 });
  });

  it("moving an anchor carries its handles; a handle moves alone", () => {
    const v = path.vertices!;
    const moved = v.move(lens, first, "anchor", { x: -20, y: 10 });
    const [a] = moved.geometry.subpaths[0].nodes;
    expect(a.out!.y - a.y).toBeCloseTo(-20, 9);
    const handle = v.move(lens, { subpath: 0, index: 1 }, "in", { x: 10, y: -40 });
    const [, b] = handle.geometry.subpaths[0].nodes;
    expect(b.in!.y - b.y).toBeCloseTo(-40, 9);
    expect(path.bounds(handle.geometry).height).toBeGreaterThan(15);
  });

  describe("opening, closing, cutting and joining", () => {
    const v = path.vertices!;
    const d = (g: PathGeometry) => path.toElement(g).attrs.d;
    // A square, centered; its top-left corner has a curve handle on each side.
    const square = (closed: boolean): PathGeometry => ({
      subpaths: [
        {
          nodes: [
            { x: -10, y: -10, in: { x: -10, y: -5 }, out: { x: -5, y: -10 } },
            { x: 10, y: -10 },
            { x: 10, y: 10 },
            { x: -10, y: 10 },
          ],
          closed,
        },
      ],
      fillRule: "nonzero",
    });

    it("setClosed adds or removes the segment from the last point to the first", () => {
      const opened = v.setClosed(square(true), 0, false);
      expect(opened.geometry.subpaths[0].closed).toBe(false);
      // The first point's incoming handle belonged to the removed segment.
      expect(opened.geometry.subpaths[0].nodes[0].in).toBeUndefined();
      expect(opened.geometry.subpaths[0].nodes[0].out).toEqual({ x: -5, y: -10 });
      expect(d(opened.geometry)).toBe("M-10 -10 C-5 -10 10 -10 10 -10 L10 10 L-10 10");

      const closed = v.setClosed(opened.geometry, 0, true);
      expect(closed.geometry.subpaths[0].closed).toBe(true);
      expect(d(closed.geometry)).toBe(`${d(opened.geometry)} Z`);
      expect(closed.shift).toEqual({ x: 0, y: 0 });
    });

    it("setClosed changes nothing when already so, too few points, or no such piece", () => {
      const g = square(true);
      expect(v.setClosed(g, 0, true).geometry).toBe(g);
      expect(v.setClosed(g, 1, false).geometry).toBe(g);
      expect(v.setClosed(open, 0, true).geometry).toBe(open);
    });

    it("cut opens a closed piece at a point, keeping the outline", () => {
      const g = square(true);
      const cut = v.cut(g, { subpath: 0, index: 2 });
      const s = cut.geometry.subpaths[0];
      expect(s.closed).toBe(false);
      expect(s.nodes.map(({ x, y }) => [x, y])).toEqual([
        [10, 10],
        [-10, 10],
        [-10, -10],
        [10, -10],
        [10, 10],
      ]);
      // The curve into and out of the top-left corner is still there.
      expect(s.nodes[2]).toEqual(g.subpaths[0].nodes[0]);
      expect(cut.shift).toEqual({ x: 0, y: 0 });
      expect(path.bounds(cut.geometry)).toEqual(path.bounds(g));
      // Closing again merges the two ends on the cut point: the same shape, starting there.
      const n = g.subpaths[0].nodes;
      expect(v.setClosed(cut.geometry, 0, true).geometry.subpaths[0]).toEqual({
        nodes: [n[2], n[3], n[0], n[1]],
        closed: true,
      });
    });

    it("cut splits an open piece in two at an inner point, and leaves its ends alone", () => {
      const g = square(false);
      const cut = v.cut(g, { subpath: 0, index: 1 });
      expect(cut.geometry.subpaths.map((s) => s.nodes.map(({ x, y }) => [x, y]))).toEqual([
        [
          [-10, -10],
          [10, -10],
        ],
        [
          [10, -10],
          [10, 10],
          [-10, 10],
        ],
      ]);
      expect(cut.geometry.subpaths.every((s) => !s.closed)).toBe(true);
      expect(v.cut(g, first).geometry).toBe(g);
      expect(v.cut(g, { subpath: 0, index: 3 }).geometry).toBe(g);
      expect(v.cut(g, { subpath: 2, index: 0 }).geometry).toBe(g);
    });

    it("join merges an open piece's last point into its first, keeping its incoming curve", () => {
      // A square drawn open, its last point back on the first, curving in.
      const g: PathGeometry = {
        subpaths: [
          {
            nodes: [
              { x: -10, y: -10 },
              { x: 10, y: -10 },
              { x: 10, y: 10 },
              { x: -10, y: 10 },
              { x: -10, y: -10, in: { x: -10, y: -4 } },
            ],
            closed: false,
          },
        ],
        fillRule: "nonzero",
      };
      const joined = v.join(g, 0).geometry.subpaths[0];
      expect(joined.closed).toBe(true);
      expect(joined.nodes).toHaveLength(4);
      expect(joined.nodes[0]).toEqual({ x: -10, y: -10, in: { x: -10, y: -4 } });
      // Too few points left to close, already closed, or no such piece: unchanged.
      const three = { ...g, subpaths: [{ ...g.subpaths[0], nodes: g.subpaths[0].nodes.slice(2) }] };
      expect(v.join(three, 0).geometry).toBe(three);
      const closed = square(true);
      expect(v.join(closed, 0).geometry).toBe(closed);
      expect(v.join(g, 3).geometry).toBe(g);
    });

    it("removing an end of an open piece drops the new end's stray handle", () => {
      const g = square(false);
      const removed = v.remove(g, { subpath: 0, index: 3 });
      const nodes = removed.geometry.subpaths[0].nodes;
      expect(nodes).toHaveLength(3);
      expect(nodes[0].in).toBeUndefined();
    });
  });

  it("won't split a segment at either end, where the new point would duplicate one", () => {
    const v = path.vertices!;
    for (const t of [0, 1e-9, 1, 1 - 1e-9, NaN]) {
      expect(v.split(open, first, t).geometry, `t = ${t}`).toBe(open);
      expect(v.split(lens, first, t).geometry, `t = ${t}`).toBe(lens);
    }
  });

  it("edits vertices, keeping the path centered and reporting the shift", () => {
    const v = path.vertices!;
    // open: (0,0) → (10,0), centered on (5,0) in its own frame.
    const split = v.split(open, first, 0.5);
    expect(split.shift).toEqual({ x: 5, y: 0 });
    expect(split.geometry.subpaths[0].nodes).toEqual([
      { x: -5, y: 0 },
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    ]);
    const moved = v.move(split.geometry, { subpath: 0, index: 1 }, "anchor", { x: 0, y: 10 });
    expect(moved.shift).toEqual({ x: 0, y: 5 });
    expect(path.bounds(moved.geometry)).toEqual({ x: -5, y: -5, width: 10, height: 10 });
    const removed = v.remove(moved.geometry, { subpath: 0, index: 1 });
    expect(path.bounds(removed.geometry)).toEqual({ x: -5, y: 0, width: 10, height: 0 });
  });

  it("splitting a curve keeps its outline", () => {
    const v = path.vertices!;
    const split = v.split(lens, first, 0.3);
    const s = split.geometry.subpaths[0];
    expect(s.nodes).toHaveLength(3);
    expect(s.nodes[1].in).toBeDefined();
    expect(s.nodes[1].out).toBeDefined();
    // Points along the two halves lie on the original curve (shifted back).
    const original = segmentAt(lens.subpaths[0], 0).curve!;
    const halves = [segmentAt(s, 0).curve!, segmentAt(s, 1).curve!];
    for (const [half, lo, hi] of [
      [halves[0], 0, 0.3],
      [halves[1], 0.3, 1],
    ] as const) {
      for (const u of [0, 0.25, 0.5, 0.75, 1]) {
        const p = cubicAt(half, u);
        const q = cubicAt(original, lo + (hi - lo) * u);
        expect(p.x + split.shift.x).toBeCloseTo(q.x, 9);
        expect(p.y + split.shift.y).toBeCloseTo(q.y, 9);
      }
    }
  });

  it("splits the closing segment of a closed path, but there's no segment after an open path's end", () => {
    const v = path.vertices!;
    const g = path.example();
    const split = v.split(g, { subpath: 0, index: 3 }, 0.5);
    const nodes = split.geometry.subpaths[0].nodes;
    expect(nodes).toHaveLength(5);
    // Halfway from (-35,20) back to (0,-30), shifted into the new frame.
    expect(nodes[4].x + split.shift.x).toBeCloseTo(-17.5, 9);
    expect(nodes[4].y + split.shift.y).toBeCloseTo(-5, 9);
    expect(v.split(open, { subpath: 0, index: 1 }, 0.5).geometry).toBe(open);
  });

  it("finds the nearest point on straight and curved segments", () => {
    const v = path.vertices!;
    expect(v.nearest(open, first, { x: 2.5, y: 7 })).toBeCloseTo(0.25, 9);
    expect(v.nearest(open, first, { x: -5, y: 0 })).toBe(0);
    // The lens is symmetric: its top is at t = 0.5.
    expect(v.nearest(lens, first, { x: 0, y: -30 })).toBeCloseTo(0.5, 6);
  });

  it("refuses to remove below the minimum point count, or a missing vertex", () => {
    const v = path.vertices!;
    expect(v.canRemove(open, first)).toBe(false);
    const result = v.remove(open, first);
    expect(result.geometry).toBe(open);
    expect(result.shift).toEqual({ x: 0, y: 0 });
    expect(v.canRemove(path.example(), first)).toBe(true);
    expect(v.canRemove(path.example(), { subpath: 1, index: 0 })).toBe(false);
    expect(v.move(open, { subpath: 0, index: 9 }, "anchor", { x: 1, y: 1 }).geometry).toBe(open);
  });

  it("applying the shift with shiftOrigin keeps every vertex where it was on screen", () => {
    const v = path.vertices!;
    const g = path.example();
    const t = { x: 120, y: 80, rotation: 35, scaleX: 2, scaleY: 0.5 };
    const edit = v.move(g, { subpath: 0, index: 1 }, "anchor", { x: 90, y: 60 });
    const after = shiftOrigin(t, edit.shift);
    const before = g.subpaths[0].nodes.map((p, i) => (i === 1 ? { x: 90, y: 60 } : p));
    const worldBefore = before.map((p) => apply(fromTransform(t), p));
    const worldAfter = edit.geometry.subpaths[0].nodes.map((p) => apply(fromTransform(after), p));
    worldAfter.forEach((p, i) => {
      expect(p.x).toBeCloseTo(worldBefore[i].x, 9);
      expect(p.y).toBeCloseTo(worldBefore[i].y, 9);
    });
  });

  describe("curves: smooth points, linked handles and bending", () => {
    const v = path.vertices!;
    /** A diamond around (0,0), all corners. */
    const diamond: PathGeometry = {
      subpaths: [
        straight(
          [
            [0, -10],
            [10, 0],
            [0, 10],
            [-10, 0],
          ],
          true,
        ),
      ],
      fillRule: "nonzero",
    };
    const right = { subpath: 0, index: 1 };
    const third = Math.sqrt(200) / 3;

    it("pathFromPoints keeps handles, dropping those at an open path's ends", () => {
      const nodes = [
        { x: 0, y: 0, in: { x: -5, y: 0 }, out: { x: 5, y: 0 } },
        { x: 20, y: 0, in: { x: 15, y: 5 }, out: { x: 25, y: -5 } },
      ];
      const opened = pathFromPoints(nodes, false).geometry.subpaths[0].nodes;
      expect(opened[0].in).toBeUndefined();
      expect(opened[1].out).toBeUndefined();
      expect([opened[0].out!.x - opened[0].x, opened[0].out!.y - opened[0].y]).toEqual([5, 0]);
      expect([opened[1].in!.x - opened[1].x, opened[1].in!.y - opened[1].y]).toEqual([-5, 5]);
      const closed = pathFromPoints([...nodes, { x: 10, y: 20 }], true).geometry.subpaths[0];
      expect(closed.nodes[0].in).toBeDefined();
      expect(closed.nodes[1].out).toBeDefined();
    });

    it("a smooth point gets handles across its corner, a third of the way to each neighbour", () => {
      const smooth = v.setSmooth(diamond, right, true);
      expect(smooth.shift).toEqual({ x: 0, y: 0 });
      const n = smooth.geometry.subpaths[0].nodes[1];
      expect(n.in!.x).toBeCloseTo(10, 9);
      expect(n.in!.y).toBeCloseTo(-third, 9);
      expect(n.out!.x).toBeCloseTo(10, 9);
      expect(n.out!.y).toBeCloseTo(third, 9);
      expect(isSmooth(n)).toBe(true);
      expect(path.toElement(smooth.geometry).attrs.d).toContain("C");
      // Already smooth: unchanged.
      expect(v.setSmooth(smooth.geometry, right, true).geometry).toBe(smooth.geometry);
    });

    it("making a smooth point a corner again restores the straight segments", () => {
      const smooth = v.setSmooth(diamond, right, true).geometry;
      const corner = v.setSmooth(smooth, right, false);
      expect(corner.geometry).toEqual(diamond);
      expect(path.toElement(corner.geometry).attrs.d).toBe(path.toElement(diamond).attrs.d);
      expect(v.setSmooth(diamond, right, false).geometry).toBe(diamond);
      expect(v.setSmooth(diamond, { subpath: 0, index: 9 }, true).geometry).toBe(diamond);
    });

    it("smooths open ends along their one segment, and points with both neighbours the same way", () => {
      const end = v.setSmooth(open, first, true).geometry.subpaths[0].nodes[0];
      expect(end.in).toBeUndefined();
      expect(end.out!.x - end.x).toBeCloseTo(10 / 3, 9);
      expect(end.out!.y - end.y).toBeCloseTo(0, 9);
      const back: PathGeometry = {
        subpaths: [
          straight(
            [
              [0, 0],
              [10, 0],
              [0, 0],
            ],
            false,
          ),
        ],
        fillRule: "nonzero",
      };
      const tip = v.setSmooth(back, right, true).geometry.subpaths[0].nodes[1];
      expect(isSmooth(tip)).toBe(true);
    });

    it("a linked handle turns its partner to stay opposite, keeping the partner's length", () => {
      const smooth = v.setSmooth(diamond, right, true).geometry;
      const turned = v.move(smooth, right, "out", { x: 15, y: 5 }, true).geometry;
      const n = turned.subpaths[0].nodes[1];
      expect(isSmooth(n)).toBe(true);
      expect(Math.hypot(n.in!.x - n.x, n.in!.y - n.y)).toBeCloseTo(third, 9);
      expect(n.in!.x - n.x).toBeCloseTo(-third / Math.SQRT2, 9);
      // Not linked: the other handle stays put.
      const alone = v.move(smooth, right, "out", { x: 15, y: 5 }).geometry.subpaths[0].nodes[1];
      expect(alone.in!.x - alone.x).toBeCloseTo(0, 9);
      expect(isSmooth(alone)).toBe(false);
    });

    it("bending a segment moves the grabbed spot by the pointer's offset", () => {
      const wide: PathGeometry = {
        subpaths: [
          straight(
            [
              [0, 0],
              [30, 0],
            ],
            false,
          ),
        ],
        fillRule: "nonzero",
      };
      const bent = v.bend(wide, first, 0.5, { x: 0, y: -6 });
      const s = bent.geometry.subpaths[0];
      const mid = cubicAt(segmentAt(s, 0).curve!, 0.5);
      expect(mid.x + bent.shift.x).toBeCloseTo(15, 9);
      expect(mid.y + bent.shift.y).toBeCloseTo(-6, 9);
      expect(s.nodes[0].out!.y - s.nodes[0].y).toBeCloseTo(-8, 9);
      expect(s.nodes[1].in!.y - s.nodes[1].y).toBeCloseTo(-8, 9);
      // Grabbed near an end, it bends as if grabbed a fifth of the way along.
      const near = v.bend(wide, first, 0.01, { x: 0, y: -6 }).geometry.subpaths[0];
      expect(near.nodes[0].out!.y - near.nodes[0].y).toBeCloseTo(-6 / 0.48, 9);
      // A smooth end point stays smooth.
      const smooth = v.setSmooth(diamond, right, true).geometry;
      for (const index of [0, 1]) {
        const bentSmooth = v.bend(smooth, { subpath: 0, index }, 0.5, { x: 3, y: 4 }).geometry;
        expect(isSmooth(bentSmooth.subpaths[0].nodes[1]), `segment ${index}`).toBe(true);
      }
      // No segment after an open path's last point.
      expect(v.bend(wide, { subpath: 0, index: 1 }, 0.5, { x: 0, y: 1 }).geometry).toBe(wide);
    });
  });

  it("paths with no closed piece default to no fill; others keep the default", () => {
    expect(path.defaultStyle?.(open)).toEqual({ fill: "none" });
    expect(path.defaultStyle?.(path.example())).toEqual({});
  });

  it("resize stretches anchors and handles, and keeps a degenerate axis at 0", () => {
    const vertical: PathGeometry = {
      subpaths: [
        straight(
          [
            [5, -10],
            [5, 10],
          ],
          false,
        ),
      ],
      fillRule: "nonzero",
    };
    expect(path.resize(vertical, 50, 40).subpaths[0].nodes).toEqual([
      { x: 0, y: -20 },
      { x: 0, y: 20 },
    ]);
    const wide = path.bounds(path.resize(lens, 80, 30));
    expect(wide.x).toBeCloseTo(-40, 9);
    expect(wide.y).toBeCloseTo(-15, 9);
    expect(wide.width).toBeCloseTo(80, 9);
    expect(wide.height).toBeCloseTo(30, 9);
  });
});

describe("text", () => {
  /** A measurer with round numbers: per unit of font size, 0.5 wide per character, ascent 0.8, descent 0.2. */
  const measure = () =>
    setTextMeasurer(({ content, fontSize }) => ({
      width: content.length * 0.5 * fontSize,
      ascent: 0.8 * fontSize,
      descent: 0.2 * fontSize,
    }));
  afterEach(() => setTextMeasurer(null));
  const font: Omit<TextGeometry, "width" | "ascent" | "descent"> = {
    content: "Hello",
    fontSize: 20,
    fontFamily: "sans-serif",
    fontWeight: "normal",
    anchor: "start",
  };
  /** "Hello" at 20, measured with `measure`: 50 × 20. */
  const hello = (): TextGeometry => {
    measure();
    return measureText(font);
  };
  /** Edited as the Inspector does: the change, then measured again. */
  const edit = (g: TextGeometry, patch: Partial<TextGeometry>) => text.refresh!({ ...g, ...patch });

  it("is as big as the measured text, with the baseline placed to center it", () => {
    const g = hello();
    expect(g).toMatchObject({ width: 50, ascent: 16, descent: 4 });
    expect(text.bounds(g)).toEqual({ x: -25, y: -10, width: 50, height: 20 });
    // Baseline at ascent − height / 2 = 16 − 10.
    expect(text.toElement(g).attrs).toMatchObject({ x: -25, y: 6 });
    expect(text.toElement({ ...g, anchor: "middle" }).attrs).toMatchObject({ x: 0 });
    expect(text.toElement({ ...g, anchor: "end" }).attrs).toMatchObject({ x: 25 });
    expect(text.toElement(g).text).toBe("Hello");
  });

  it("is drawn from its stored size, so it stays put wherever the fonts measure differently", () => {
    const g = hello();
    // Another browser (here, the estimate) measures differently: nothing moves.
    setTextMeasurer(null);
    expect(text.bounds(g)).toEqual({ x: -25, y: -10, width: 50, height: 20 });
    expect(text.toElement(g).attrs).toMatchObject({ x: -25, y: 6 });
    // Until it's edited, when it's measured again.
    expect(edit(g, { content: "Hi" }).width).toBe(estimateText({ ...font, content: "Hi" }).width);
  });

  it("resizes and drags out by font size, keeping its proportions", () => {
    const g = hello();
    expect(text.resize(g, 100, 1000)).toMatchObject({ fontSize: 40, width: 100 });
    expect(text.resize(g, 1000, 10).fontSize).toBe(10);
    // "Text" is 2 × 4 = 80 wide at size 40.
    expect(text.fromDrag!(-100, 40, { shift: false })).toMatchObject({ fontSize: 40, width: 80 });
  });

  it("sizes a flat drag by its width, and a tiny one at the default size", () => {
    measure();
    // Snapped to one grid row: no height at all.
    expect(text.fromDrag!(200, 0, { shift: false }).fontSize).toBe(100);
    expect(text.fromDrag!(160, 3, { shift: false }).fontSize).toBe(80);
    expect(text.fromDrag!(10, 0, { shift: false }).fontSize).toBe(32);
    expect(text.fromDrag!(0, 0, { shift: false }).fontSize).toBe(32);
  });

  it("keeps its anchored end and its baseline still when an Inspector edit changes its size", () => {
    const g = hello();
    const longer = (h: TextGeometry) => edit(h, { content: "Hello there" }); // 60 wider
    expect(text.editShift!(g, longer(g))).toEqual({ x: 30, y: 0 });
    const end: TextGeometry = { ...g, anchor: "end" };
    expect(text.editShift!(end, longer(end))).toEqual({ x: -30, y: 0 });
    const middle: TextGeometry = { ...g, anchor: "middle" };
    expect(text.editShift!(middle, longer(middle))).toEqual({ x: 0, y: 0 });
    // Twice the size: the left end and the baseline stay (both were 25 and 6 from the center).
    expect(text.editShift!(g, edit(g, { fontSize: 40 }))).toEqual({ x: 25, y: -6 });
    // Changing only the anchor moves nothing.
    expect(text.editShift!(g, edit(g, { anchor: "end" }))).toEqual({ x: 0, y: 0 });
  });

  it("estimates a size without a browser, collapsing only the spaces SVG collapses", () => {
    const width = (content: string, f: Partial<TextFont> = {}) =>
      estimateText({ ...font, ...f, content }).width;
    expect(width("  a \t  b ")).toBe(width("a b"));
    expect(width("a b")).toBeGreaterThan(0);
    expect(width("a b", { fontWeight: "bold" })).toBeGreaterThan(width("a b"));
    // A non-breaking space is drawn, not collapsed.
    expect(width("a\u00a0\u00a0b")).toBeGreaterThan(width("a b"));
  });

  it("refuses content that is empty, more than one line, or not something XML can hold", () => {
    const g = text.example();
    const ok = (content: string) => text.schema.safeParse({ ...g, content }).success;
    expect(ok("a\tb")).toBe(true);
    expect(ok("\u00a0")).toBe(true); // a non-breaking space shows
    expect(ok("😀 ok")).toBe(true);
    for (const bad of [
      "",
      " \t ",
      "a\nb",
      "a\rb",
      "a\u000cb",
      "a\u0000b",
      "a\u000bb",
      "\ud800x",
      "x\udc00",
      "\uffff",
    ]) {
      expect(ok(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});
