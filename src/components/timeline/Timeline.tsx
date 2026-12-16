"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { animatableProps, effectiveLength } from "@/core/animation/sample";
import type { SceneNode } from "@/core/model/types";
import { shapes } from "@/core/shapes";
import { isAnimated, scrubTo } from "@/editor/animation";
import { useDocument, useEditorStores, usePlayback, useUi } from "@/store/react";
import { formatSeconds } from "./labels";
import { tickStep, timeAtPointer, timeToPercent } from "./lane";
import { LABEL_COLUMN, Playhead } from "./Playhead";
import { Overview } from "./Overview";
import { PresetMenu } from "./PresetMenu";
import { StaggerDialog } from "./StaggerDialog";
import { keepFocus } from "../ui/focus";
import { PanelToggle } from "../ui/PanelResizer";
import { TrackRow } from "./TrackRow";
import { Transport } from "./Transport";

/**
 * The timeline: transport and presets, a ruler to scrub, and either a row per
 * property the selected layer can animate, with its keyframes, or (with no
 * single layer selected, or "All layers") an overview of every animated layer.
 */
export function Timeline() {
  const stores = useEditorStores();
  const selection = useUi((s) => s.selection);
  const nodes = useDocument((s) => s.doc.nodes);
  const doc = useDocument((s) => s.doc);
  const override = usePlayback((s) => s.lengthOverride);
  const length = effectiveLength(doc, override);
  const selected: SceneNode | null = selection.length === 1 ? (nodes[selection[0]] ?? null) : null;
  const overview = useUi((s) => s.timelineOverview);
  const node = overview ? null : selected;
  const collapsed = useUi((s) => s.panels.timeline.collapsed);
  const body = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  /** Set by a keyboard switch between views: where focus goes once the new view is shown. */
  const focusNext = useRef<"back" | "row" | null>(null);
  const [staggering, setStaggering] = useState(false);
  const staggerable = selection.filter((id) => nodes[id] && isAnimated(nodes[id]));
  useKeepPlayheadInside(length);

  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "back") back.current?.focus();
    // The selected layer's row, or the group summing it up; if it has none
    // (not animated), the playhead, so focus never drops to the page.
    if (target === "row") {
      const box = body.current;
      const row = box?.querySelector<HTMLElement>("[aria-current]");
      (row ?? box?.querySelector<HTMLElement>('[role="slider"]'))?.focus();
    }
  }, [node]);
  const onOpen = useCallback((keyboard: boolean) => {
    focusNext.current = keyboard ? "back" : null;
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-3 py-1">
        <h2 className="text-title font-semibold">Timeline</h2>
        <Transport />
        <PresetMenu node={selected} />
        <button
          type="button"
          className="grid h-7 place-items-center rounded px-2 text-foreground hover:bg-background disabled:opacity-50"
          disabled={staggerable.length < 2}
          title={
            staggerable.length < 2
              ? "Select two or more animated layers to start them one after another"
              : "Start the selected layers one after another"
          }
          onMouseDown={keepFocus}
          onClick={() => setStaggering(true)}
        >
          Stagger…
        </button>
        {node && (
          <button
            ref={back}
            type="button"
            className="shrink-0 rounded px-1.5 py-0.5 text-muted hover:bg-background hover:text-foreground focus:outline-2 focus:outline-accent"
            onMouseDown={keepFocus}
            onClick={(e) => {
              focusNext.current = e.detail === 0 ? "row" : null;
              stores.ui.getState().setTimelineOverview(true);
            }}
          >
            <span aria-hidden>← </span>All layers
          </button>
        )}
        <span className="min-w-0 flex-1 truncate text-muted">
          {node
            ? node.name
            : selection.length > 1
              ? "Select one layer to edit its animation."
              : selected
                ? "All layers"
                : "Select a layer to animate it."}
        </span>
        <PanelToggle panel="timeline" name="timeline" side="bottom" />
      </div>
      {staggering && staggerable.length >= 2 && (
        <StaggerDialog
          count={staggerable.length}
          start={Math.max(
            0,
            Math.min(...staggerable.map((id) => nodes[id].animation.timing.delay)),
          )}
          onClose={() => setStaggering(false)}
        />
      )}
      {!collapsed && (
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto pr-6 pb-2 pl-3">
          <Ruler length={length} />
          {node ? (
            animatableProps(node, shapes).map((prop) => (
              <TrackRow key={`${node.id}-${prop}`} node={node} prop={prop} length={length} />
            ))
          ) : (
            <Overview length={length} onOpen={onOpen} />
          )}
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
            className="absolute bottom-0 h-2 border-l border-border pl-0.5 text-[10px] leading-none text-muted tabular-nums"
            style={{ left: `${timeToPercent(t, length)}%` }}
          >
            <span className="absolute bottom-2.5 -translate-x-1/2">{t / 1000}s</span>
          </span>
        ))}
        <PlayheadSlider length={length} />
        <Playhead length={length} head />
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
