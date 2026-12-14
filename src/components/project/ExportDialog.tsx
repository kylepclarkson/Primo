"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EMITTERS, exportProject, fileBaseFor, type Emitter, type ExportFile } from "@/core/export";
import { useDocument } from "@/store/react";
import {
  dialogBackdropClass,
  dialogButtonClass,
  dialogPanelClass,
  dialogPrimaryButtonClass,
  useModalDialog,
} from "../ui/dialog";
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

const button = dialogButtonClass;
const primaryButton = dialogPrimaryButtonClass;
const codeClass =
  "max-h-48 overflow-auto rounded border border-border bg-background p-2 font-mono text-xs leading-relaxed whitespace-pre";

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

  useModalDialog(dialog, onClose);

  // A status message ("Copied …") clears itself after a while.
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), STATUS_MS);
    return () => clearTimeout(timer);
  }, [status]);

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

  // How-to for the built-in formats: one self-contained SVG, or an SVG and a stylesheet.
  const svgName = files.find((f) => f.name.endsWith(".svg"))?.name;
  const cssName = files.find((f) => f.name.endsWith(".css"))?.name;
  const singleFile = formatId === "svg-inline" && svgName !== undefined;

  return (
    <div
      className={dialogBackdropClass}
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
        className={`${dialogPanelClass} max-w-2xl`}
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

        {singleFile && (
          <section aria-labelledby={`${titleId}-usage`} className="flex flex-col gap-1.5">
            <h3 id={`${titleId}-usage`} className="font-semibold">
              Using the file
            </h3>
            <p className="text-muted">
              <code className="font-mono">{svgName}</code> carries its own animation. Open it in a
              browser, or use it wherever an image goes:
            </p>
            <pre className={codeClass}>
              <code>{`<img src="${svgName}" alt="…">`}</code>
            </pre>
            <p className="text-muted">
              It animates the same in <code className="font-mono">&lt;object&gt;</code> or pasted
              inline into HTML. To keep the animation in your own stylesheet instead, export SVG +
              CSS.
            </p>
          </section>
        )}

        {!singleFile && svgName && cssName && (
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
              without animating. For an <code className="font-mono">&lt;img&gt;</code>, export an
              Animated SVG (single file).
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
            {files.length === 1
              ? "Download file"
              : files.length === 2
                ? "Download both files"
                : "Download files"}
          </button>
        </div>
      </div>
    </div>
  );
}
