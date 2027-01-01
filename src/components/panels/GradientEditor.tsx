"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  addStop,
  MAX_STOPS,
  MIN_STOPS,
  moveStop,
  patchStop,
  removeStop,
  SPREADS,
  type Gradient,
  type GradientStop,
  type Spread,
  type StopEdit,
  type StopRemap,
} from "@/core/model/paint";
import { useEditorStores } from "@/store/react";
import { ColorField, NumberField, RangeField, SelectField, useFieldName } from "./fields";

/** Angle presets, clockwise from left → right. */
const ANGLES: readonly { angle: number; arrow: string }[] = [
  { angle: 0, arrow: "→" },
  { angle: 45, arrow: "↘" },
  { angle: 90, arrow: "↓" },
  { angle: 135, arrow: "↙" },
  { angle: 180, arrow: "←" },
  { angle: 225, arrow: "↖" },
  { angle: 270, arrow: "↑" },
  { angle: 315, arrow: "↗" },
];

const SPREAD_LABELS: Record<Spread, string> = { pad: "Pad", reflect: "Reflect", repeat: "Repeat" };

/** Keyboard step for a stop, in percent (Shift: ten times as far). */
const KEY_STEP = 1;

/** An angle in [0, 360). */
const toTurn = (degrees: number) => ((degrees % 360) + 360) % 360;

const percent = (fraction: number) => Math.round(fraction * 1000) / 10;

/** A stop's color in CSS, with its opacity (for the preview bar). */
const cssStop = (s: GradientStop) =>
  s.opacity >= 1 ? s.color : `color-mix(in srgb, ${s.color} ${percent(s.opacity)}%, transparent)`;

const CHECKERBOARD = "repeating-conic-gradient(#d4d4d8 0 25%, #fafafa 0 50%) 0 0 / 8px 8px";

/**
 * Edits a gradient fill or stroke: a bar with its stops on it (drag a stop to move it,
 * click the bar to add one, Delete removes the focused one), the selected
 * stop's color, opacity and position, the direction (linear) or circle
 * (radial), and the spread. Every change is one undo step. Inside a
 * `FieldPrefix`, every control's accessible name starts with it.
 */
export function GradientEditor({
  gradient,
  onChange,
}: {
  gradient: Gradient;
  onChange: (after: Gradient, remap: StopRemap | null) => void;
}) {
  const { documents } = useEditorStores();
  const name = useFieldName();
  const [selectedRaw, setSelected] = useState(0);
  const selected = Math.min(selectedRaw, gradient.stops.length - 1);
  const stop = gradient.stops[selected];
  const bar = useRef<HTMLDivElement>(null);
  /** The stop being dragged, if any. */
  const dragging = useRef<number | null>(null);
  /** Whether the bar opened the current gesture (only then may it close it). */
  const open = useRef(false);

  const begin = () => {
    if (open.current) return;
    open.current = true;
    documents.getState().beginGesture();
  };
  const end = useCallback(() => {
    if (!open.current) return;
    open.current = false;
    documents.getState().endGesture();
  }, [documents]);
  // Removed mid-gesture (e.g. the paint switched to solid): close the gesture.
  useEffect(() => end, [end]);

  const within = (el: EventTarget | null) => el instanceof Node && !!bar.current?.contains(el);

  /** Set when a key removed the focused stop: focus then moves to the selected one. */
  const refocus = useRef(false);

  // Keep the keyboard on the selected stop when an edit reorders or removes stops.
  useEffect(() => {
    const handles = bar.current?.querySelectorAll<HTMLElement>("[data-stop]");
    const keep = refocus.current || within(document.activeElement);
    refocus.current = false;
    if (handles && keep && document.activeElement !== handles[selected]) {
      handles[selected]?.focus();
    }
  });

  const commit = (edit: StopEdit | null) => {
    if (!edit) return;
    setSelected(edit.index);
    if (dragging.current !== null) dragging.current = edit.index;
    onChange(edit.gradient, edit.remap);
  };

  const offsetAt = (clientX: number) => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // A field elsewhere that still has focus would close its gesture when it
    // blurs, mid-drag, taking this one with it (gestures don't nest): blur it
    // first, so the drag is one undo step of its own.
    const active = document.activeElement;
    if (active instanceof HTMLElement && !within(active)) active.blur();
    begin();
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-stop]");
    if (handle) {
      const index = Number(handle.dataset.stop);
      setSelected(index);
      dragging.current = index;
    } else {
      // A click on the bar adds a stop there (and lets you drag it straight away).
      const edit = addStop(gradient, offsetAt(e.clientX));
      dragging.current = edit ? edit.index : null;
      commit(edit);
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragging.current === null) return;
    commit(moveStop(gradient, dragging.current, offsetAt(e.clientX)));
  };

  const onPointerUp = () => {
    dragging.current = null;
    if (!within(document.activeElement)) end();
  };

  const onHandleKey = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = (e.shiftKey ? 10 : 1) * KEY_STEP;
    let edit: StopEdit | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      edit = moveStop(gradient, index, (percent(gradient.stops[index].offset) - step) / 100);
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      edit = moveStop(gradient, index, (percent(gradient.stops[index].offset) + step) / 100);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      edit = removeStop(gradient, index);
      // Its button goes away (with no blur), so focus moves to the next selected stop.
      refocus.current = edit !== null;
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    commit(edit);
  };

  const background = [
    `linear-gradient(to right, ${gradient.stops
      .map((s) => `${cssStop(s)} ${percent(s.offset)}%`)
      .join(", ")})`,
    CHECKERBOARD,
  ].join(", ");

  const set = (patch: Partial<Gradient>) => onChange({ ...gradient, ...patch } as Gradient, null);

  return (
    <>
      <div className="flex flex-col gap-1">
        <div
          ref={bar}
          role="group"
          aria-label={name("Gradient stops")}
          title={
            gradient.stops.length < MAX_STOPS ? "Click to add a stop; drag a stop to move it" : ""
          }
          className="relative mx-2 my-1 h-5 cursor-copy touch-none rounded border border-border"
          style={{ background }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onFocus={begin}
          onBlur={(e) => {
            if (!within(e.relatedTarget)) end();
          }}
        >
          {gradient.stops.map((s, i) => (
            <button
              key={i}
              type="button"
              data-stop={i}
              aria-label={name(`Stop ${i + 1} at ${percent(s.offset)}%`)}
              aria-pressed={i === selected}
              title="Drag to move; Delete removes it"
              className={
                "absolute top-1/2 h-6 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rounded-sm border-2 " +
                "shadow focus-visible:outline-2 focus-visible:outline-accent " +
                (i === selected ? "z-10 border-accent" : "border-white")
              }
              style={{ left: `${percent(s.offset)}%`, background: s.color }}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => onHandleKey(e, i)}
            />
          ))}
        </div>
      </div>
      <ColorField
        label="Stop color"
        allowNone={false}
        value={stop.color}
        onChange={(color) => onChange(patchStop(gradient, selected, { color }), null)}
      />
      <RangeField
        label="Stop opacity"
        value={stop.opacity}
        min={0}
        max={1}
        step={0.01}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(opacity) => onChange(patchStop(gradient, selected, { opacity }), null)}
      />
      <NumberField
        label="Stop position"
        value={percent(stop.offset)}
        min={0}
        max={100}
        suffix="%"
        onChange={(p) => commit(moveStop(gradient, selected, p / 100))}
      />
      <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
        <span />
        <div className="flex gap-1.5">
          <button
            type="button"
            className="rounded border border-border px-2 py-0.5 whitespace-nowrap text-foreground hover:bg-background disabled:opacity-40 disabled:hover:bg-transparent"
            aria-label={name("Add stop")}
            disabled={gradient.stops.length >= MAX_STOPS}
            onClick={() => {
              // Halfway to the next stop (or, from the last one, to the one before).
              const other = gradient.stops[selected + 1] ?? gradient.stops[selected - 1];
              const at = (stop.offset + other.offset) / 2;
              commit(addStop(gradient, at));
            }}
          >
            Add
          </button>
          <button
            type="button"
            className="rounded border border-border px-2 py-0.5 whitespace-nowrap text-foreground hover:bg-background disabled:opacity-40 disabled:hover:bg-transparent"
            aria-label={name("Remove stop")}
            disabled={gradient.stops.length <= MIN_STOPS}
            onClick={() => commit(removeStop(gradient, selected))}
          >
            Remove
          </button>
        </div>
      </div>
      {gradient.kind === "linear" ? (
        <>
          <NumberField
            label="Angle"
            value={gradient.angle}
            suffix="°"
            onChange={(angle) => set({ angle: toTurn(angle) })}
          />
          <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
            <span />
            <div className="flex flex-wrap gap-0.5" role="group" aria-label={name("Angle presets")}>
              {ANGLES.map(({ angle, arrow }) => (
                <button
                  key={angle}
                  type="button"
                  aria-label={name(`Angle ${angle}°`)}
                  aria-pressed={toTurn(gradient.angle) === angle}
                  title={`${angle}°`}
                  className="grid h-6 w-6 place-items-center rounded text-foreground hover:bg-background aria-pressed:bg-accent aria-pressed:text-on-accent"
                  onClick={() => set({ angle })}
                >
                  {arrow}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <RadialFields gradient={gradient} onChange={(g) => onChange(g, null)} />
          {/* A linear gradient always reaches the shape's corners, so spread only shows on a radial one. */}
          <SelectField
            label="Spread"
            value={gradient.spread}
            options={SPREADS.map((value) => ({ value, label: SPREAD_LABELS[value] }))}
            onChange={(spread) => set({ spread })}
          />
        </>
      )}
    </>
  );
}

/** Largest radius the field accepts, in percent of the shape's longer side. */
const RADIUS_MAX = 1000;

function RadialFields({
  gradient,
  onChange,
}: {
  gradient: Extract<Gradient, { kind: "radial" }>;
  onChange: (gradient: Gradient) => void;
}) {
  const focus = gradient.focus ?? gradient.center;
  const field = (label: string, value: number, apply: (fraction: number) => Gradient) => (
    <NumberField
      label={label}
      value={percent(value)}
      min={0}
      max={100}
      suffix="%"
      onChange={(p) => onChange(apply(p / 100))}
    />
  );
  return (
    <>
      {field("Center X", gradient.center.x, (x) => ({
        ...gradient,
        center: { ...gradient.center, x },
      }))}
      {field("Center Y", gradient.center.y, (y) => ({
        ...gradient,
        center: { ...gradient.center, y },
      }))}
      <NumberField
        label="Radius"
        value={percent(gradient.radius)}
        min={0}
        max={RADIUS_MAX}
        suffix="%"
        onChange={(p) => onChange({ ...gradient, radius: p / 100 })}
      />
      {field("Focus X", focus.x, (x) => ({ ...gradient, focus: { ...focus, x } }))}
      {field("Focus Y", focus.y, (y) => ({ ...gradient, focus: { ...focus, y } }))}
    </>
  );
}
