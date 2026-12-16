import { updateNode } from "../model/tree";
import type { NodeId, PrimoDocument } from "../model/types";
import { activeEnd, MAX_TIMELINE_LENGTH } from "./sample";

/** Which layer starts first when staggering. */
export type StaggerOrder = "layers" | "selection";

export interface StaggerOptions {
  /** Time between one layer's start and the next one's, in ms (≥ 0). */
  step: number;
  /** "layers": the top layer first, as the Layers panel lists them. "selection": in the order given. */
  order: StaggerOrder;
  /** Start each layer when the one before it ends, instead of `step` after it starts. */
  afterPrevious?: boolean;
}

/** Every node, top layer first, each group before its children (the Layers panel's order). */
function layerOrder(doc: PrimoDocument): NodeId[] {
  const out: NodeId[] = [];
  const walk = (ids: readonly NodeId[]) => {
    for (const id of [...ids].reverse()) {
      out.push(id);
      const node = doc.nodes[id];
      if (node.kind === "group") walk(node.children);
    }
  };
  walk(doc.root);
  return out;
}

/** The ids in the order the layers start in: `ids` as given, or top layer first. */
export function staggerOrder(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  order: StaggerOrder,
): NodeId[] {
  const unique = [...new Set(ids)].filter((id) => id in doc.nodes);
  if (order === "selection") return unique;
  const chosen = new Set(unique);
  return layerOrder(doc).filter((id) => chosen.has(id));
}

/**
 * Start the layers one after another. The first starts at the earliest delay
 * among them; each next one `step` ms after the one before, or, with
 * `afterPrevious`, when the one before ends (its `activeEnd`). Only delays
 * change. Delays are kept within the timeline's limit.
 */
export function staggerDelays(
  doc: PrimoDocument,
  ids: readonly NodeId[],
  options: StaggerOptions,
): PrimoDocument {
  const ordered = staggerOrder(doc, ids, options.order);
  if (ordered.length === 0) return doc;
  const step = Math.max(0, options.step);
  const clamp = (t: number) => Math.min(MAX_TIMELINE_LENGTH, Math.max(0, Math.round(t)));
  let delay = clamp(Math.min(...ordered.map((id) => doc.nodes[id].animation.timing.delay)));
  let next = doc;
  for (const id of ordered) {
    const animation = next.nodes[id].animation;
    const timing = { ...animation.timing, delay };
    if (timing.delay !== animation.timing.delay) {
      next = updateNode(next, id, { animation: { ...animation, timing } });
    }
    delay = clamp(options.afterPrevious ? activeEnd(timing) : delay + step);
  }
  return next;
}
