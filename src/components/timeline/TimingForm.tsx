"use client";

import { MAX_TIMELINE_LENGTH } from "@/core/animation/sample";
import type { AnimationTiming } from "@/core/animation/types";
import { updateNode } from "@/core/model/tree";
import type { SceneNode } from "@/core/model/types";
import { useEditorStores } from "@/store/react";
import { CheckboxField, NumberField, Section, SelectField } from "../panels/fields";
import { EasingEditor } from "./EasingEditor";

/** Longest duration or delay, in ms (the timeline's own limit). */
export const TIMING_MAX = MAX_TIMELINE_LENGTH;
/** Most iterations a finite animation can have. */
export const ITERATIONS_MAX = 1000;

const DIRECTIONS: { value: AnimationTiming["direction"]; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "reverse", label: "Reverse" },
  { value: "alternate", label: "Alternate" },
  { value: "alternate-reverse", label: "Alternate, reversed" },
];

const FILL_MODES: { value: AnimationTiming["fillMode"]; label: string }[] = [
  { value: "none", label: "None" },
  { value: "forwards", label: "Keep last frame" },
  { value: "backwards", label: "First frame during delay" },
  { value: "both", label: "Both" },
];

/**
 * A node's animation timing: duration, delay, iterations, direction, fill
 * mode and easing. Every field maps straight onto the exported CSS. Values
 * out of range are never stored (the field shows the old value again).
 */
export function TimingForm({ node }: { node: SceneNode }) {
  const { documents } = useEditorStores();
  const timing = node.animation.timing;
  const set = (patch: Partial<AnimationTiming>) =>
    documents.getState().apply((doc) => {
      const animation = doc.nodes[node.id].animation;
      return updateNode(doc, node.id, {
        animation: { ...animation, timing: { ...animation.timing, ...patch } },
      });
    });
  const infinite = timing.iterations === "infinite";

  return (
    <Section title="Animation timing">
      <NumberField
        label="Duration"
        value={timing.duration}
        min={1}
        max={TIMING_MAX}
        step={50}
        suffix="ms"
        onChange={(duration) => set({ duration })}
      />
      <NumberField
        label="Delay"
        value={timing.delay}
        min={0}
        max={TIMING_MAX}
        step={50}
        suffix="ms"
        onChange={(delay) => set({ delay })}
      />
      <CheckboxField
        label="Infinite"
        checked={infinite}
        onChange={(on) => set({ iterations: on ? "infinite" : 1 })}
      />
      {!infinite && (
        <NumberField
          label="Iterations"
          value={timing.iterations as number}
          min={0.1}
          max={ITERATIONS_MAX}
          step={1}
          onChange={(iterations) => set({ iterations })}
        />
      )}
      <SelectField
        label="Direction"
        value={timing.direction}
        options={DIRECTIONS}
        onChange={(direction) => set({ direction })}
      />
      <SelectField
        label="Fill mode"
        value={timing.fillMode}
        options={FILL_MODES}
        onChange={(fillMode) => set({ fillMode })}
      />
      <EasingEditor
        label="Easing"
        value={timing.easing}
        onChange={(easing) => easing && set({ easing })}
      />
    </Section>
  );
}
