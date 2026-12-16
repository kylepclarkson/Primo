"use client";

import { useEditorStores, useUi } from "@/store/react";

const TIP = "Saved in this browser. Download a project file to keep a copy elsewhere.";

/**
 * Whether the open project is saved: "Saving…" while a change waits or is
 * being written, then "Saved". When saving fails it reads "Not saved", and
 * brings back the warning that says why (`onShowProblem` runs first, so a
 * menu it sits in can close). Screen readers hear each change of state, not
 * each keystroke: the text only changes with the state.
 */
export function SaveStatus({ onShowProblem }: { onShowProblem?: () => void }) {
  const { ui } = useEditorStores();
  const status = useUi((s) => s.saveStatus);
  const failed = useUi((s) => s.saveProblem !== null || s.saveStatus === "failed");
  return (
    <span aria-live="polite" className="shrink-0 text-xs whitespace-nowrap">
      {failed ? (
        <button
          type="button"
          title="Show why"
          className="rounded px-1 font-medium text-amber-700 underline-offset-2 hover:underline dark:text-amber-400"
          onClick={() => {
            onShowProblem?.();
            ui.getState().setSaveProblemHidden(false);
          }}
        >
          Not saved
        </button>
      ) : status === "pending" ? (
        <span title={TIP} className="px-1 text-muted">
          Saving…
        </span>
      ) : status === "saved" ? (
        <span title={TIP} className="px-1 text-muted">
          Saved
        </span>
      ) : null}
    </span>
  );
}
