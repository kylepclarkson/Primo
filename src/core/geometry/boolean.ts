/**
 * Boolean operations on outlines (union, subtract, intersect, exclude).
 *
 * The clipping itself is done by polybool on straight lines, which is its
 * robust mode (its curve mode is experimental and gets some overlaps wrong).
 * Curves are flattened first, but every flat edge remembers which curve it
 * came from and where on it. Afterwards, each run of result edges that
 * follows one source curve becomes a single cubic again, cut exactly from
 * the original curve, so a circle stays a few smooth curves rather than
 * hundreds of points. Only the points where outlines cross are approximate,
 * by at most the flattening tolerance.
 */
import { PolyBool, type CombinedSegments, type Polygon, type Segments } from "@velipso/polybool";
import { cubicAt, splitCubic, subCubic, type Cubic } from "./bezier";
import { fromPoints } from "./bbox";
import { segmentAt, segmentCount, type Outline, type PathNode, type Subpath } from "./path-data";
import type { Vec2 } from "./vec";

export type BooleanOp = "union" | "subtract" | "intersect" | "exclude";

export const BOOLEAN_OPS: readonly BooleanOp[] = ["union", "subtract", "intersect", "exclude"];

export interface BooleanOptions {
  /** Most a flattened curve may stray from the real one. Default 0.01 (units of the outlines). */
  tolerance?: number;
}

const DEFAULT_TOLERANCE = 0.01;
/** Most flat edges one curve is split into. */
const MAX_PIECES = 1024;

/** One segment of a source outline: a curve, or a straight line (`curve` null). */
interface Source {
  curve: Cubic | null;
}

/** A flattened edge, from `a` to `b`, covering parameters `t0`…`t1` of its source. */
interface FlatEdge {
  a: Vec2;
  b: Vec2;
  source: Source;
  t0: number;
  t1: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** A result edge, matched back to its source: parameters `from`…`to` on it. */
interface Traced {
  source: Source | null;
  from: number;
  to: number;
}

type Ring = Vec2[];

/**
 * Combine outlines, given bottom to top:
 * - **union:** everything any of them covers;
 * - **subtract:** the first (bottom) one, minus all the others;
 * - **intersect:** only where all of them overlap;
 * - **exclude:** where an odd number of them overlap.
 *
 * Returns closed subpaths to fill with the even-odd rule (or nonzero: outer
 * edges and holes wind in opposite directions). Empty if nothing is left.
 */
export function combineOutlines(
  op: BooleanOp,
  outlines: readonly Outline[],
  options: BooleanOptions = {},
): Subpath[] {
  if (outlines.length === 0) return [];
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE;
  const edges: FlatEdge[] = [];
  const polygons = outlines.map((o) => toPolygon(o, tolerance, edges));
  const extent = extentOf(edges);
  if (extent === 0) return [];

  const pb = new PolyBool();
  /** Combine the polygons one by one, keeping what `select` picks each time. */
  const fold = (list: Polygon[], select: (both: CombinedSegments) => Segments) =>
    list.slice(1).reduce((acc, p) => select(pb.combine(acc, pb.segments(p))), pb.segments(list[0]));
  const union = (both: CombinedSegments) => pb.selectUnion(both);

  let result: Segments;
  if (op === "subtract") {
    const [base, ...rest] = polygons;
    result =
      rest.length === 0
        ? pb.segments(base)
        : pb.selectDifference(pb.combine(pb.segments(base), fold(rest, union)));
  } else if (op === "intersect") {
    result = fold(polygons, (both) => pb.selectIntersect(both));
  } else if (op === "exclude") {
    result = fold(polygons, (both) => pb.selectXor(both));
  } else {
    result = fold(polygons, union);
  }

  const rings = pb
    .polygon(result)
    .regions.map((r) => r.map((p) => ({ x: p[0], y: p[1] })))
    // A sliver thinner than the tolerance is rounding noise, not a piece.
    .filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > extent * tolerance * 1e-3);

  const index = new EdgeIndex(edges, extent);
  return rings.map((r) => rebuild(r, index)).filter((s): s is Subpath => s !== null);
}

// ---------------------------------------------------------------------------
// Flattening

/** How many straight pieces keep `c` within `tolerance` of the real curve. */
function piecesFor(c: Cubic, tolerance: number): number {
  const [p0, p1, p2, p3] = c;
  // The flattening error is at most M / (8 n²), where M bounds the second
  // derivative: 6 × the largest second difference of the control points.
  const dd = Math.max(
    Math.hypot(p0.x - 2 * p1.x + p2.x, p0.y - 2 * p1.y + p2.y),
    Math.hypot(p1.x - 2 * p2.x + p3.x, p1.y - 2 * p2.y + p3.y),
  );
  const n = Math.ceil(Math.sqrt((6 * dd) / (8 * tolerance)));
  return Math.max(1, Math.min(MAX_PIECES, n));
}

function pushEdge(edges: FlatEdge[], a: Vec2, b: Vec2, source: Source, t0: number, t1: number) {
  if (a.x === b.x && a.y === b.y) return;
  edges.push({
    a,
    b,
    source,
    t0,
    t1,
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxY: Math.max(a.y, b.y),
  });
}

/** A closed subpath as a ring of points, recording each flat edge's source in `edges`. */
function flatten(s: Subpath, tolerance: number, edges: FlatEdge[]): Ring {
  const ring: Ring = [];
  for (let i = 0; i < segmentCount(s); i++) {
    const { from, to, curve } = segmentAt(s, i);
    const source: Source = { curve };
    if (!curve) {
      ring.push({ x: from.x, y: from.y });
      pushEdge(edges, from, to, source, 0, 1);
      continue;
    }
    const n = piecesFor(curve, tolerance);
    let prev: Vec2 = { x: from.x, y: from.y };
    for (let k = 1; k <= n; k++) {
      ring.push(prev);
      const t = k / n;
      // End exactly on the next anchor, so neighbouring segments meet.
      const next = k === n ? { x: to.x, y: to.y } : cubicAt(curve, t);
      pushEdge(edges, prev, next, source, (k - 1) / n, t);
      prev = next;
    }
  }
  return ring;
}

/** Twice the signed area (shoelace); positive when the ring turns from +x towards +y. */
function signedArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    sum += p.x * q.y - q.x * p.y;
  }
  return sum;
}

/** True if `p` is inside `ring` (even-odd). */
function insideRing(ring: Ring, p: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * An outline as a polybool polygon. polybool fills its regions with the
 * even-odd rule, which is the outline's own rule for "evenodd". For
 * "nonzero", each ring is kept only if the winding number changes between
 * zero and non-zero across it, found from the rings it sits inside and their
 * directions. That is exact unless rings cross each other.
 */
function toPolygon(o: Outline, tolerance: number, edges: FlatEdge[]): Polygon {
  const rings = o.subpaths
    .filter((s) => s.closed)
    .map((s) => flatten(s, tolerance, edges))
    .filter((r) => r.length >= 2);
  const kept =
    o.fillRule === "evenodd" || rings.length < 2
      ? rings
      : rings.filter((ring, i) => {
          const dir = Math.sign(signedArea(ring));
          const others = rings.filter((_, j) => j !== i);
          const p = probePoint(ring, others);
          const outside = others.reduce(
            (w, other) => (insideRing(other, p) ? w + Math.sign(signedArea(other)) : w),
            0,
          );
          return (outside !== 0) !== (outside + dir !== 0);
        });
  return { regions: kept.map((r) => r.map((p) => [p.x, p.y])), inverted: false };
}

/** Distance from `p` to segment `a`→`b`. */
function distanceToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}

/**
 * A point on `ring` that isn't on any of the `others`: one of its points or
 * edge midpoints. Where rings touch, testing a shared point would make
 * "is this ring inside that one?" a coin toss.
 */
function probePoint(ring: Ring, others: readonly Ring[]): Vec2 {
  const bb = fromPoints(ring);
  const eps = Math.max(bb.width, bb.height) * 1e-9;
  const clear = (p: Vec2) =>
    others.every((o) => o.every((a, k) => distanceToSegment(p, a, o[(k + 1) % o.length]) > eps));
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    if (clear(a)) return a;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (clear(mid)) return mid;
  }
  return ring[0];
}

function extentOf(edges: readonly FlatEdge[]): number {
  if (edges.length === 0) return 0;
  const bb = fromPoints(edges.flatMap((e) => [e.a, e.b]));
  return Math.max(bb.width, bb.height);
}

// ---------------------------------------------------------------------------
// Tracing result edges back to their sources

/** Finds the flat edges a point lies on. A uniform grid keeps it fast for big outlines. */
class EdgeIndex {
  private readonly cells = new Map<string, FlatEdge[]>();
  private readonly size: number;
  private readonly eps: number;

  constructor(edges: readonly FlatEdge[], extent: number) {
    this.eps = extent * 1e-7;
    this.size = extent / Math.max(1, Math.ceil(Math.sqrt(edges.length)));
    for (const e of edges) {
      for (let x = this.cell(e.minX - this.eps); x <= this.cell(e.maxX + this.eps); x++) {
        for (let y = this.cell(e.minY - this.eps); y <= this.cell(e.maxY + this.eps); y++) {
          const key = `${x},${y}`;
          const list = this.cells.get(key);
          if (list) list.push(e);
          else this.cells.set(key, [e]);
        }
      }
    }
  }

  private cell(v: number): number {
    return Math.floor(v / this.size);
  }

  /** Edges that both `p` and `q` lie on. */
  containing(p: Vec2, q: Vec2): FlatEdge[] {
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const list = this.cells.get(`${this.cell(mid.x)},${this.cell(mid.y)}`) ?? [];
    return list.filter((e) => this.on(e, p) && this.on(e, q));
  }

  /** True if `p` lies on `e`, within `eps`. */
  private on(e: FlatEdge, p: Vec2): boolean {
    const { eps } = this;
    if (p.x < e.minX - eps || p.x > e.maxX + eps || p.y < e.minY - eps || p.y > e.maxY + eps) {
      return false;
    }
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const len = Math.hypot(dx, dy);
    return Math.abs((p.x - e.a.x) * dy - (p.y - e.a.y) * dx) / len <= eps;
  }
}

/** Where `p` falls on `e`, as a parameter of `e`'s source. */
function paramOn(e: FlatEdge, p: Vec2): number {
  const dx = e.b.x - e.a.x;
  const dy = e.b.y - e.a.y;
  const u = ((p.x - e.a.x) * dx + (p.y - e.a.y) * dy) / (dx * dx + dy * dy);
  const clamped = Math.min(1, Math.max(0, u));
  return e.t0 + (e.t1 - e.t0) * clamped;
}

/**
 * Trace each result edge to a source edge. Where two sources share an edge
 * (outlines touching along a line), the previous edge's source is preferred,
 * so a run along one curve isn't broken up.
 */
function trace(ring: Ring, index: EdgeIndex): Traced[] {
  const traced: Traced[] = [];
  let prev: Source | null = null;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const candidates = index.containing(p, q);
    const e = candidates.find((c) => c.source === prev) ?? candidates[0];
    if (!e) {
      traced.push({ source: null, from: 0, to: 0 });
      prev = null;
      continue;
    }
    traced.push({ source: e.source, from: paramOn(e, p), to: paramOn(e, q) });
    prev = e.source;
  }
  return traced;
}

/** True if edge `b` continues edge `a` along the same curve, in the same direction. */
const continues = (a: Traced, b: Traced): boolean =>
  a.source !== null &&
  a.source === b.source &&
  a.source.curve !== null &&
  Math.sign(a.to - a.from) === Math.sign(b.to - b.from);

/** One ring of the result as a closed subpath, with its curves restored. */
function rebuild(ring: Ring, index: EdgeIndex): Subpath | null {
  const traced = trace(ring, index);
  const n = ring.length;
  // Start at the beginning of a run, so no run wraps past the end of the list.
  const start = Math.max(
    0,
    traced.findIndex((t, i) => !continues(traced[(i - 1 + n) % n], t)),
  );
  const at = (i: number) => (start + i) % n;

  // Each run of edges becomes one segment, starting at a new anchor: a curve
  // cut from its source, or a line. A curve's second handle belongs to the
  // anchor it arrives at, which is the next one (or, for the last, the first).
  const nodes: PathNode[] = [];
  let arriving: Vec2 | undefined;
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && continues(traced[at(j - 1)], traced[at(j)])) j++;
    const first = traced[at(i)];
    const last = traced[at(j - 1)];
    const node: PathNode = { x: ring[at(i)].x, y: ring[at(i)].y };
    if (arriving) node.in = arriving;
    arriving = undefined;
    const curve = first.source?.curve;
    if (curve && first.from !== last.to) {
      const [, c1, c2] = subCubic(curve, first.from, last.to);
      node.out = c1;
      arriving = c2;
    }
    nodes.push(node);
    i = j;
  }
  if (arriving) nodes[0].in = arriving;
  return closedSubpath(nodes);
}

/**
 * A closed subpath from `nodes`. A closed subpath needs 3 anchors: a ring of
 * two curves (the lens where two circles overlap) gets its first curve split
 * in half. Two anchors joined by straight lines enclose nothing.
 */
function closedSubpath(nodes: PathNode[]): Subpath | null {
  if (nodes.length >= 3) return { nodes, closed: true };
  if (nodes.length < 2) return null;
  const [a, b] = nodes;
  if (!a.out && !b.in) {
    if (!b.out && !a.in) return null;
    // Only the second segment is curved: start the ring there instead.
    return closedSubpath([b, a]);
  }
  const curve: Cubic = [a, a.out ?? a, b.in ?? b, b];
  const [[, c1, c2, m], [, d1, d2]] = splitCubic(curve, 0.5);
  const mid: PathNode = { x: m.x, y: m.y, in: c2, out: d1 };
  const first: PathNode = { x: a.x, y: a.y, out: c1 };
  if (a.in) first.in = a.in;
  const second: PathNode = { x: b.x, y: b.y, in: d2 };
  if (b.out) second.out = b.out;
  return { nodes: [first, mid, second], closed: true };
}
