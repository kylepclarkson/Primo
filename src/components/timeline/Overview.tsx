"use client";

import {
  memo,
  useCallback,
  useMemo,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { isAncestorOf } from "@/core/model/selectors";
import type { NodeId } from "@/core/model/types";
import { scrubTo } from "@/editor/animation";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import type { KeyframeRef } from "@/store/ui-store";
import { keepFocus } from "../ui/focus";
import { formatSeconds, PROP_LABELS } from "./labels";
import { timeAtPointer, timeToPercent } from "./lane";
import { overviewRows, type OverviewRow } from "./overview-rows";
import { LABEL_COLUMN, LANE_INSET, Playhead } from "./Playhead";

/** Indent per group level, in px. */
const INDENT_PX = 12;

/**
 * Every animated layer at once, a row each, with when it runs and its
 * keyframes: to see when things happen relative to each other. Clicking a
 * row, or one of its keyframes, opens that layer's tracks. `onOpen` is told
 * whether it was a keyboard click, so focus can follow.
 */
export function Overview({ length, onOpen }: { length: number; onOpen(keyboard: boolean): void }) {
  const stores = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const collapsed = useUi((s) => s.collapsedGroups);
  const selection = useUi((s) => s.selection);
  const rows = useMemo(() => overviewRows(doc, collapsed), [doc, collapsed]);

  const open = useCallback(
    (e: MouseEvent, id: NodeId, keyframe?: KeyframeRef) => {
      const ui = stores.ui.getState();
      ui.select([id]);
      ui.setTimelineOverview(false);
      if (keyframe) ui.selectKeyframe(keyframe);
      onOpen(e.detail === 0);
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

/** One layer: its name (a button that opens its tracks), when it runs, and its keyframes. */
const Row = memo(function Row({
  row,
  name,
  selected,
  length,
  onOpen,
}: {
  row: OverviewRow;
  name: string;
  selected: boolean;
  length: number;
  onOpen(e: MouseEvent, id: NodeId, keyframe?: KeyframeRef): void;
}) {
  const stores = useEditorStores();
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
          onClick={(e) => onOpen(e, row.id)}
        >
          {name}
        </button>
      </div>
      <div
        className="relative h-full flex-1 border-b border-border/50"
        onPointerDown={onLanePointerDown}
      >
        {row.span && (
          <div
            aria-hidden
            data-testid="span"
            className={`absolute inset-y-1 cursor-pointer rounded-sm ${
              row.collapsed ? "border border-dashed border-time/60 bg-time/10" : "bg-time/15"
            }`}
            style={spanStyle(row.span, length)}
            onClick={(e) => onOpen(e, row.id)}
          />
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
              onClick={(e) => onOpen(e, tick.keyframe.nodeId, tick.keyframe)}
            />
          );
        })}
      </div>
    </div>
  );
});

/** Where a span sits along a lane. */
function spanStyle(span: { start: number; end: number }, length: number) {
  const start = timeToPercent(span.start, length);
  const end = timeToPercent(span.end, length);
  return { left: `${start}%`, width: `${Math.max(0, end - start)}%` };
}
