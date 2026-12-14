"use client";

import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { createDocument, isBlankDocument } from "@/core/model/defaults";
import { PROJECT_NAME_MAX, setName } from "@/core/model/settings";
import type { PrimoDocument } from "@/core/model/types";
import {
  describeProjectError,
  parseProject,
  projectFileName,
  serializeProject,
  withNewProjectId,
} from "@/core/persistence/project-file";
import { PROJECT_FILE_EXTENSION } from "@/core/brand";
import { useDocument, useEditorStores } from "@/store/react";
import { menuItemClass as menuItem, menuPopupClass, useDismiss } from "../ui/menu";
import { downloadFile } from "./download";
import { ReplaceProjectDialog } from "./ReplaceProjectDialog";

/** Things the menu needs from the browser. Tests pass their own. */
export interface ProjectMenuEnv {
  download?: (fileName: string, content: string, type: string) => void;
}

/** A project waiting to replace the current one, and what to do once it has. */
interface PendingReplace {
  doc: PrimoDocument;
  then?: () => void;
}

/**
 * The project's name, and a menu to start a new project, import a project
 * file (replacing this one, or as a copy with a new project id) and export
 * this one as `<name>.primo.json`.
 */
export function ProjectMenu({ env = {} }: { env?: ProjectMenuEnv }) {
  const { documents, ui, playback } = useEditorStores();
  const name = useDocument((s) => s.doc.name);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importAsCopy = useRef(false);
  const [pending, setPending] = useState<PendingReplace | null>(null);

  const download = env.download ?? downloadFile;

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, menu, close);

  /** Swap in another project now. */
  const replace = ({ doc, then }: PendingReplace) => {
    documents.getState().reset(doc);
    // Playback belongs to the old project too (its length override, the playhead).
    playback.getState().reset();
    const view = ui.getState();
    view.setMode("edit");
    // Messages about the old project no longer apply.
    view.dismissNotice();
    view.select([]);
    view.setTool("select");
    view.zoomFit();
    then?.();
  };

  /** Swap in another project: ask first (in a dialog) unless the current one is still blank. */
  const replaceWith = (request: PendingReplace) => {
    if (isBlankDocument(documents.getState().doc)) replace(request);
    else setPending(request);
  };

  const exportCurrent = () => {
    const doc = documents.getState().doc;
    download(projectFileName(doc), serializeProject(doc), "application/json");
  };

  const newProject = () => {
    setOpen(false);
    replaceWith({ doc: createDocument() });
  };

  const chooseFile = (asCopy: boolean) => {
    setOpen(false);
    importAsCopy.current = asCopy;
    fileInput.current?.click();
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = ""; // so choosing the same file again still fires a change
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      ui.getState().setNotice({ kind: "error", message: `Couldn't read "${file.name}".` });
      return;
    }
    const result = parseProject(text);
    if (!result.ok) {
      ui.getState().setNotice({
        kind: "error",
        message: `Couldn't import "${file.name}". ${describeProjectError(result.error)}`,
      });
      return;
    }
    const asCopy = importAsCopy.current;
    const doc = asCopy ? withNewProjectId(result.value) : result.value;
    replaceWith({
      doc,
      then: () =>
        ui.getState().setNotice({
          kind: "info",
          message: asCopy
            ? `Imported a copy of "${doc.name}" with a new project id.`
            : `Imported "${doc.name}".`,
        }),
    });
  };

  const exportJson = () => {
    setOpen(false);
    exportCurrent();
  };

  return (
    <div ref={menu} className="relative flex items-center gap-1">
      <input
        key={name}
        aria-label="Project name"
        defaultValue={name}
        maxLength={PROJECT_NAME_MAX}
        className="w-40 min-w-0 truncate rounded border border-transparent bg-transparent px-1.5 py-0.5 text-foreground hover:border-border focus:border-border focus:bg-background focus:outline-2 focus:outline-accent"
        onBlur={(e) => {
          const value = e.currentTarget.value;
          documents.getState().apply((d) => setName(d, value));
          e.currentTarget.value = documents.getState().doc.name;
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = name;
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      <button
        type="button"
        className="grid h-8 place-items-center rounded px-2 text-foreground hover:bg-background"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Project ▾
      </button>
      {open && (
        <div role="menu" aria-label="Project" className={`${menuPopupClass} top-full left-0 mt-1`}>
          <button type="button" role="menuitem" className={menuItem} onClick={newProject}>
            New project
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => chooseFile(false)}
          >
            Import…
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => chooseFile(true)}
          >
            Import as copy…
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={exportJson}>
            Export project ({PROJECT_FILE_EXTENSION})
          </button>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={`${PROJECT_FILE_EXTENSION},.json,application/json`}
        className="hidden"
        aria-label="Project file"
        onChange={onFile}
      />
      {pending && (
        <ReplaceProjectDialog
          projectName={name}
          fileName={projectFileName(documents.getState().doc)}
          onExport={exportCurrent}
          onCancel={() => setPending(null)}
          onReplace={() => {
            setPending(null);
            replace(pending);
          }}
        />
      )}
    </div>
  );
}
