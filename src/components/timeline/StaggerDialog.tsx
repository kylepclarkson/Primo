"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { MAX_TIMELINE_LENGTH } from "@/core/animation/sample";
import type { StaggerOrder } from "@/core/animation/stagger";
import { staggerLayers } from "@/editor/animation";
import { useEditorStores } from "@/store/react";
import {
  dialogBackdropClass,
  dialogButtonClass,
  dialogPanelClass,
  dialogPrimaryButtonClass,
  useModalDialog,
} from "../ui/dialog";
import { formatSeconds } from "./labels";

/** The time between starts a new dialog suggests, in ms. */
export const DEFAULT_STAGGER_STEP = 100;

const ORDERS: { value: StaggerOrder; label: string }[] = [
  { value: "layers", label: "Top layer first" },
  { value: "selection", label: "The order you selected them in" },
];

const inputClass =
  "w-24 rounded border border-border bg-background px-1.5 py-0.5 text-foreground tabular-nums " +
  "focus:outline-2 focus:outline-accent disabled:opacity-50";

/** A whole number of ms from 0 to the timeline's limit, or null. */
function parseStep(text: string): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= MAX_TIMELINE_LENGTH ? n : null;
}

/**
 * Start the selected animated layers one after another: a fixed time apart,
 * or each when the one before ends, in layer or selection order. One undo step.
 */
export function StaggerDialog({
  count,
  start,
  onClose,
}: {
  /** How many animated layers are selected. */
  count: number;
  /** The earliest delay among them, where the first one will start. */
  start: number;
  onClose: () => void;
}) {
  const stores = useEditorStores();
  const [order, setOrder] = useState<StaggerOrder>("layers");
  const [afterPrevious, setAfterPrevious] = useState(false);
  const [stepText, setStepText] = useState(String(DEFAULT_STAGGER_STEP));
  const dialog = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const stepId = useId();
  const orderId = useId();
  useModalDialog(dialog, onClose);

  const step = parseStep(stepText);
  const valid = afterPrevious || step !== null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    staggerLayers(stores, { order, afterPrevious, step: step ?? 0 });
    onClose();
  };

  return (
    <div
      className={dialogBackdropClass}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${dialogPanelClass} max-w-md`}
        onSubmit={submit}
      >
        <h2 id={titleId} className="text-base font-semibold">
          Stagger layers
        </h2>
        <p className="text-muted">
          The {count} selected animated layers will start one after another, the first at{" "}
          {formatSeconds(start)}. Only their delays change.
        </p>

        <div className="grid grid-cols-[7rem_1fr] items-center gap-x-3 gap-y-2.5">
          <span className="text-muted" id={orderId}>
            Order
          </span>
          <div role="radiogroup" aria-labelledby={orderId} className="flex flex-col gap-1">
            {ORDERS.map((o) => (
              <label key={o.value} className="flex items-center gap-1.5">
                <input
                  type="radio"
                  name={orderId}
                  className="accent-accent"
                  value={o.value}
                  checked={order === o.value}
                  onChange={() => setOrder(o.value)}
                />
                {o.label}
              </label>
            ))}
          </div>

          <label htmlFor={stepId} className="text-muted">
            Time between starts
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id={stepId}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_TIMELINE_LENGTH}
              step={50}
              value={stepText}
              disabled={afterPrevious}
              aria-invalid={!afterPrevious && step === null}
              className={inputClass}
              onChange={(e) => setStepText(e.target.value)}
            />
            <span className="text-muted">ms</span>
          </div>

          <span />
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-accent"
              checked={afterPrevious}
              onChange={(e) => setAfterPrevious(e.target.checked)}
            />
            Start each when the one before it ends
          </label>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className={dialogButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={dialogPrimaryButtonClass} disabled={!valid}>
            Stagger
          </button>
        </div>
      </form>
    </div>
  );
}
