"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EMITTERS, exportProject, fileBaseFor, type Emitter, type ExportFile } from "@/core/export";
import { useDocument } from "@/store/react";
import { downloadFile } from "./download";

/** Things the dialog needs from the browser. Tests pass their own. */
export interface ExportDialogEnv {
  download?: (fileName: string, content: string, type: string) => void;
  copy?: (text: string) => Promise<void>;
}

const FILE_NAME_MAX = 60;

/** Time between the files of "Download both files": some browsers drop downloads started together. */
export const DOWNLOAD_GAP_MS = 300;

/** How long a status message ("Copied …") stays. */
export const STATUS_MS = 3000;

const button =
  "rounded border border-border px-2.5 py-1 text-foreground hover:bg-background " +
  "focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const primaryButton =
  "rounded bg-accent px-3 py-1 font-medium text-white hover:opacity-90 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const codeClass =
  "max-h-48 overflow-auto rounded border border-border bg-background p-2 font-mono text-xs leading-relaxed whitespace-pre";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const browserCopy = (text: string) => navigator.clipboard.writeText(text);

/**
 * Export the project: pick a format (every emitter in the registry), a file
 * name and whether to include the reduced-motion block, then copy or download
 * each file. `emitters` defaults to the registry; tests pass their own.
 */
export function ExportDialog({
  onClose,
  emitters = EMITTERS,
  env = {},
}: {
  onClose: () => void;
  emitters?: readonly Emitter[];
  env?: ExportDialogEnv;
}) {
  const doc = useDocument((s) => s.doc);
  const fallback = `primo-${doc.projectId}`;
  const [formatId, setFormatId] = useState(emitters[0]?.id ?? "");
  const [reducedMotion, setReducedMotion] = useState(true);
  const [fileName, setFileName] = useState(() => fileBaseFor(doc.name, fallback));
  // Another project (opened while the dialog is up) starts from its own name.
  const [nameFor, setNameFor] = useState(doc.projectId);
  if (nameFor !== doc.projectId) {
    setNameFor(doc.projectId);
    setFileName(fileBaseFor(doc.name, fallback));
  }
  // Each message is a new object, so repeating one restarts its timer.
  const [status, setStatus] = useState<{ text: string } | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const nameId = useId();
  const nameNoteId = useId();

  const download = env.download ?? downloadFile;
  const copy = env.copy ?? browserCopy;
  const fileBase = fileBaseFor(fileName, fallback);

  const result = useMemo((): { files: ExportFile[] } | { error: string } => {
    try {
      return { files: exportProject(doc, formatId, { reducedMotion, fileBase, emitters }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [doc, formatId, reducedMotion, fileBase, emitters]);
  const files = "files" in result ? result.files : [];

  // Focus the dialog when it opens, and give focus back to whatever had it on close.
  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  // A status message ("Copied …") clears itself after a while.
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), STATUS_MS);
    return () => clearTimeout(timer);
  }, [status]);

  // Esc closes the dialog and Tab stays inside it. No key reaches the editor
  // behind it, wherever focus is.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const panel = dialog.current;
      if (!panel) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab") {
        const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        const focus = document.activeElement;
        const inside = focus !== panel && panel.contains(focus);
        if (e.shiftKey && (!inside || focus === first)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (!inside || focus === last)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    // In the capture phase, so it runs before the editor's own key listeners on
    // the window. Stopping the event doesn't stop typing, Space or Enter in the
    // dialog's fields and buttons: those are the browser's default actions.
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const copyFile = async (file: ExportFile) => {
    try {
      await copy(file.content);
      setStatus({ text: `Copied ${file.name}.` });
    } catch {
      setStatus({ text: `Couldn't copy ${file.name}. Select the text and copy it instead.` });
    }
  };

  const downloadAll = () => {
    files.forEach((file, i) => {
      const save = () => download(file.name, file.content, file.mime);
      if (i === 0) save();
      else setTimeout(save, i * DOWNLOAD_GAP_MS);
    });
  };

  // How-to for a format that writes an SVG and a stylesheet (the P0 one).
  const svgName = files.find((f) => f.name.endsWith(".svg"))?.name;
  const cssName = files.find((f) => f.name.endsWith(".css"))?.name;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        // Focusable, so a click on its text keeps focus in the dialog.
        tabIndex={-1}
        className="flex max-h-full w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-panel p-5 text-sm shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="text-base font-semibold">
            Export
          </h2>
          <button type="button" className={button} aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="grid grid-cols-[7rem_1fr] items-center gap-x-3 gap-y-2.5">
          <span className="text-muted" id={`${titleId}-format`}>
            Format
          </span>
          <div
            role="radiogroup"
            aria-labelledby={`${titleId}-format`}
            className="flex flex-wrap gap-3"
          >
            {emitters.map((emitter) => (
              <label key={emitter.id} className="flex items-center gap-1.5">
                <input
                  type="radio"
                  name={`${titleId}-format`}
                  className="accent-accent"
                  value={emitter.id}
                  checked={formatId === emitter.id}
                  onChange={() => setFormatId(emitter.id)}
                />
                {emitter.label}
              </label>
            ))}
          </div>

          <label htmlFor={nameId} className="text-muted">
            File name
          </label>
          <div className="flex min-w-0 flex-col gap-1">
            <input
              id={nameId}
              value={fileName}
              maxLength={FILE_NAME_MAX}
              spellCheck={false}
              aria-describedby={nameNoteId}
              className="w-full min-w-0 rounded border border-border bg-background px-1.5 py-0.5 text-foreground focus:outline-2 focus:outline-accent"
              onChange={(e) => setFileName(e.target.value)}
              onBlur={() => setFileName(fileBase)}
            />
            <span id={nameNoteId} className="text-xs text-muted">
              Saved as {files.map((f) => f.name).join(" and ") || fileBase}
            </span>
          </div>

          <span className="text-muted">Motion</span>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-accent"
              checked={reducedMotion}
              onChange={(e) => setReducedMotion(e.target.checked)}
            />
            Stop animations for visitors who ask for reduced motion
          </label>
        </div>

        {"error" in result ? (
          <p role="alert" className="rounded border border-red-500/50 bg-red-500/10 p-2">
            This project can&apos;t be exported: {result.error}
          </p>
        ) : (
          files.map((file) => (
            <section key={file.name} aria-label={file.name} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate font-mono text-xs font-semibold">{file.name}</h3>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className={button}
                    aria-label={`Copy ${file.name}`}
                    onClick={() => void copyFile(file)}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className={button}
                    aria-label={`Download ${file.name}`}
                    onClick={() => download(file.name, file.content, file.mime)}
                  >
                    Download
                  </button>
                </div>
              </div>
              <pre className={codeClass} tabIndex={0} aria-label={`${file.name} contents`}>
                <code>{file.content}</code>
              </pre>
            </section>
          ))
        )}

        {svgName && cssName && (
          <section aria-labelledby={`${titleId}-usage`} className="flex flex-col gap-1.5">
            <h3 id={`${titleId}-usage`} className="font-semibold">
              Using the files
            </h3>
            <p className="text-muted">
              Paste the contents of <code className="font-mono">{svgName}</code> into your HTML (or
              component) where the drawing should appear, and load{" "}
              <code className="font-mono">{cssName}</code> on the same page:
            </p>
            <pre className={codeClass}>
              <code>{`<link rel="stylesheet" href="${cssName}">\n…\n<!-- contents of ${svgName} -->\n<svg …>…</svg>`}</code>
            </pre>
            <p className="text-muted">
              The SVG must be inline. A stylesheet can&apos;t reach an SVG loaded with{" "}
              <code className="font-mono">&lt;img src&gt;</code> or CSS{" "}
              <code className="font-mono">background-image</code>, so it would show its resting pose
              without animating.
            </p>
          </section>
        )}

        <div className="flex items-center justify-end gap-3">
          <div className="mr-auto flex flex-col gap-0.5">
            <p role="status" aria-live="polite" className="text-muted">
              {status?.text}
            </p>
            {files.length > 1 && (
              <p id={`${titleId}-several`} className="text-xs text-muted">
                Your browser may ask before saving more than one file.
              </p>
            )}
          </div>
          <button
            type="button"
            className={primaryButton}
            disabled={files.length === 0}
            aria-describedby={files.length > 1 ? `${titleId}-several` : undefined}
            onClick={downloadAll}
          >
            {files.length === 2 ? "Download both files" : "Download files"}
          </button>
        </div>
      </div>
    </div>
  );
}
