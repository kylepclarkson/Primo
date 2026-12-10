import { timingProblems } from "../animation/timing";
import { ANIM_PROPS, GROUP_ANIM_PROPS, type Animation } from "../animation/types";
import { isCssSafeId } from "./ids";
import type { NodeId, PrimoDocument } from "./types";

/**
 * Structural invariants of a document. Returns a list of problems (empty if
 * valid). Geometry is validated separately by each shape's schema.
 *
 * - Ids are CSS-safe and match their key in `nodes`.
 * - Every node appears exactly once, in exactly one ordered list (`root` or
 *   a group's `children`), and its `parent` points at that list's owner.
 * - Every listed id exists (so there are no dangling references or cycles).
 * - Animation tracks: at most one per property, keyframes sorted, offsets in [0, 1],
 *   and groups only animate transform and opacity.
 */
export function validateDocument(doc: PrimoDocument): string[] {
  const problems: string[] = [];
  if (doc.version !== 1) problems.push(`Unsupported version ${String(doc.version)}`);
  if (!isCssSafeId(doc.projectId)) problems.push(`projectId "${doc.projectId}" is not CSS-safe`);

  const seen = new Map<NodeId, NodeId | null>();
  const visit = (list: readonly NodeId[], owner: NodeId | null, path: Set<NodeId>) => {
    for (const id of list) {
      const node = doc.nodes[id];
      if (!node) {
        problems.push(`${label(owner)} lists missing node "${id}"`);
        continue;
      }
      if (path.has(id)) {
        problems.push(`Cycle through "${id}"`);
        continue;
      }
      if (seen.has(id)) {
        problems.push(`Node "${id}" is listed more than once`);
        continue;
      }
      seen.set(id, owner);
      if (node.parent !== owner) {
        problems.push(
          `Node "${id}" has parent ${String(node.parent)} but is listed in ${label(owner)}`,
        );
      }
      if (node.kind === "group") visit(node.children, id, new Set([...path, id]));
    }
  };
  visit(doc.root, null, new Set());

  for (const [key, node] of Object.entries(doc.nodes)) {
    if (node.id !== key) problems.push(`Node stored under "${key}" has id "${node.id}"`);
    if (!isCssSafeId(node.id)) problems.push(`Node id "${node.id}" is not CSS-safe`);
    if (!seen.has(key)) problems.push(`Node "${key}" is not reachable from root`);
    problems.push(
      ...validateAnimation(node.animation, node.kind).map((p) => `Node "${key}": ${p}`),
    );
  }
  return problems;
}

function validateAnimation(animation: Animation, kind: "shape" | "group"): string[] {
  const problems: string[] = timingProblems(animation.timing).map((p) => `timing: ${p}`);
  const props = new Set<string>();
  for (const track of animation.tracks) {
    if (!ANIM_PROPS.includes(track.prop)) problems.push(`unknown property "${track.prop}"`);
    else if (kind === "group" && !GROUP_ANIM_PROPS.includes(track.prop)) {
      problems.push(`groups can't animate "${track.prop}"`);
    }
    if (props.has(track.prop)) problems.push(`more than one "${track.prop}" track`);
    props.add(track.prop);
    track.keyframes.forEach((kf, i) => {
      if (!(kf.offset >= 0 && kf.offset <= 1))
        problems.push(`keyframe offset ${kf.offset} outside [0, 1]`);
      if (i > 0 && kf.offset < track.keyframes[i - 1].offset) {
        problems.push(`"${track.prop}" keyframes are not sorted`);
      }
    });
  }
  return problems;
}

const label = (owner: NodeId | null) => (owner === null ? "root" : `group "${owner}"`);

/** Throws if the document breaks any structural invariant. Used in tests and after imports. */
export function assertDocument(doc: PrimoDocument): void {
  const problems = validateDocument(doc);
  if (problems.length > 0) throw new Error(`Invalid document:\n- ${problems.join("\n- ")}`);
}
