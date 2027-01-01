"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { formatColor, parseColor } from "@/core/animation/color";
import { isSafeStopColor, safeColor } from "@/core/export/format";
import { round3 } from "@/core/geometry/num";
import { useEditorStores } from "@/store/react";

/**
 * A word that goes before the accessible name of the labelled fields inside
 * (those drawn with `Row`, and names built with `useFieldName`; not
 * `SegmentedField`), while the visible labels stay short. Two gradient
 * editors in one panel use it, so a screen reader hears "Stroke Angle" rather
 * than a second "Angle".
 */
export const FieldPrefix = createContext("");

/** Turns a visible label into the accessible name under the current `FieldPrefix`. */
export function useFieldName(): (label: string) => string {
  const prefix = useContext(FieldPrefix);
  return (label) => (prefix ? `${prefix} ${label}` : label);
}

/**
 * Handlers that make every change made through one control a single undo
 * step: the gesture starts when the control gets focus (or the pointer goes
 * down on it) and ends when it loses focus (or the pointer comes up).
 */
export function useGestureProps() {
  const { documents } = useEditorStores();
  /** Whether this control opened the current gesture (only then may it close it). */
  const open = useRef(false);
  const end = useCallback(() => {
    if (!open.current) return;
    open.current = false;
    documents.getState().endGesture();
  }, [documents]);
  const begin = () => {
    if (open.current) return;
    open.current = true;
    documents.getState().beginGesture();
  };
  /** Undo everything this control changed since it opened the gesture, and close it. */
  const cancel = () => {
    if (!open.current) return;
    open.current = false;
    documents.getState().cancelGesture();
  };
  // A control removed while focused gets no blur (e.g. its shape was deleted):
  // close its gesture so history doesn't stay paused.
  useEffect(() => end, [end]);
  return {
    cancel,
    onFocus: begin,
    onBlur: end,
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      begin();
      // The pointer may be released anywhere, not just over the control. If the
      // control still has focus afterwards, its blur ends the gesture instead.
      const target = e.currentTarget;
      window.addEventListener(
        "pointerup",
        () => {
          if (document.activeElement !== target) end();
        },
        { once: true },
      );
    },
  };
}

const inputClass =
  "w-full min-w-0 rounded border border-border bg-background px-1.5 py-0.5 text-foreground tabular-nums " +
  "focus:outline-2 focus:outline-accent disabled:opacity-50";

function Row({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  const prefix = useContext(FieldPrefix);
  return (
    <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
      {/* Long labels ("Same X and Y") wrap rather than being cut off. */}
      <label
        htmlFor={htmlFor}
        className="min-w-0 leading-tight text-balance break-words text-muted"
      >
        {prefix && <span className="sr-only">{prefix} </span>}
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

/**
 * The `min` to give the browser. Its arrow buttons step from `min`, so a `min`
 * that isn't a multiple of `step` (0.001 with step 1) would step 100 to
 * 99.001. Such a `min` is left off; `NumberField` still enforces it.
 */
export function stepBase(min: number | undefined, step: number): number | undefined {
  if (min === undefined) return undefined;
  const steps = min / step;
  return Math.abs(steps - Math.round(steps)) < 1e-9 ? min : undefined;
}

/**
 * A number input. It keeps what you type while you type, and reports a value
 * only when the text is a number within range; otherwise it shows the stored
 * value again when you leave it.
 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  integer = false,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
}) {
  const id = useId();
  const gesture = useGestureProps();
  const shown = String(round3(value));
  const stepSize = integer ? 1 : step;
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);

  const accept = (raw: string): number | null => {
    if (raw.trim() === "") return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    if (integer && !Number.isInteger(n)) return null;
    if ((min !== undefined && n < min) || (max !== undefined && n > max)) return null;
    return n;
  };

  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        className={inputClass}
        value={editing ? text : shown}
        min={stepBase(min, stepSize)}
        max={max}
        step={stepSize}
        aria-invalid={editing && accept(text) === null}
        onFocus={() => {
          setEditing(true);
          setText(shown);
          gesture.onFocus();
        }}
        onBlur={() => {
          setEditing(false);
          gesture.onBlur();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = accept(e.target.value);
          if (n !== null && n !== value) onChange(n);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      {suffix && <span className="text-muted">{suffix}</span>}
    </Row>
  );
}

/**
 * A one-line text input. It keeps what you type while you type, and reports
 * each change that `accept` allows; otherwise it shows the stored value again
 * when you leave it (unless `onLeave` deals with it). Typing in it, until it
 * loses focus, is one undo step; Escape takes it all back.
 */
export function TextField({
  label,
  value,
  onChange,
  accept = () => true,
  maxLength,
  onDraft,
  onLeave,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  accept?: (value: string) => boolean;
  maxLength?: number;
  /** What's typed, on each change, and null once the field is left. */
  onDraft?: (text: string | null) => void;
  /** The field is left with `text` typed (not by Escape), within the same undo step. */
  onLeave?: (text: string) => void;
}) {
  const id = useId();
  const gesture = useGestureProps();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  /** Set by Escape, so leaving the field then doesn't count as finishing the typing. */
  const cancelled = useRef(false);
  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        type="text"
        className={inputClass}
        value={editing ? text : value}
        maxLength={maxLength}
        aria-invalid={editing && !accept(text)}
        onFocus={() => {
          setEditing(true);
          setText(value);
          cancelled.current = false;
          gesture.onFocus();
        }}
        onBlur={() => {
          setEditing(false);
          onDraft?.(null);
          if (!cancelled.current) onLeave?.(text);
          gesture.onBlur();
        }}
        onChange={(e) => {
          setText(e.target.value);
          onDraft?.(e.target.value);
          if (e.target.value !== value && accept(e.target.value)) onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            cancelled.current = true;
            gesture.cancel();
          }
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
    </Row>
  );
}

/** A slider with its value shown beside it. Each drag is one undo step. */
export function RangeField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  format = (v) => String(round3(v)),
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
}) {
  const id = useId();
  const gesture = useGestureProps();
  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        type="range"
        className="min-w-0 flex-1 accent-accent"
        min={min}
        max={max}
        step={step}
        value={value}
        onFocus={gesture.onFocus}
        onBlur={gesture.onBlur}
        onPointerDown={gesture.onPointerDown}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output htmlFor={id} className="w-10 text-right tabular-nums">
        {format(value)}
      </output>
    </Row>
  );
}

const isValidColor = (value: string): boolean => {
  try {
    safeColor(value, "color");
    return true;
  } catch {
    return false;
  }
};

/**
 * What a color swatch shows for `color`:
 * - `none` for no paint (drawn crossed out);
 * - a `preview` to paint over a checkerboard, so alpha shows, and the opaque
 *   `hex` the system picker opens with (it can't take alpha);
 * - null for a color the editor can't resolve, such as `currentcolor`.
 *
 * The preview is rebuilt from the parsed channels, so it is always plain
 * `#rrggbb` or `rgba()` whatever was typed.
 */
export type Swatch = "none" | { preview: string; hex: string } | null;

export function swatchValue(color: string): Swatch {
  if (color.trim().toLowerCase() === "none") return "none";
  const rgba = parseColor(color);
  if (!rgba) return null;
  return { preview: formatColor(rgba), hex: formatColor({ ...rgba, a: 1 }) };
}

/**
 * A color: a swatch that opens the system picker, plus a text box that takes
 * any color export accepts (hex, rgb(), hsl(), a name, or "none" unless
 * `allowNone` is false, as for a gradient stop).
 */
export function ColorField({
  label,
  value,
  onChange,
  disabled = false,
  allowNone = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  allowNone?: boolean;
}) {
  const id = useId();
  const isValid = allowNone ? isValidColor : isSafeStopColor;
  const gesture = useGestureProps();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const swatch = swatchValue(value);
  const name = useFieldName();

  return (
    <Row label={label} htmlFor={id}>
      {/* The native picker, invisible, over a preview it can't draw itself:
          alpha over a checkerboard, or a cross for no paint. */}
      <span className="primo-checkerboard relative h-6 w-8 shrink-0 overflow-hidden rounded border border-border [--checker-size:8px] has-focus-visible:outline-2 has-focus-visible:outline-accent has-disabled:opacity-50">
        {swatch !== null && swatch !== "none" && (
          <span
            data-testid="swatch-preview"
            className="absolute inset-0"
            style={{ background: swatch.preview }}
          />
        )}
        {swatch === "none" && (
          <svg
            data-testid="swatch-none"
            className="absolute inset-0 h-full w-full text-muted"
            viewBox="0 0 32 24"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <line x1="0" y1="24" x2="32" y2="0" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        )}
        <input
          type="color"
          aria-label={`${name(label)} swatch`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
          value={swatch !== null && swatch !== "none" ? swatch.hex : "#000000"}
          disabled={disabled}
          onFocus={gesture.onFocus}
          onBlur={gesture.onBlur}
          onChange={(e) => onChange(e.target.value)}
        />
      </span>
      <input
        id={id}
        type="text"
        spellCheck={false}
        className={`${inputClass} font-mono text-xs`}
        value={editing ? text : value}
        disabled={disabled}
        aria-invalid={editing && !isValid(text)}
        onFocus={() => {
          setEditing(true);
          setText(value);
          gesture.onFocus();
        }}
        onBlur={() => {
          setEditing(false);
          gesture.onBlur();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const next = e.target.value.trim();
          if (isValid(next) && next !== value) onChange(next);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </Row>
  );
}

export function CheckboxField({
  label,
  checked,
  disabled = false,
  note,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  /** A short explanation shown next to the box (e.g. why it's disabled). */
  note?: string;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const noteId = useId();
  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        className="accent-accent"
        checked={checked}
        disabled={disabled}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      {note && (
        <span id={noteId} className="text-xs text-muted">
          {note}
        </span>
      )}
    </Row>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-b border-border pb-3 last:border-b-0">
      <h3 className="pt-1 pb-0.5 text-ui font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** A drop-down list. Each choice is one undo step. */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <select
        id={id}
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

/**
 * A short row of mutually exclusive choices, as buttons (a radio group).
 * Each choice is one undo step.
 */
export function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
      <span id={id} className="truncate text-muted">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className="flex min-w-0 overflow-hidden rounded border border-border"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className={
              "min-w-0 flex-1 truncate px-1 py-0.5 text-xs not-last:border-r not-last:border-border " +
              "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent " +
              (o.value === value
                ? "bg-accent text-on-accent"
                : "bg-background text-foreground hover:bg-panel")
            }
            onClick={() => {
              if (o.value !== value) onChange(o.value);
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
