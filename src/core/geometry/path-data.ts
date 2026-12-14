import { fromPoints, union, type Rect } from "./bbox";
import { cubicBounds, type Cubic } from "./bezier";
import { round3 } from "./num";
import { length, sub, type Vec2 } from "./vec";

/**
 * One anchor of a path, with optional curve handles (absolute positions, in
 * the same frame as the anchor). A segment is a cubic Bézier curve if the
 * anchor at either end has a handle on that side, and a straight line if not.
 */
export interface PathNode extends Vec2 {
  /** Handle controlling the curve that arrives at this anchor. */
  in?: Vec2;
  /** Handle controlling the curve that leaves this anchor. */
  out?: Vec2;
}

/** One continuous piece of a path. A closed subpath also runs from its last anchor back to its first. */
export interface Subpath {
  nodes: PathNode[];
  closed: boolean;
}

/** True if the anchor has a curve handle on either side. */
export const hasHandles = (n: PathNode): boolean => n.in !== undefined || n.out !== undefined;

/** Cosine of the widest angle (about 1°) at which two handles still count as opposite. */
const OPPOSITE_COS = -0.9998;

/**
 * True if the anchor's two handles point in opposite directions (to within
 * about a degree), so the outline runs smoothly through it.
 */
export function isSmooth(n: PathNode): boolean {
  if (!n.in || !n.out) return false;
  const a = sub(n.in, n);
  const b = sub(n.out, n);
  const la = length(a);
  const lb = length(b);
  if (la === 0 || lb === 0) return false;
  return (a.x * b.x + a.y * b.y) / (la * lb) <= OPPOSITE_COS;
}

/** Fewest anchors a subpath may have. */
export const minNodes = (closed: boolean): number => (closed ? 3 : 2);

export const segmentCount = (s: Subpath): number =>
  s.closed ? s.nodes.length : Math.max(0, s.nodes.length - 1);

/** The segment from anchor `i` to the next one: its end anchors, and its curve if it isn't straight. */
export function segmentAt(
  s: Subpath,
  i: number,
): { from: PathNode; to: PathNode; curve: Cubic | null } {
  const from = s.nodes[i];
  const to = s.nodes[(i + 1) % s.nodes.length];
  const curve: Cubic | null = from.out || to.in ? [from, from.out ?? from, to.in ?? to, to] : null;
  return { from, to, curve };
}

/** Tight bounds of the outline (curves included, handles not). */
export function subpathsBounds(subpaths: readonly Subpath[]): Rect {
  const rects: Rect[] = [];
  for (const s of subpaths) {
    rects.push(fromPoints(s.nodes));
    for (let i = 0; i < segmentCount(s); i++) {
      const { curve } = segmentAt(s, i);
      if (curve) rects.push(cubicBounds(curve));
    }
  }
  return union(rects) ?? { x: 0, y: 0, width: 0, height: 0 };
}

/** Apply `f` to every anchor and handle. Exact for affine maps, which keep Bézier curves Bézier. */
export function mapSubpaths(subpaths: readonly Subpath[], f: (p: Vec2) => Vec2): Subpath[] {
  return subpaths.map((s) => ({
    closed: s.closed,
    nodes: s.nodes.map((n) => {
      const out: PathNode = { ...f(n) };
      if (n.in) out.in = f(n.in);
      if (n.out) out.out = f(n.out);
      return out;
    }),
  }));
}

const xy = (p: Vec2) => `${round3(p.x)} ${round3(p.y)}`;

/** SVG path data (`d`), e.g. `M0 -30 L35 30 C40 40 50 40 60 30 Z`. */
export function formatPathData(subpaths: readonly Subpath[]): string {
  const parts: string[] = [];
  for (const s of subpaths) {
    if (s.nodes.length === 0) continue;
    parts.push(`M${xy(s.nodes[0])}`);
    const n = segmentCount(s);
    for (let i = 0; i < n; i++) {
      const { to, curve } = segmentAt(s, i);
      const closing = s.closed && i === n - 1;
      if (curve) parts.push(`C${xy(curve[1])} ${xy(curve[2])} ${xy(to)}`);
      // Z draws a straight closing segment itself.
      else if (!closing) parts.push(`L${xy(to)}`);
    }
    if (s.closed) parts.push("Z");
  }
  return parts.join(" ");
}

/** Path data for segment `i` alone (for hit areas and highlights). */
export function segmentPathData(s: Subpath, i: number): string {
  const { from, to, curve } = segmentAt(s, i);
  return curve
    ? `M${xy(from)} C${xy(curve[1])} ${xy(curve[2])} ${xy(to)}`
    : `M${xy(from)} L${xy(to)}`;
}

export type FillRule = "nonzero" | "evenodd";

/**
 * The filled area of a shape: closed subpaths and the rule that decides which
 * overlapping parts are holes. Shapes give theirs in their own local frame.
 */
export interface Outline {
  subpaths: Subpath[];
  fillRule: FillRule;
}

/** Control-point ratio for a quarter of a circle as one cubic Bézier curve. */
export const KAPPA = 0.5522847498307936;

const samePoint = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;

/**
 * Builds one closed subpath from straight and curved segments. A segment that
 * ends where it starts (no length, no bulge) is skipped, so callers needn't
 * special-case sizes of zero.
 */
export class ClosedSubpathBuilder {
  private nodes: PathNode[];

  constructor(start: Vec2) {
    this.nodes = [{ x: start.x, y: start.y }];
  }

  private get last(): PathNode {
    return this.nodes[this.nodes.length - 1];
  }

  lineTo(p: Vec2): this {
    if (!samePoint(this.last, p)) this.nodes.push({ x: p.x, y: p.y });
    return this;
  }

  curveTo(c1: Vec2, c2: Vec2, p: Vec2): this {
    const from = this.last;
    if (samePoint(from, c1) && samePoint(from, c2) && samePoint(from, p)) return this;
    from.out = { x: c1.x, y: c1.y };
    this.nodes.push({ x: p.x, y: p.y, in: { x: c2.x, y: c2.y } });
    return this;
  }

  /**
   * The closed subpath, or null if it has too few points to enclose anything.
   * A last point on top of the first merges into it.
   */
  close(): Subpath | null {
    const nodes = this.nodes.map((n) => ({ ...n }));
    if (nodes.length > 1 && samePoint(nodes[0], nodes[nodes.length - 1])) {
      const last = nodes.pop()!;
      if (last.in) nodes[0].in = last.in;
    }
    const curved = nodes.some((n) => n.in || n.out);
    // Two anchors can still enclose an area if a curve joins them.
    if (nodes.length < 2 || (nodes.length < minNodes(true) && !curved)) return null;
    return { nodes, closed: true };
  }
}
