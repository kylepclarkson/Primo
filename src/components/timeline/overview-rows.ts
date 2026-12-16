import { activeEnd } from "@/core/animation/sample";
import type { AnimProp } from "@/core/animation/types";
import { descendants } from "@/core/model/selectors";
import type { NodeId, PrimoDocument, SceneNode } from "@/core/model/types";
import { isAnimated } from "@/editor/animation";
import type { KeyframeRef } from "@/store/ui-store";
import { timeForOffset } from "./lane";

/** Keyframes at one moment of one layer's first iteration, shown as one tick. */
export interface OverviewTick {
  /** Time on the timeline, in ms. */
  time: number;
  /** The layer's name (in a collapsed group, the layer inside it). */
  name: string;
  /** The keyframe a click selects: the first one at this time. */
  keyframe: KeyframeRef;
  /** Every property keyed at this time, in track order. */
  props: AnimProp[];
}

/** One row of the timeline overview. */
export interface OverviewRow {
  id: NodeId;
  /** 0 for top-level nodes. */
  depth: number;
  /** A group with at least one child. */
  hasChildren: boolean;
  /** A collapsed group: its span and ticks then cover everything animated inside it too. */
  collapsed: boolean;
  /** When the animation runs, from its delay to its end, or null if nothing here is animated. */
  span: { start: number; end: number } | null;
  /**
   * The layer's own delay and duration, when its bar can be dragged to change
   * them: an animated layer, not a collapsed group (which stands for several).
   */
  timing: { delay: number; duration: number } | null;
  ticks: OverviewTick[];
}

/**
 * The timeline overview's rows: like the Layers panel (top layer first, in
 * groups unless collapsed), but only animated layers and the groups that
 * hold one. A collapsed group stands for everything animated inside it.
 */
export function overviewRows(doc: PrimoDocument, collapsed: ReadonlySet<NodeId>): OverviewRow[] {
  const rows: OverviewRow[] = [];
  const walk = (ids: readonly NodeId[], depth: number) => {
    for (const id of [...ids].reverse()) {
      const node = doc.nodes[id];
      const inside = node.kind === "group" ? descendants(doc, id).map((d) => doc.nodes[d]) : [];
      const animatedInside = inside.filter(isAnimated);
      if (!isAnimated(node) && animatedInside.length === 0) continue;
      const hasChildren = node.kind === "group" && node.children.length > 0;
      const shut = hasChildren && collapsed.has(id);
      const covered = [node, ...(shut ? animatedInside : [])].filter(isAnimated);
      rows.push({
        id,
        depth,
        hasChildren,
        collapsed: shut,
        span: spanOf(covered),
        timing:
          !shut && isAnimated(node)
            ? { delay: node.animation.timing.delay, duration: node.animation.timing.duration }
            : null,
        ticks: covered.flatMap(ticksOf).sort((a, b) => a.time - b.time),
      });
      if (node.kind === "group" && !shut) walk(node.children, depth + 1);
    }
  };
  walk(doc.root, 0);
  return rows;
}

/** From the earliest start to the latest end of the nodes' animations. */
function spanOf(nodes: readonly SceneNode[]): OverviewRow["span"] {
  if (nodes.length === 0) return null;
  const timings = nodes.map((n) => n.animation.timing);
  return {
    start: Math.max(0, Math.min(...timings.map((t) => t.delay))),
    end: Math.max(...timings.map(activeEnd)),
  };
}

/** A node's keyframes in its first iteration, one tick per distinct time (to the ms). */
function ticksOf(node: SceneNode): OverviewTick[] {
  const byTime = new Map<number, OverviewTick>();
  for (const track of node.animation.tracks) {
    for (const k of track.keyframes) {
      const time = Math.round(timeForOffset(node.animation.timing, k.offset));
      const tick = byTime.get(time);
      if (tick) {
        if (!tick.props.includes(track.prop)) tick.props.push(track.prop);
      } else {
        byTime.set(time, {
          time,
          name: node.name,
          keyframe: { nodeId: node.id, prop: track.prop, id: k.id },
          props: [track.prop],
        });
      }
    }
  }
  return [...byTime.values()];
}
