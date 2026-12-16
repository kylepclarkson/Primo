"use client";

import { usePlayback } from "@/store/react";
import { timeToPercent } from "./lane";

/** Width of the label column, shared by the ruler and every track row. */
export const LABEL_COLUMN = "w-36 shrink-0";
/** Where the lanes start, for something laid over all of them: the label column's width. */
export const LANE_INSET = "left-36";

/**
 * The playhead line within one lane. Rows stack, so the lines read as one. The
 * ruler's copy has a head, so the playhead is easy to find and grab.
 * Only this re-renders as the playhead moves.
 */
export function Playhead({ length, head = false }: { length: number; head?: boolean }) {
  const time = usePlayback((s) => s.time);
  return (
    <div
      aria-hidden
      data-testid="playhead"
      className="pointer-events-none absolute inset-y-0 w-px bg-time"
      style={{ left: `${timeToPercent(time, length)}%` }}
    >
      {head && (
        <div className="absolute top-0 left-1/2 h-2 w-2.5 -translate-x-1/2 rounded-b-sm bg-time" />
      )}
    </div>
  );
}
