"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { isAncestorOf } from "@/core/model/selectors";
import type { NodeId } from "@/core/model/types";
import { scrubTo, setTiming, togglePlay } from "@/editor/animation";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import type { KeyframeRef } from "@/store/ui-store";
import { keepFocus } from "../ui/focus";
import { formatSeconds, PROP_LABELS } from "./labels";
import {
  draggedDelay,
  draggedDuration,
  pixelsToMs,
  RETIME_KEY_STEP,
  timeAtPointer,
  timeToPercent,
} from "./lane";
import { overviewRows, type OverviewRow } from "./overview-rows";
import { LABEL_COLUMN, LANE_INSET, Playhead } from "./Playhead";

/** Indent per group level, in px. */
const INDENT_PX = 12;

/**
 * Every animated layer at once, a row each, with when it runs and its
 * keyframes: to see when things happen relative to each other. Dragging a
 * layer's bar changes its delay, and dragging the bar's end its duration.
 * Clicking a row, or one of its keyframes, opens that layer's tracks.
 * `onOpen` is told whether it was a keyboard click, so focus can follow.
 */
export function Overview({ length, onOpen }: { length: number; onOpen(keyboard: boolean): void }) {
  const stores = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const collapsed = useUi((s) => s.collapsedGroups);
  const selection = useUi((s) => s.selection);
  const rows = useMemo(() => overviewRows(doc, collapsed), [doc, collapsed]);

  const open = useCallback(
    (keyboard: boolean, id: NodeId, keyframe?: KeyframeRef) => {
      const ui = stores.ui.getState();
      ui.select([id]);
      ui.setTimelineOverview(false);
      if (keyframe) ui.selectKeyframe(keyframe);
      onOpen(keyboard);
    },
    [stores, onOpen],
  );

  if (rows.length === 0) {
    return <p className="py-2 text-muted">No layer is animated yet.</p>;
  }

  return (
    <div className="relative">
      {rows.map((row) => (
        <Row
          key={row.id}
          row={row}
          name={doc.nodes[row.id].name}
          selected={
            selection.includes(row.id) ||
            (row.collapsed && selection.some((id) => isAncestorOf(doc, row.id, id)))
          }
          length={length}
          onOpen={open}
        />
      ))}
      {/* One playhead line over every row, so playback re-renders only it. */}
      <div aria-hidden className={`pointer-events-none absolute inset-y-0 right-0 ${LANE_INSET}`}>
        <Playhead length={length} />
      </div>
    </div>
  );
}

/** Called to show a layer's tracks: from the keyboard or not, and with a keyframe to select. */
type Open = (keyboard: boolean, id: NodeId, keyframe?: KeyframeRef) => void;

interface RowProps {
  row: OverviewRow;
  name: string;
  selected: boolean;
  length: number;
  onOpen: Open;
}

/**
 * Rows are rebuilt on every document change (each step of a drag), so compare
 * what they show: only the row that changed re-renders.
 */
function sameRow(a: RowProps, b: RowProps): boolean {
  if (a.name !== b.name || a.selected !== b.selected || a.length !== b.length) return false;
  if (a.onOpen !== b.onOpen) return false;
  const x = a.row;
  const y = b.row;
  return (
    x.id === y.id &&
    x.depth === y.depth &&
    x.hasChildren === y.hasChildren &&
    x.collapsed === y.collapsed &&
    x.span?.start === y.span?.start &&
    x.span?.end === y.span?.end &&
    x.timing?.delay === y.timing?.delay &&
    x.timing?.duration === y.timing?.duration &&
    x.ticks.length === y.ticks.length &&
    x.ticks.every((t, i) => {
      const u = y.ticks[i];
      return (
        t.time === u.time &&
        t.name === u.name &&
        t.keyframe.id === u.keyframe.id &&
        t.props.join() === u.props.join()
      );
    })
  );
}

/**
 * One layer: its name (a button that opens its tracks), when it runs (a bar
 * to drag, unless it's a collapsed group's summary), and its keyframes.
 */
const Row = memo(function Row({ row, name, selected, length, onOpen }: RowProps) {
  const stores = useEditorStores();
  const lane = useRef<HTMLDivElement>(null);
  const onLanePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    scrubTo(stores, timeAtPointer(e.currentTarget.getBoundingClientRect(), e.clientX, length));
  };

  return (
    <div
      role="group"
      aria-label={`${name} animation`}
      data-selected={selected || undefined}
      className={`flex h-6 items-center ${selected ? "bg-accent/15" : ""}`}
    >
      <div
        className={`${LABEL_COLUMN} flex items-center gap-0.5 pr-2`}
        style={{ paddingLeft: row.depth * INDENT_PX }}
      >
        {row.hasChildren ? (
          <button
            type="button"
            className="grid h-4 w-4 shrink-0 place-items-center text-muted hover:text-foreground"
            aria-label={`${row.collapsed ? "Expand" : "Collapse"} ${name}`}
            aria-expanded={!row.collapsed}
            onMouseDown={keepFocus}
            onClick={() => stores.ui.getState().setGroupCollapsed(row.id, !row.collapsed)}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              className={`h-3 w-3 ${row.collapsed ? "" : "rotate-90"}`}
            >
              <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth={1.75} />
            </svg>
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <button
          type="button"
          className={`min-w-0 flex-1 truncate rounded px-0.5 text-left hover:bg-background focus:outline-2 focus:outline-accent ${selected ? "font-semibold" : ""}`}
          aria-current={selected || undefined}
          title={`Show ${name}'s tracks`}
          onMouseDown={keepFocus}
          onClick={(e) => onOpen(e.detail === 0, row.id)}
        >
          {name}
        </button>
      </div>
      <div
        ref={lane}
        className="relative h-full flex-1 border-b border-border/50"
        onPointerDown={onLanePointerDown}
      >
        {row.span && row.timing ? (
          <Bar
            id={row.id}
            name={name}
            span={row.span}
            timing={row.timing}
            length={length}
            lane={lane}
            onOpen={onOpen}
          />
        ) : (
          row.span && (
            <div
              aria-hidden
              data-testid="span"
              className={`absolute inset-y-1 cursor-pointer rounded-sm ${
                row.collapsed ? "border border-dashed border-time/60 bg-time/10" : "bg-time/15"
              }`}
              style={spanStyle(row.span, length)}
              onClick={(e) => onOpen(e.detail === 0, row.id)}
            />
          )
        )}
        {row.ticks.map((tick) => {
          const label = `${tick.props.map((p) => PROP_LABELS[p]).join(", ")} keyframe at ${formatSeconds(tick.time)}`;
          return (
            <button
              key={`${tick.keyframe.nodeId}-${tick.time}`}
              type="button"
              aria-label={`${tick.name}: ${label}`}
              title={label}
              className="absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-time bg-time focus:outline-2 focus:outline-accent"
              style={{ left: `${timeToPercent(tick.time, length)}%` }}
              onMouseDown={keepFocus}
              onClick={(e) => onOpen(e.detail === 0, tick.keyframe.nodeId, tick.keyframe)}
            />
          );
        })}
      </div>
    </div>
  );
}, sameRow);

/** How far, in px, a press must move before it counts as a drag rather than a click. */
const DRAG_THRESHOLD = 3;

/** A drag in progress: what it changes, where it started, and the lane's scale then. */
interface Drag {
  part: "delay" | "duration";
  pointerId: number;
  x: number;
  from: number;
  width: number;
  length: number;
  moved: boolean;
}

/**
 * A layer's bar. Drag it to change the delay, or drag its end to change the
 * duration (of one iteration: the end handle sits where the first one ends);
 * each drag is one undo step. A press without moving opens the layer's
 * tracks. Focused, the arrow keys move the delay and Alt+arrows change the
 * duration (Shift for 10×), Enter opens the tracks, and Space still plays.
 */
function Bar({
  id,
  name,
  span,
  timing,
  length,
  lane,
  onOpen,
}: {
  id: NodeId;
  name: string;
  span: { start: number; end: number };
  timing: { delay: number; duration: number };
  length: number;
  lane: RefObject<HTMLDivElement | null>;
  onOpen: Open;
}) {
  const stores = useEditorStores();
  const bar = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  // Removed mid-drag (its layer deleted, say): close the gesture so history doesn't stay paused.
  useEffect(
    () => () => {
      if (drag.current?.moved) stores.documents.getState().endGesture();
    },
    [stores],
  );

  const press = (part: Drag["part"], e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = {
      part,
      pointerId: e.pointerId,
      x: e.clientX,
      from: part === "delay" ? timing.delay : timing.duration,
      width: lane.current?.getBoundingClientRect().width ?? 0,
      length,
      moved: false,
    };
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return;
      d.moved = true;
      stores.documents.getState().beginGesture();
      // Focused after a drag, so the arrow keys can fine-tune it.
      bar.current?.focus();
    }
    const delta = pixelsToMs(dx, d.width, d.length);
    setTiming(
      stores,
      id,
      d.part === "delay"
        ? { delay: draggedDelay(d.from, delta) }
        : { duration: draggedDuration(d.from, delta) },
    );
  };
  const release = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (d.moved) stores.documents.getState().endGesture();
    else if (e.type === "pointerup") onOpen(false, id);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (drag.current?.moved) {
      // Mid-drag, no key reaches the editor: an undo would close the drag's
      // gesture, and the rest of the drag would become an undo step per move.
      // Escape puts the bar back where it was.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        drag.current = null;
        stores.documents.getState().cancelGesture();
      }
      return;
    }
    if (e.key === " ") {
      // Space plays, as everywhere, once it comes back up (see `onKeyUp`).
      e.preventDefault();
      e.stopPropagation();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const delta = (e.shiftKey ? 10 : 1) * RETIME_KEY_STEP * (e.key === "ArrowLeft" ? -1 : 1);
      setTiming(
        stores,
        id,
        e.altKey
          ? { duration: draggedDuration(timing.duration, delta) }
          : { delay: draggedDelay(timing.delay, delta) },
      );
    }
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== " ") return;
    // Not a click on the bar either.
    e.preventDefault();
    togglePlay(stores);
  };

  const end = timing.delay + timing.duration;
  return (
    <>
      <button
        ref={bar}
        type="button"
        data-testid="span"
        aria-label={`${name}: starts at ${formatSeconds(timing.delay)}, lasts ${formatSeconds(timing.duration)}`}
        aria-keyshortcuts="ArrowLeft ArrowRight Alt+ArrowLeft Alt+ArrowRight"
        title="Drag to change when it starts, or drag its end to change how long it lasts"
        className="absolute inset-y-1 cursor-grab rounded-sm bg-time/15 hover:bg-time/25 focus:outline-2 focus:outline-accent active:cursor-grabbing"
        style={spanStyle(span, length)}
        onPointerDown={(e) => press("delay", e)}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onClick={(e) => {
          // A mouse press is handled on pointer up, so a drag doesn't also open.
          if (e.detail === 0) onOpen(true, id);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      />
      <div
        aria-hidden
        data-testid="duration-handle"
        title="Drag to change how long it lasts"
        // Just right of the end, and under the ticks (later in the DOM, and
        // z-10), so a keyframe at the end stays clickable over the handle.
        className="group absolute inset-y-0.5 w-2 cursor-ew-resize"
        style={{ left: `${timeToPercent(end, length)}%` }}
        onPointerDown={(e) => press("duration", e)}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <div className="h-full w-0.5 rounded-full bg-time/50 group-hover:bg-time" />
      </div>
    </>
  );
}

/** Where a span sits along a lane. */
function spanStyle(span: { start: number; end: number }, length: number) {
  const start = timeToPercent(span.start, length);
  const end = timeToPercent(span.end, length);
  return { left: `${start}%`, width: `${Math.max(0, end - start)}%` };
}
