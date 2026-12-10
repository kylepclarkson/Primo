"use client";

import { useEffect, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { animatableProps, effectiveLength } from "@/core/animation/sample";
import type { SceneNode } from "@/core/model/types";
import { shapes } from "@/core/shapes";
import { scrubTo } from "@/editor/animation";
import { useDocument, useEditorStores, usePlayback, useUi } from "@/store/react";
import { formatSeconds } from "./labels";
import { tickStep, timeAtPointer, timeToPercent } from "./lane";
import { LABEL_COLUMN, Playhead } from "./Playhead";
import { PresetMenu } from "./PresetMenu";
import { TrackRow } from "./TrackRow";
import { Transport } from "./Transport";

/**
 * The timeline: transport and presets, a ruler to scrub, and a row per
 * property the selected layer can animate, with its keyframes.
 */
export function Timeline() {
  const selection = useUi((s) => s.selection);
  const nodes = useDocument((s) => s.doc.nodes);
  const doc = useDocument((s) => s.doc);
  const override = usePlayback((s) => s.lengthOverride);
  const length = effectiveLength(doc, override);
  const node: SceneNode | null = selection.length === 1 ? (nodes[selection[0]] ?? null) : null;
  const collapsed = useUi((s) => s.timelineCollapsed);
  const { ui } = useEditorStores();
  useKeepPlayheadInside(length);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-3 py-1">
        <h2 className="font-medium">Timeline</h2>
        <Transport />
        <PresetMenu node={node} />
        <span className="min-w-0 flex-1 truncate text-muted">
          {node
            ? node.name
            : selection.length > 1
              ? "Select one layer to edit its animation."
              : "Select a layer to animate it."}
        </span>
        <button
          type="button"
          className="grid h-7 w-7 shrink-0 place-items-center rounded text-foreground hover:bg-background"
          aria-label={collapsed ? "Expand timeline" : "Collapse timeline"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand timeline" : "Collapse timeline"}
          onClick={() => ui.getState().setTimelineCollapsed(!collapsed)}
        >
          {collapsed ? "▴" : "▾"}
        </button>
      </div>
      {!collapsed && (
        <div className="min-h-0 flex-1 overflow-y-auto pr-6 pb-2 pl-3">
          <Ruler length={length} />
          {node &&
            animatableProps(node, shapes).map((prop) => (
              <TrackRow key={`${node.id}-${prop}`} node={node} prop={prop} length={length} />
            ))}
        </div>
      )}
    </div>
  );
}

/** When the timeline gets shorter than the playhead's time, bring the playhead back to its end. */
function useKeepPlayheadInside(length: number) {
  const { playback } = useEditorStores();
  useEffect(() => {
    const state = playback.getState();
    if (state.time > length) state.setTime(length);
  }, [length, playback]);
}

/** Time labels, under a slider that moves the playhead. Only the slider and playhead follow playback. */
function Ruler({ length }: { length: number }) {
  const step = tickStep(length);
  const ticks: number[] = [];
  for (let t = 0; t <= length + 1e-6; t += step) ticks.push(t);
  return (
    <div className="flex h-6 items-end">
      <div className={`${LABEL_COLUMN} text-xs text-muted`} />
      <div className="relative h-full flex-1 border-b border-border">
        {ticks.map((t) => (
          <span
            key={t}
            aria-hidden
            className="absolute bottom-0 h-2 border-l border-border pl-0.5 text-[10px] leading-none text-muted"
            style={{ left: `${timeToPercent(t, length)}%` }}
          >
            <span className="absolute bottom-2.5 -translate-x-1/2">{t / 1000}s</span>
          </span>
        ))}
        <PlayheadSlider length={length} />
        <Playhead length={length} />
      </div>
    </div>
  );
}

/** Press or drag to move the playhead; arrow keys step it (Shift for more), Home and End jump. */
function PlayheadSlider({ length }: { length: number }) {
  const stores = useEditorStores();
  const time = usePlayback((s) => s.time);

  const seek = (e: { clientX: number; currentTarget: HTMLElement }) =>
    scrubTo(stores, timeAtPointer(e.currentTarget.getBoundingClientRect(), e.clientX, length));
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    seek(e);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const small = length / 100;
    const next: Record<string, number> = {
      ArrowLeft: time - (e.shiftKey ? small * 10 : small),
      ArrowRight: time + (e.shiftKey ? small * 10 : small),
      Home: 0,
      End: length,
    };
    if (!(e.key in next)) return;
    e.preventDefault();
    e.stopPropagation();
    scrubTo(stores, Math.min(length, Math.max(0, next[e.key])));
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Playhead"
      aria-valuemin={0}
      aria-valuemax={Math.round(length)}
      aria-valuenow={Math.round(Math.min(time, length))}
      aria-valuetext={formatSeconds(time)}
      className="absolute inset-0 cursor-ew-resize focus:outline-2 focus:outline-accent"
      onPointerDown={onPointerDown}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) seek(e);
      }}
      onKeyDown={onKeyDown}
    />
  );
}
