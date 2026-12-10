"use client";

import { useState } from "react";
import {
  effectiveLength,
  MAX_TIMELINE_LENGTH,
  MIN_TIMELINE_LENGTH,
  timelineLength,
} from "@/core/animation/sample";
import { togglePlay } from "@/editor/animation";
import { useDocument, useEditorStores, usePlayback } from "@/store/react";
import { formatSeconds } from "./labels";

const button =
  "grid h-7 min-w-7 place-items-center rounded px-2 text-foreground hover:bg-background aria-pressed:bg-accent aria-pressed:text-white";

/** Play or pause, loop, the playhead time, and the timeline length (automatic or set). */
export function Transport() {
  const stores = useEditorStores();
  const playing = usePlayback((s) => s.playing);
  const loop = usePlayback((s) => s.loop);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={button}
        aria-label={playing ? "Pause" : "Play"}
        aria-keyshortcuts="Space"
        title={playing ? "Pause (Space)" : "Play (Space)"}
        onClick={() => togglePlay(stores)}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <button
        type="button"
        className={button}
        aria-label="Loop"
        aria-pressed={loop}
        title="Loop"
        onClick={() => stores.playback.getState().setLoop(!loop)}
      >
        ⟲
      </button>
      <TimeReadout />
      <LengthField />
    </div>
  );
}

/** The playhead time. Its own component, so only it re-renders every frame. */
function TimeReadout() {
  const time = usePlayback((s) => s.time);
  const doc = useDocument((s) => s.doc);
  const override = usePlayback((s) => s.lengthOverride);
  return (
    <span className="w-28 text-muted tabular-nums" aria-label="Playhead time">
      {formatSeconds(time)} / {formatSeconds(effectiveLength(doc, override))}
    </span>
  );
}

/** Timeline length in seconds. Empty means automatic (the longest animation). */
function LengthField() {
  const { playback } = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const override = usePlayback((s) => s.lengthOverride);
  const [text, setText] = useState<string | null>(null);
  const shown = override === null ? "" : String(override / 1000);

  const commit = (raw: string) => {
    setText(null);
    const trimmed = raw.trim();
    if (trimmed === "") return playback.getState().setLengthOverride(null);
    const ms = Number(trimmed) * 1000;
    if (Number.isFinite(ms) && ms >= MIN_TIMELINE_LENGTH && ms <= MAX_TIMELINE_LENGTH) {
      playback.getState().setLengthOverride(ms);
    }
  };

  return (
    <label className="flex items-center gap-1 text-muted">
      Length
      <input
        type="text"
        inputMode="decimal"
        aria-label="Timeline length in seconds"
        placeholder={`Auto (${(timelineLength(doc) / 1000).toFixed(2)})`}
        className="w-24 rounded border border-border bg-background px-1.5 py-0.5 text-foreground focus:outline-2 focus:outline-accent"
        value={text ?? shown}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setText(null);
            e.currentTarget.blur();
          }
        }}
      />
      s
    </label>
  );
}
