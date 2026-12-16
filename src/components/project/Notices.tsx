"use client";

import { useEditorStores, useUi } from "@/store/react";

const SAVE_MESSAGES = {
  quota:
    "Browser storage is full, so changes aren't being saved. Download the project file (Project ▾) to keep a copy, or free up space for this site.",
  unavailable:
    "This browser isn't letting Primo save (storage may be disabled, e.g. in a private window). Download the project file (Project ▾) to keep a copy.",
} as const;

const box =
  "pointer-events-auto flex max-w-xl items-start gap-3 rounded-md border px-3 py-2 text-sm shadow-md whitespace-pre-line";
const tone = {
  info: "border-border bg-panel text-foreground",
  warning: "border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100",
  error: "border-red-400 bg-red-50 text-red-950 dark:bg-red-950 dark:text-red-100",
};

/**
 * Messages over the top of the canvas: the latest notice (import result,
 * recovered project), and a warning while autosave is failing. Neither blocks
 * editing.
 */
export function Notices() {
  const { ui } = useEditorStores();
  const notice = useUi((s) => s.notice);
  const problem = useUi((s) => s.saveProblem);
  const hidden = useUi((s) => s.saveProblemHidden);
  // A dismissed save warning comes back if saving works again and then fails again, or
  // from "Not saved" by the project name.
  const saveProblem = hidden ? null : problem;
  if (!notice && !saveProblem) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex flex-col items-center gap-2 px-3">
      {saveProblem && (
        <div role="alert" className={`${box} ${tone.warning}`}>
          <p className="flex-1">{SAVE_MESSAGES[saveProblem]}</p>
          <Dismiss onClick={() => ui.getState().setSaveProblemHidden(true)} />
        </div>
      )}
      {notice && (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={`${box} ${tone[notice.kind]}`}
        >
          <p className="flex-1">{notice.message}</p>
          {notice.action && (
            <button
              type="button"
              className="shrink-0 rounded border border-current px-2 py-0.5 text-xs font-medium"
              onClick={notice.action.run}
            >
              {notice.action.label}
            </button>
          )}
          <Dismiss onClick={() => ui.getState().dismissNotice()} />
        </div>
      )}
    </div>
  );
}

function Dismiss({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Dismiss"
      className="-mr-1 rounded px-1 leading-none opacity-70 hover:opacity-100"
      onClick={onClick}
    >
      ×
    </button>
  );
}
