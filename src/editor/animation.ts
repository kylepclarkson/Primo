/**
 * Animation commands the timeline and the Inspector share. Each one is a
 * single undo step.
 */
import { applyPreset, getPreset, type PresetTarget } from "@/core/animation/presets";
import { authoringOffsetAtTime, effectiveLength, nodeValueAtOffset } from "@/core/animation/sample";
import { staggerDelays, type StaggerOptions } from "@/core/animation/stagger";
import { keyframeAt, removeKeyframe, setValueAt } from "@/core/animation/tracks";
import type { AnimationTiming, AnimProp } from "@/core/animation/types";
import { newNodeId, type IdGenerator } from "@/core/model/ids";
import { updateNode } from "@/core/model/tree";
import type { NodeId, SceneNode } from "@/core/model/types";
import { shapes } from "@/core/shapes";
import type { EditorStores } from "@/store/editor-stores";
import type { KeyframeRef } from "@/store/ui-store";

/** What the presets need to know about a node. */
export const presetTarget = (node: SceneNode): PresetTarget => ({
  kind: node.kind,
  supportsDraw: node.kind === "shape" && shapes.get(node.shape).supportsDraw,
});

/**
 * Add a keyframe for `prop` at the playhead's offset, holding the value the
 * animation already has at that offset, so adding one never changes the
 * animation. Near a cycle boundary the key snaps to it, and the end of a loop
 * gives a 100% key rather than a 0% one (see `authoringOffsetAtTime`). Right
 * at a loop boundary the canvas shows the next cycle's first frame, so the
 * new 100% key's value can differ from the frame on screen. If a keyframe is
 * already at that spot, it is selected instead. Returns its id.
 */
export function addKeyframeAtPlayhead(
  { documents, ui, playback }: EditorStores,
  nodeId: NodeId,
  prop: AnimProp,
  newId: IdGenerator = newNodeId,
): string | null {
  const node = documents.getState().doc.nodes[nodeId];
  if (!node) return null;
  const time = playback.getState().time;
  const offset = authoringOffsetAtTime(node.animation.timing, time);
  const existing = keyframeAt(node.animation, prop, offset);
  if (existing) {
    // Leave it as it is (it may be half of an instant jump): just select it.
    ui.getState().selectKeyframe({ nodeId, prop, id: existing.id });
    return existing.id;
  }
  const value = nodeValueAtOffset(node, prop, offset);
  const result = setValueAt(node.animation, prop, offset, value, newId());
  documents.getState().apply((doc) => updateNode(doc, nodeId, { animation: result.animation }));
  ui.getState().selectKeyframe({ nodeId, prop, id: result.id });
  return result.id;
}

export function deleteKeyframe({ documents, ui }: EditorStores, ref: KeyframeRef): void {
  documents.getState().apply((doc) => {
    const node = doc.nodes[ref.nodeId];
    if (!node) return doc;
    return updateNode(doc, ref.nodeId, {
      animation: removeKeyframe(node.animation, ref.prop, ref.id),
    });
  });
  const selected = ui.getState().keyframe;
  if (selected?.id === ref.id) ui.getState().selectKeyframe(null);
}

/** Apply a preset to a node. Its tracks replace the node's tracks for the same properties. */
export function applyPresetTo(
  { documents, ui }: EditorStores,
  nodeId: NodeId,
  presetId: string,
  newId: IdGenerator = newNodeId,
): void {
  const preset = getPreset(presetId);
  documents.getState().apply((doc) => {
    const node = doc.nodes[nodeId];
    if (!node) return doc;
    return updateNode(doc, nodeId, {
      animation: applyPreset(node.animation, preset, presetTarget(node), newId),
    });
  });
  ui.getState().selectKeyframe(null);
}

/** Change part of a node's timing (its delay or duration, say). */
export function setTiming(
  { documents }: Pick<EditorStores, "documents">,
  nodeId: NodeId,
  patch: Partial<AnimationTiming>,
): void {
  documents.getState().apply((doc) => {
    const node = doc.nodes[nodeId];
    if (!node) return doc;
    const timing = { ...node.animation.timing, ...patch };
    return updateNode(doc, nodeId, { animation: { ...node.animation, timing } });
  });
}

/** True if the node has at least one keyframe. */
export const isAnimated = (node: SceneNode): boolean =>
  node.animation.tracks.some((t) => t.keyframes.length > 0);

/** The selected layers that are animated, in selection order: what Stagger works on. */
export function staggerTargets({ documents, ui }: EditorStores): NodeId[] {
  const { nodes } = documents.getState().doc;
  return ui.getState().selection.filter((id) => nodes[id] && isAnimated(nodes[id]));
}

/** Start the selected animated layers one after another (see `staggerDelays`). */
export function staggerLayers(stores: EditorStores, options: StaggerOptions): void {
  const ids = staggerTargets(stores);
  stores.documents.getState().apply((doc) => staggerDelays(doc, ids, options));
}

/** Space: play from the playhead (or from the start, if it's at the end), or pause. */
export function togglePlay({ documents, ui, playback }: EditorStores): void {
  const state = playback.getState();
  if (state.playing) {
    state.setPlaying(false);
    return;
  }
  const length = effectiveLength(documents.getState().doc, state.lengthOverride);
  if (state.time >= length) state.setTime(0);
  ui.getState().setMode("preview");
  state.setPlaying(true);
}

/** Move the playhead (pausing playback) and show that frame. */
export function scrubTo({ ui, playback }: EditorStores, time: number): void {
  ui.getState().setMode("preview");
  const state = playback.getState();
  if (state.playing) state.setPlaying(false);
  state.setTime(time);
}

/**
 * Go to start (Home): move the playhead to 0 s and show that frame. Playback
 * keeps its state: if it was playing, it carries on from 0 s (the animation
 * clock re-seeks the running animations when the time changes).
 */
export function goToStart({ ui, playback }: EditorStores): void {
  ui.getState().setMode("preview");
  playback.getState().setTime(0);
}
