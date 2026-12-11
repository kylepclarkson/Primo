import { fromPoints, union, type Rect } from "./bbox";
import { cubicBounds, type Cubic } from "./bezier";
import { round3 } from "./num";
import type { Vec2 } from "./vec";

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
