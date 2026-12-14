"use client";

import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { moveKeyframe } from "@/core/animation/tracks";
import type { AnimProp, Keyframe } from "@/core/animation/types";
import { updateNode } from "@/core/model/tree";
import type { SceneNode } from "@/core/model/types";
import { addKeyframeAtPlayhead, deleteKeyframe, scrubTo, togglePlay } from "@/editor/animation";
import { useEditorStores, useUi } from "@/store/react";
import { keepFocus } from "../ui/focus";
import { PROP_LABELS } from "./labels";
import { offsetForTime, timeAtPointer, timeForOffset, timeToPercent } from "./lane";
import { LABEL_COLUMN, Playhead } from "./Playhead";

/**
 * One property's row: its name, a button to add a keyframe at the playhead,
 * and a lane with the keyframes (first iteration) over the span the
 * animation runs. Pressing empty lane moves the playhead.
 */
export function TrackRow({
  node,
  prop,
  length,
}: {
  node: SceneNode;
  prop: AnimProp;
  length: number;
}) {
  const stores = useEditorStores();
  const lane = useRef<HTMLDivElement>(null);
  const label = PROP_LABELS[prop];
  const keyframes = node.animation.tracks.find((t) => t.prop === prop)?.keyframes ?? [];
  const { timing } = node.animation;
  const start = timeToPercent(timing.delay, length);
  const end = timeToPercent(timing.delay + timing.duration, length);

  const onLanePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    scrubTo(stores, timeAtPointer(e.currentTarget.getBoundingClientRect(), e.clientX, length));
  };

  return (
    <div className="flex h-6 items-center" role="group" aria-label={`${label} track`}>
      <div className={`${LABEL_COLUMN} flex items-center gap-1 pr-2`}>
        <span className={`flex-1 truncate ${keyframes.length > 0 ? "font-medium" : "text-muted"}`}>
          {label}
        </span>
        <button
          type="button"
          className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-background hover:text-foreground"
          aria-label={`Add ${label} keyframe at playhead`}
          onMouseDown={keepFocus}
          title={`Add ${label} keyframe at playhead`}
          onClick={() => {
            stores.ui.getState().setMode("preview");
            addKeyframeAtPlayhead(stores, node.id, prop);
          }}
        >
          ◆
        </button>
      </div>
      <div
        ref={lane}
        className="relative h-full flex-1 border-b border-border/50"
        onPointerDown={onLanePointerDown}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-1 rounded-sm bg-accent/10"
          style={{ left: `${start}%`, width: `${Math.max(0, end - start)}%` }}
        />
        {keyframes.map((k) => (
          <KeyframeMarker
            key={k.id}
            node={node}
            prop={prop}
            keyframe={k}
            length={length}
            lane={lane}
          />
        ))}
        <Playhead length={length} />
      </div>
    </div>
  );
}

/** Step for moving a keyframe with the arrow keys: 1%, or 10% with Shift. */
const KEY_STEP = 0.01;

/**
 * A keyframe. Click selects it (the Inspector then edits it); dragging moves
 * it (one undo step); Delete removes it; arrow keys move it.
 */
function KeyframeMarker({
  node,
  prop,
  keyframe,
  length,
  lane,
}: {
  node: SceneNode;
  prop: AnimProp;
  keyframe: Keyframe;
  length: number;
  lane: React.RefObject<HTMLDivElement | null>;
}) {
  const stores = useEditorStores();
  /** True while this marker's drag gesture is open, so it is closed exactly once. */
  const dragging = useRef(false);
  // Removed mid-drag (its layer deleted, say): close the gesture so history doesn't stay paused.
  useEffect(
    () => () => {
      if (dragging.current) stores.documents.getState().endGesture();
    },
    [stores],
  );
  const selected = useUi(
    (s) =>
      s.keyframe?.id === keyframe.id && s.keyframe.nodeId === node.id && s.keyframe.prop === prop,
  );
  const ref = { nodeId: node.id, prop, id: keyframe.id };
  const { timing } = node.animation;
  const time = timeForOffset(timing, keyframe.offset);
  const percent = Math.round(keyframe.offset * 1000) / 10;

  const moveTo = (offset: number) =>
    stores.documents.getState().apply((doc) =>
      updateNode(doc, node.id, {
        animation: moveKeyframe(doc.nodes[node.id].animation, prop, keyframe.id, offset),
      }),
    );

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus();
    stores.ui.getState().selectKeyframe(ref);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = true;
    stores.documents.getState().beginGesture();
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!dragging.current || !lane.current) return;
    const t = timeAtPointer(lane.current.getBoundingClientRect(), e.clientX, length);
    const timingNow = stores.documents.getState().doc.nodes[node.id]?.animation.timing ?? timing;
    moveTo(offsetForTime(timingNow, t));
  };
  const onPointerEnd = () => {
    if (!dragging.current) return;
    dragging.current = false;
    stores.documents.getState().endGesture();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " ") {
      // A marker is often focused after a drag: Space still plays, as
      // everywhere, once, when it comes back up (see `onKeyUp`).
      e.preventDefault();
      e.stopPropagation();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      deleteKeyframe(stores, ref);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const step = (e.shiftKey ? 10 : 1) * KEY_STEP * (e.key === "ArrowLeft" ? -1 : 1);
      stores.ui.getState().selectKeyframe(ref);
      moveTo(Math.round((keyframe.offset + step) * 1000) / 1000);
    }
  };

  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== " ") return;
    // Not a click on the marker either.
    e.preventDefault();
    togglePlay(stores);
  };

  return (
    <button
      type="button"
      aria-label={`${PROP_LABELS[prop]} keyframe at ${percent}%`}
      aria-pressed={selected}
      title={`${PROP_LABELS[prop]} at ${percent}%`}
      className={`absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border focus:outline-2 focus:outline-accent ${
        selected ? "border-accent bg-accent" : "border-foreground/60 bg-panel"
      }`}
      style={{ left: `${timeToPercent(time, length)}%` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onDoubleClick={() => scrubTo(stores, time)}
    />
  );
}
