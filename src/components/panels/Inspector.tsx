"use client";

import { normalizeDegrees } from "@/core/geometry/matrix";
import { newNodeId } from "@/core/model/ids";
import { updateNode, type NodePatch } from "@/core/model/tree";
import type { NodeId, PrimoDocument, SceneNode, ShapeNode, Style } from "@/core/model/types";
import { minNodes } from "@/core/geometry/path-data";
import { shapes } from "@/core/shapes";
import { isGradient, paintKind, type PaintKind } from "@/core/model/paint";
import { fillKeyframesLostBy, setFillKind, setGradient } from "@/editor/fill";
import { setPathClosed } from "@/editor/tools/path-edit";
import { keyStyle, shownStyle, type KeyedStyle } from "@/editor/auto-key";
import { removeIfBlank, setShapeGeometry } from "@/editor/shape-edit";
import { useDocument, useEditorStores, usePoseTime, useUi } from "@/store/react";
import { KeyframeEditor } from "../timeline/KeyframeEditor";
import { TimingForm } from "../timeline/TimingForm";
import { AlignSection } from "./AlignSection";
import { ArtboardSettings } from "./ArtboardSettings";
import {
  CheckboxField,
  ColorField,
  NumberField,
  RangeField,
  Section,
  SegmentedField,
  SelectField,
  TextField,
} from "./fields";
import { GradientEditor } from "./GradientEditor";

/** Largest shape size the size fields accept. */
const SIZE_MAX = 10000;
const STROKE_WIDTH_MAX = 200;

/** Apply `patch(node)` to each node, as one document change. */
const patchNodes = (
  doc: PrimoDocument,
  ids: readonly NodeId[],
  patch: (node: SceneNode) => NodePatch | null,
): PrimoDocument =>
  ids.reduce((d, id) => {
    const p = patch(d.nodes[id]);
    return p ? updateNode(d, id, p) : d;
  }, doc);

/**
 * Edits the selection: alignment, position and rotation for one node, size
 * and the shape's own parameters for one shape, and style for every selected
 * shape.
 * With nothing selected it shows the artboard settings.
 */
export function Inspector() {
  const selection = useUi((s) => s.selection);
  const keyframe = useUi((s) => s.keyframe);
  const nodes = useDocument((s) => s.doc.nodes);
  const selected = selection.map((id) => nodes[id]).filter((n): n is SceneNode => !!n);

  if (selected.length === 0) return <ArtboardSettings />;
  const shapeNodes = selected.filter((n): n is ShapeNode => n.kind === "shape");
  const single = selected.length === 1 ? selected[0] : null;

  return (
    <>
      <p className="truncate font-medium" title={single?.name}>
        {single ? single.name : `${selected.length} selected`}
      </p>
      <AlignSection ids={selected.map((n) => n.id)} />
      {single && <TransformSection node={single} />}
      {single?.kind === "shape" && <ShapeSection node={single} />}
      {shapeNodes.length > 0 && <StyleSection nodes={shapeNodes} />}
      {single && keyframe?.nodeId === single.id && (
        <KeyframeEditor node={single} keyframeRef={keyframe} />
      )}
      {single && <TimingForm node={single} />}
    </>
  );
}

function useApply() {
  const { documents } = useEditorStores();
  return (recipe: (doc: PrimoDocument) => PrimoDocument) => documents.getState().apply(recipe);
}

function TransformSection({ node }: { node: SceneNode }) {
  const apply = useApply();
  const set = (patch: Partial<SceneNode["transform"]>) =>
    apply((d) =>
      updateNode(d, node.id, { transform: { ...d.nodes[node.id].transform, ...patch } }),
    );
  const t = node.transform;
  return (
    <Section title="Position">
      <NumberField label="X" value={t.x} onChange={(x) => set({ x })} />
      <NumberField label="Y" value={t.y} onChange={(y) => set({ y })} />
      <NumberField
        label="Rotation"
        value={t.rotation}
        suffix="°"
        onChange={(r) => set({ rotation: normalizeDegrees(r) })}
      />
    </Section>
  );
}

function ShapeSection({ node }: { node: ShapeNode }) {
  const apply = useApply();
  const { ui } = useEditorStores();
  const textEdit = useUi((s) => s.textEdit);
  const textDraft = useUi((s) => s.textDraft);
  const def = shapes.get(node.shape);
  const box = def.bounds(node.geometry);
  const valid = (geometry: unknown) => def.schema.safeParse(geometry).success;
  const setGeometry = (geometry: unknown) => {
    if (valid(geometry)) apply((d) => setShapeGeometry(d, node.id, geometry));
  };
  const resize = (width: number, height: number) =>
    setGeometry(def.resize(node.geometry, width, height));
  const g = node.geometry as Record<string, unknown>;

  return (
    <Section title={def.label}>
      {def.sizeFields === false ? null : def.fixedAspect ? (
        <NumberField
          label="Size"
          value={box.width}
          min={0.001}
          max={SIZE_MAX}
          onChange={(s) => resize(s, s)}
        />
      ) : (
        <>
          <NumberField
            label="Width"
            value={box.width}
            min={0}
            max={SIZE_MAX}
            onChange={(w) => resize(w, box.height)}
          />
          <NumberField
            label="Height"
            value={box.height}
            min={0}
            max={SIZE_MAX}
            onChange={(h) => resize(box.width, h)}
          />
        </>
      )}
      {def.params.map((field) => {
        const set = (v: unknown) => setGeometry({ ...g, [field.key]: v });
        switch (field.kind) {
          case "text": {
            const isTextParam = field.key === def.textParam;
            return (
              <TextField
                key={field.key}
                label={field.label}
                // While it's typed on the canvas, show what's typed there.
                value={
                  isTextParam && textEdit === node.id && textDraft?.nodeId === node.id
                    ? textDraft.text
                    : String(g[field.key])
                }
                // Typed blank: hidden on the canvas meanwhile, and deleted once left.
                onDraft={
                  isTextParam
                    ? (text) =>
                        ui.getState().setTextDraft(text === null ? null : { nodeId: node.id, text })
                    : undefined
                }
                onLeave={
                  isTextParam ? (text) => apply((d) => removeIfBlank(d, node.id, text)) : undefined
                }
                maxLength={field.maxLength}
                accept={(v) => valid({ ...g, [field.key]: v })}
                onChange={set}
              />
            );
          }
          case "choice": {
            // A few short choices fit in a row of buttons.
            const Choice = field.options.length <= 3 ? SegmentedField : SelectField;
            return (
              <Choice
                key={field.key}
                label={field.label}
                value={String(g[field.key])}
                options={field.options}
                onChange={set}
              />
            );
          }
          default:
            return (
              <NumberField
                key={field.key}
                label={field.label}
                value={g[field.key] as number}
                min={field.min}
                max={field.max}
                step={field.step}
                integer={field.integer}
                onChange={set}
              />
            );
        }
      })}
      {def.vertices?.subpaths(node.geometry).map((s, i, all) => {
        const canClose = s.closed || s.nodes.length >= minNodes(true);
        return (
          <CheckboxField
            key={i}
            label={all.length > 1 ? `Piece ${i + 1} closed` : "Closed"}
            checked={s.closed}
            disabled={!canClose}
            note={canClose ? undefined : `Needs ${minNodes(true)} points`}
            onChange={(closed) => apply((d) => setPathClosed(d, node.id, i, closed))}
          />
        );
      })}
    </Section>
  );
}

const FILL_KINDS: readonly { value: PaintKind; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "linear", label: "Linear" },
  { value: "radial", label: "Radial" },
];

function StyleSection({ nodes }: { nodes: ShapeNode[] }) {
  const stores = useEditorStores();
  const apply = useApply();
  const ids = nodes.map((n) => n.id);
  const style = nodes[0].style;
  // With auto-key, colours and opacity show (and key) the frame the canvas shows.
  const time = usePoseTime();
  const doc = useDocument((s) => s.doc);
  const shown = time === null ? null : shownStyle(doc, nodes[0].id, time);
  const set = (patch: Partial<Style>) =>
    apply((d) => patchNodes(d, ids, (n) => (n.kind === "shape" ? { style: patch } : null)));
  /** Set, or with auto-key key, a colour or the opacity. */
  const setKeyed = (patch: KeyedStyle) => {
    const now = stores.ui.getState().autoKey ? stores.playback.getState().time : null;
    if (now === null) return set(patch);
    // Key the frame on screen: stop there, and show it.
    if (stores.playback.getState().playing) stores.playback.getState().setPlaying(false);
    stores.ui.getState().setMode("preview");
    apply((d) => keyStyle(d, ids, patch, now, newNodeId));
  };

  const setKind = (kind: PaintKind) => {
    const doc = stores.documents.getState().doc;
    const lost = fillKeyframesLostBy(doc, ids, kind);
    if (
      lost > 0 &&
      !window.confirm(
        `Changing the fill type removes the fill animation (${lost} keyframe${lost === 1 ? "" : "s"}). Continue?`,
      )
    ) {
      return;
    }
    apply((d) => setFillKind(d, ids, kind));
    // The selected keyframe may have been one of them.
    const selected = stores.ui.getState().keyframe;
    const after = stores.documents.getState().doc;
    if (
      selected?.prop === "fill" &&
      !after.nodes[selected.nodeId]?.animation.tracks.some((t) => t.prop === "fill")
    ) {
      stores.ui.getState().selectKeyframe(null);
    }
  };

  return (
    <Section title={nodes.length > 1 ? `Style (${nodes.length} shapes)` : "Style"}>
      <SegmentedField
        label="Fill type"
        value={paintKind(style.fill)}
        options={FILL_KINDS}
        onChange={setKind}
      />
      {isGradient(style.fill) ? (
        <GradientEditor
          gradient={style.fill}
          onChange={(after, remap) => apply((d) => setGradient(d, ids, after, remap))}
        />
      ) : (
        <ColorField
          label="Fill"
          value={shown?.fill ?? style.fill}
          onChange={(fill) => setKeyed({ fill })}
        />
      )}
      <ColorField
        label="Stroke"
        value={shown?.stroke ?? style.stroke}
        onChange={(stroke) => setKeyed({ stroke })}
      />
      <NumberField
        label="Stroke width"
        value={style.strokeWidth}
        min={0}
        max={STROKE_WIDTH_MAX}
        step={0.5}
        onChange={(strokeWidth) => set({ strokeWidth })}
      />
      <RangeField
        label="Opacity"
        value={shown?.opacity ?? style.opacity}
        min={0}
        max={1}
        step={0.01}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(opacity) => setKeyed({ opacity })}
      />
    </Section>
  );
}
