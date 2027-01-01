"use client";

import { isGradient, paintKind, type PaintKind, type PaintProp } from "@/core/model/paint";
import type { ShapeNode } from "@/core/model/types";
import { paintKeyframesLostBy, setGradient, setPaintKind } from "@/editor/paint";
import { useEditorStores } from "@/store/react";
import { ColorField, FieldPrefix, SegmentedField } from "./fields";
import { GradientEditor } from "./GradientEditor";

const PAINT_KINDS: readonly { value: PaintKind; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "linear", label: "Linear" },
  { value: "radial", label: "Radial" },
];

const NAMES: Record<PaintProp, string> = { fill: "Fill", stroke: "Stroke" };

/**
 * A shape's fill or stroke in the Inspector: its type (solid, linear or
 * radial), then a color field or a gradient editor. The type and gradient
 * come from the first shape and apply to all of them. Under auto-key the
 * color is keyed, so the caller sets it (`onColor`); gradient edits change
 * the resting pose.
 */
export function PaintField({
  prop,
  nodes,
  shownColor,
  onColor,
}: {
  prop: PaintProp;
  nodes: ShapeNode[];
  /** The color at the playhead under auto-key; null or undefined shows the resting one. */
  shownColor: string | null | undefined;
  onColor: (color: string) => void;
}) {
  const stores = useEditorStores();
  const ids = nodes.map((n) => n.id);
  const paint = nodes[0].style[prop];
  const name = NAMES[prop];
  const apply = stores.documents.getState().apply;

  const setKind = (kind: PaintKind) => {
    const lost = paintKeyframesLostBy(stores.documents.getState().doc, ids, prop, kind);
    if (
      lost > 0 &&
      !window.confirm(
        `Changing the ${prop} type removes the ${prop} animation (${lost} keyframe${lost === 1 ? "" : "s"}). Continue?`,
      )
    ) {
      return;
    }
    apply((d) => setPaintKind(d, ids, prop, kind));
    // The selected keyframe may have been one of them.
    const selected = stores.ui.getState().keyframe;
    const after = stores.documents.getState().doc;
    if (
      selected?.prop === prop &&
      !after.nodes[selected.nodeId]?.animation.tracks.some((t) => t.prop === prop)
    ) {
      stores.ui.getState().selectKeyframe(null);
    }
  };

  return (
    <>
      <SegmentedField
        label={`${name} type`}
        value={paintKind(paint)}
        options={PAINT_KINDS}
        onChange={setKind}
      />
      {isGradient(paint) ? (
        // The fill's editor keeps the plain names; the stroke's say "Stroke …".
        <FieldPrefix value={prop === "fill" ? "" : name}>
          <GradientEditor
            gradient={paint}
            onChange={(after, remap) => apply((d) => setGradient(d, ids, prop, after, remap))}
          />
        </FieldPrefix>
      ) : (
        <ColorField label={name} value={shownColor ?? paint} onChange={onColor} />
      )}
    </>
  );
}
