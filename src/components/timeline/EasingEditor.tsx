"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { bezier, named, NAMED_EASINGS } from "@/core/animation/easing";
import { bezierPoints } from "@/core/animation/sample";
import type { Easing, NamedEasing } from "@/core/animation/types";
import { round3 } from "@/core/geometry/num";
import { useEditorStores } from "@/store/react";
import { NumberField, SelectField } from "../panels/fields";

/** Lowest and highest y a curve handle can have (y may overshoot 0–1, for bounce and back easings). */
export const BEZIER_Y_MIN = -0.5;
export const BEZIER_Y_MAX = 1.5;

/** Events that end a handle drag. Losing pointer capture counts: the drag can't go on. */
const END_EVENTS = ["pointerup", "pointercancel", "lostpointercapture"] as const;

const CUSTOM = "cubic-bezier";
const INHERIT = "inherit";
type Choice = NamedEasing | typeof CUSTOM | typeof INHERIT;

const LABELS: Record<NamedEasing, string> = {
  linear: "Linear",
  ease: "Ease",
  "ease-in": "Ease in",
  "ease-out": "Ease out",
  "ease-in-out": "Ease in and out",
};

/** Size of the curve's unit square, in px, and the padding around it (room for overshoot above and below). */
const SIZE = 100;
const PAD_X = 8;
/** Room for y from BEZIER_Y_MIN to BEZIER_Y_MAX, plus a handle's radius, so a handle never leaves the graph. */
const HANDLE_R = 6;
const PAD_Y = SIZE * (BEZIER_Y_MAX - 1) + HANDLE_R + 2;
const WIDTH = SIZE + PAD_X * 2;
const HEIGHT = SIZE + PAD_Y * 2;

/**
 * Picks an easing: a named one, or a custom cubic-bezier edited with two
 * draggable handles or four number fields. x values stay within 0–1, as CSS
 * requires. With `inheritLabel`, it also offers "no easing of its own"
 * (`value` undefined), for keyframes that use the animation's easing.
 */
export function EasingEditor({
  label,
  value,
  onChange,
  inheritLabel,
  inherited,
}: {
  label: string;
  value: Easing | undefined;
  onChange: (value: Easing | undefined) => void;
  inheritLabel?: string;
  /** The easing used when `value` is undefined (the animation's own). */
  inherited?: Easing;
}) {
  const choice: Choice = !value ? INHERIT : value.kind === "named" ? value.name : CUSTOM;
  const options: { value: Choice; label: string }[] = [
    ...(inheritLabel ? [{ value: INHERIT as Choice, label: inheritLabel }] : []),
    ...NAMED_EASINGS.map((name) => ({ value: name as Choice, label: LABELS[name] })),
    { value: CUSTOM, label: "Custom curve" },
  ];
  const choose = (next: Choice) => {
    if (next === INHERIT) onChange(undefined);
    else if (next === CUSTOM) {
      // Start the custom curve from the current one, so nothing jumps.
      const [x1, y1, x2, y2] = bezierPoints(value ?? inherited ?? named("ease"));
      onChange(bezier(x1, y1, x2, y2));
    } else onChange(named(next));
  };

  return (
    <>
      <SelectField label={label} value={choice} options={options} onChange={choose} />
      {value?.kind === "bezier" && <BezierEditor points={value.p} onChange={onChange} />}
    </>
  );
}

function BezierEditor({
  points,
  onChange,
}: {
  points: [number, number, number, number];
  onChange: (value: Easing) => void;
}) {
  const { documents } = useEditorStores();
  const svg = useRef<SVGSVGElement>(null);
  /** Ends the drag in progress (closing its undo step), or null. */
  const endDrag = useRef<(() => void) | null>(null);
  // Removed mid-drag: close the undo step so history doesn't stay paused.
  useEffect(() => () => endDrag.current?.(), []);
  const [x1, y1, x2, y2] = points;
  const set = (index: number, n: number) => {
    const next = [...points] as [number, number, number, number];
    next[index] = n;
    onChange(bezier(...next));
  };

  const toPx = (x: number, y: number) => ({ x: PAD_X + x * SIZE, y: PAD_Y + (1 - y) * SIZE });

  /** Drag a handle: one undo step per drag. */
  const startDrag = (handle: 0 | 1) => (e: ReactPointerEvent<SVGCircleElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);
    endDrag.current?.(); // a drag still open (another pointer) ends first
    documents.getState().beginGesture();
    const move = (event: { clientX: number; clientY: number }) => {
      const box = svg.current?.getBoundingClientRect();
      if (!box || box.width === 0) return;
      // From screen pixels to graph units (the graph may be drawn at another size).
      const px = ((event.clientX - box.left) * WIDTH) / box.width - PAD_X;
      const py = ((event.clientY - box.top) * HEIGHT) / box.height - PAD_Y;
      const x = px / SIZE;
      const y = 1 - py / SIZE;
      const clampedY = round3(Math.min(BEZIER_Y_MAX, Math.max(BEZIER_Y_MIN, y)));
      const next = [...points] as [number, number, number, number];
      next[handle * 2] = round3(x);
      next[handle * 2 + 1] = clampedY;
      onChange(bezier(...next)); // bezier() clamps x to [0, 1]
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      for (const type of END_EVENTS) target.removeEventListener(type, up);
      endDrag.current = null;
      documents.getState().endGesture();
    };
    endDrag.current = up;
    target.addEventListener("pointermove", move);
    for (const type of END_EVENTS) target.addEventListener(type, up);
  };

  const start = toPx(0, 0);
  const end = toPx(1, 1);
  const h1 = toPx(x1, y1);
  const h2 = toPx(x2, y2);
  return (
    <div className="flex flex-col gap-1.5">
      <svg
        ref={svg}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        className="mx-auto touch-none overflow-hidden"
        role="img"
        aria-label={`Easing curve cubic-bezier(${points.join(", ")})`}
      >
        <rect
          x={PAD_X}
          y={PAD_Y}
          width={SIZE}
          height={SIZE}
          className="fill-background stroke-border"
        />
        <line {...lineProps(start, h1)} className="stroke-muted" />
        <line {...lineProps(end, h2)} className="stroke-muted" />
        <path
          d={`M${start.x} ${start.y} C${h1.x} ${h1.y} ${h2.x} ${h2.y} ${end.x} ${end.y}`}
          fill="none"
          strokeWidth={2}
          className="stroke-accent"
        />
        {[h1, h2].map((h, i) => (
          <circle
            key={i}
            cx={h.x}
            cy={h.y}
            r={HANDLE_R}
            data-testid={`bezier-handle-${i + 1}`}
            className="cursor-grab fill-panel stroke-accent"
            strokeWidth={2}
            onPointerDown={startDrag(i as 0 | 1)}
          />
        ))}
      </svg>
      <NumberField label="x1" value={x1} min={0} max={1} step={0.01} onChange={(n) => set(0, n)} />
      <NumberField
        label="y1"
        value={y1}
        min={BEZIER_Y_MIN}
        max={BEZIER_Y_MAX}
        step={0.01}
        onChange={(n) => set(1, n)}
      />
      <NumberField label="x2" value={x2} min={0} max={1} step={0.01} onChange={(n) => set(2, n)} />
      <NumberField
        label="y2"
        value={y2}
        min={BEZIER_Y_MIN}
        max={BEZIER_Y_MAX}
        step={0.01}
        onChange={(n) => set(3, n)}
      />
    </div>
  );
}

const lineProps = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x1: a.x,
  y1: a.y,
  x2: b.x,
  y2: b.y,
});
