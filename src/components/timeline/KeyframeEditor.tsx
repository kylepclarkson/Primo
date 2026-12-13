"use client";

import { patchKeyframe } from "@/core/animation/tracks";
import { Fragment } from "react";
import type { AnimProp, Keyframe, KeyValue } from "@/core/animation/types";
import type { StopPaint } from "@/core/model/paint";
import { updateNode } from "@/core/model/tree";
import type { SceneNode } from "@/core/model/types";
import { deleteKeyframe } from "@/editor/animation";
import { useEditorStores } from "@/store/react";
import type { KeyframeRef } from "@/store/ui-store";
import { ColorField, NumberField, RangeField, Section } from "../panels/fields";
import { EasingEditor } from "./EasingEditor";
import { PROP_LABELS } from "./labels";

/** Largest move or scale a keyframe value field accepts. */
const VALUE_MAX = 10000;

/** Edits the selected keyframe: its position, value and easing. */
export function KeyframeEditor({
  node,
  keyframeRef,
}: {
  node: SceneNode;
  keyframeRef: KeyframeRef;
}) {
  const stores = useEditorStores();
  const { prop, id } = keyframeRef;
  const keyframe = node.animation.tracks
    .find((t) => t.prop === prop)
    ?.keyframes.find((k) => k.id === id);
  if (!keyframe) return null;

  const patch = (change: Partial<Omit<Keyframe, "id">>) =>
    stores.documents.getState().apply((doc) =>
      updateNode(doc, node.id, {
        animation: patchKeyframe(doc.nodes[node.id].animation, prop, id, change),
      }),
    );

  return (
    <Section title={`${PROP_LABELS[prop]} keyframe`}>
      <NumberField
        label="Position"
        value={keyframe.offset * 100}
        min={0}
        max={100}
        step={1}
        suffix="%"
        onChange={(percent) => patch({ offset: percent / 100 })}
      />
      <ValueFields prop={prop} value={keyframe.value} onChange={(value) => patch({ value })} />
      <EasingEditor
        label="Easing"
        inheritLabel="Same as animation"
        inherited={node.animation.timing.easing}
        value={keyframe.easing}
        onChange={(easing) => patch({ easing })}
      />
      <button
        type="button"
        className="self-start rounded border border-border px-2 py-0.5 text-foreground hover:bg-background"
        onClick={() => deleteKeyframe(stores, keyframeRef)}
      >
        Delete keyframe
      </button>
    </Section>
  );
}

function ValueFields({
  prop,
  value,
  onChange,
}: {
  prop: AnimProp;
  value: KeyValue;
  onChange: (value: KeyValue) => void;
}) {
  const number = typeof value === "number" ? value : 0;
  switch (prop) {
    case "translate": {
      const v = typeof value === "object" && !Array.isArray(value) ? value : { x: 0, y: 0 };
      return (
        <>
          <NumberField
            label="Move X"
            value={v.x}
            min={-VALUE_MAX}
            max={VALUE_MAX}
            onChange={(x) => onChange({ ...v, x })}
          />
          <NumberField
            label="Move Y"
            value={v.y}
            min={-VALUE_MAX}
            max={VALUE_MAX}
            onChange={(y) => onChange({ ...v, y })}
          />
        </>
      );
    }
    case "rotate":
      return <NumberField label="Rotate" value={number} suffix="°" onChange={onChange} />;
    case "scale":
      return (
        <NumberField
          label="Scale"
          value={number}
          min={-VALUE_MAX}
          max={VALUE_MAX}
          step={0.05}
          onChange={onChange}
        />
      );
    case "opacity":
    case "draw":
      return (
        <RangeField
          label={prop === "draw" ? "Drawn" : "Opacity"}
          value={number}
          min={0}
          max={1}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={onChange}
        />
      );
    case "fill":
      if (Array.isArray(value)) {
        // A gradient fill: one color and opacity per stop.
        const set = (i: number, patch: Partial<StopPaint>) =>
          onChange(value.map((v, k) => (k === i ? { ...v, ...patch } : v)));
        return (
          <>
            {value.map((v, i) => (
              <Fragment key={i}>
                <ColorField
                  label={`Stop ${i + 1}`}
                  allowNone={false}
                  value={v.color}
                  onChange={(color) => set(i, { color })}
                />
                <RangeField
                  label={`Stop ${i + 1} opacity`}
                  value={v.opacity}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(o) => `${Math.round(o * 100)}%`}
                  onChange={(opacity) => set(i, { opacity })}
                />
              </Fragment>
            ))}
          </>
        );
      }
    // falls through: a solid fill is a color, like a stroke
    case "stroke":
      return (
        <ColorField
          label={PROP_LABELS[prop]}
          value={typeof value === "string" ? value : "none"}
          onChange={onChange}
        />
      );
  }
}
