"use client";

import { useId, useRef, useState } from "react";
import {
  dialogBackdropClass,
  dialogButtonClass,
  dialogPanelClass,
  dialogPrimaryButtonClass,
  useModalDialog,
} from "../ui/dialog";

/**
 * Asks before the current project is replaced (New project, Import). The
 * browser keeps only one project, so this offers to export it first.
 *
 * Exporting doesn't replace anything by itself: a page can't tell whether the
 * download was saved (the user may cancel a Save dialog), so the dialog stays
 * open and asks again once the file is out. Cancel has focus, so Enter or Esc
 * never loses work.
 */
export function ReplaceProjectDialog({
  projectName,
  fileName,
  onExport,
  onReplace,
  onCancel,
}: {
  projectName: string;
  /** The project file's name, as Export writes it. */
  fileName: string;
  /** Download the current project. */
  onExport: () => void;
  onReplace: () => void;
  onCancel: () => void;
}) {
  const [exported, setExported] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();
  useModalDialog(dialog, onCancel, cancel);

  const exportNow = () => {
    onExport();
    setExported(true);
    // The button that had focus may be gone; keep focus on the safe choice.
    cancel.current?.focus();
  };

  return (
    <div
      className={dialogBackdropClass}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        className={`${dialogPanelClass} max-w-md`}
      >
        <h2 id={titleId} className="text-base font-semibold">
          Replace this project?
        </h2>
        {exported ? (
          <p id={textId} role="status" className="text-foreground">
            Check that &ldquo;{fileName}&rdquo; was saved, then replace the project. If the download
            didn&rsquo;t finish, download it again.
          </p>
        ) : (
          <p id={textId} className="text-foreground">
            &ldquo;{projectName}&rdquo; is only saved in this browser. Replacing it can&rsquo;t be
            undone. Export it first to keep a copy you can import later.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancel} type="button" className={dialogButtonClass} onClick={onCancel}>
            Cancel
          </button>
          {exported ? (
            <>
              <button type="button" className={dialogButtonClass} onClick={exportNow}>
                Download again
              </button>
              <button type="button" className={dialogPrimaryButtonClass} onClick={onReplace}>
                Replace project
              </button>
            </>
          ) : (
            <>
              <button type="button" className={dialogButtonClass} onClick={onReplace}>
                Replace without saving
              </button>
              <button type="button" className={dialogPrimaryButtonClass} onClick={exportNow}>
                Export project first
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
