"use client";

import { useState } from "react";
import {
  effectiveLength,
  MAX_TIMELINE_LENGTH,
  MIN_TIMELINE_LENGTH,
  timelineLength,
} from "@/core/animation/sample";
import { goToStart, togglePlay } from "@/editor/animation";
import { useDocument, useEditorStores, usePlayback, useUi } from "@/store/react";
import { keepFocus } from "../ui/focus";
import { formatSeconds } from "./labels";

const button =
  "grid h-7 min-w-7 place-items-center rounded px-2 text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-accent aria-pressed:text-on-accent aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent";

/**
 * Go to start, play or pause, loop, auto-key, the playhead time, and the
 * timeline length (automatic or set).
 */
export function Transport() {
  const stores = useEditorStores();
  const playing = usePlayback((s) => s.playing);
  const loop = usePlayback((s) => s.loop);
  const autoKey = useUi((s) => s.autoKey);
  // A boolean, so this doesn't re-render on every frame while playing.
  const atStart = usePlayback((s) => s.time === 0 && !s.playing);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={button}
        onMouseDown={keepFocus}
        aria-label="Go to start (0 s)"
        aria-keyshortcuts="Home"
        // aria-disabled, not disabled, so keyboard focus stays on it once it reaches the start.
        aria-disabled={atStart}
        title="Go to start (0 s) (Home)"
        onClick={() => {
          if (!atStart) goToStart(stores);
        }}
      >
        {/* An icon, not the ⏮ character: some fonts lack it, others draw it as an emoji. */}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="currentColor">
          <rect x="1" y="1.5" width="2" height="9" />
          <path d="M11 1.5v9L4 6z" />
        </svg>
      </button>
      <button
        type="button"
        className={button}
        onMouseDown={keepFocus}
        aria-label={playing ? "Pause" : "Play"}
        aria-keyshortcuts="Space"
        title={playing ? "Pause (Space)" : "Play (Space)"}
        onClick={() => togglePlay(stores)}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <button
        type="button"
        className={button.replace(
          "aria-pressed:bg-accent aria-pressed:text-on-accent",
          "aria-pressed:bg-accent/15 aria-pressed:text-accent",
        )}
        onMouseDown={keepFocus}
        aria-label="Loop"
        aria-pressed={loop}
        title="Loop playback"
        onClick={() => stores.playback.getState().setLoop(!loop)}
      >
        {/* A toggle, not an action: on, it's tinted rather than filled like a primary button. */}
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <path
            d="M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <button
        type="button"
        // Filled in the time colour while on, as a record light is: every pose on the canvas
        // becomes a keyframe. Flex, not the shared grid, which would stack the dot above the word.
        className={`${button
          .replace("grid ", "flex ")
          .replace(
            "aria-pressed:bg-accent aria-pressed:text-on-accent",
            "aria-pressed:bg-time aria-pressed:text-on-time",
          )} shrink-0 items-center gap-1 whitespace-nowrap`}
        onMouseDown={keepFocus}
        aria-pressed={autoKey}
        title="Auto-key: posing the selection on the canvas, or changing its colours and opacity, sets keyframes at the playhead"
        onClick={() => stores.ui.getState().setAutoKey(!autoKey)}
      >
        <span aria-hidden="true">●</span> Auto-key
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
        // Seconds without trailing zeros ("Auto · 7", "Auto · 3.2"); the unit follows the field.
        placeholder={`Auto · ${Number((timelineLength(doc) / 1000).toFixed(2))}`}
        title="Fits the longest animation. Type a length to override."
        className="w-28 rounded border border-border bg-background px-1.5 py-0.5 text-foreground tabular-nums focus:outline-2 focus:outline-accent"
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
