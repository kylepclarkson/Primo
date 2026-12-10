"use client";

import { usePlayback } from "@/store/react";
import { timeToPercent } from "./lane";

/** Width of the label column, shared by the ruler and every track row. */
export const LABEL_COLUMN = "w-36 shrink-0";

/**
 * The playhead line within one lane. Rows stack, so the lines read as one.
 * Only this re-renders as the playhead moves.
 */
export function Playhead({ length }: { length: number }) {
  const time = usePlayback((s) => s.time);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0 w-px bg-red-500"
      style={{ left: `${timeToPercent(time, length)}%` }}
    />
  );
}
