"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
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
import { downloadFile } from "./download";

const menuItem =
  "block w-full rounded px-3 py-1.5 text-left text-foreground hover:bg-background focus:bg-background focus:outline-none";

/** Things the menu needs from the browser. Tests pass their own. */
export interface ProjectMenuEnv {
  confirm?: (message: string) => boolean;
  download?: (fileName: string, content: string, type: string) => void;
}

const REPLACE_MESSAGE = "Replace the current project? It is only saved in this browser.";

/**
 * The project's name, and a menu to start a new project, import a project
 * file (replacing this one, or as a copy with a new project id) and export
 * this one as `<name>.primo.json`.
 */
export function ProjectMenu({ env = {} }: { env?: ProjectMenuEnv }) {
  const { documents, ui } = useEditorStores();
  const name = useDocument((s) => s.doc.name);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importAsCopy = useRef(false);

  const confirm = env.confirm ?? ((message: string) => window.confirm(message));
  const download = env.download ?? downloadFile;

  // Close on a click outside, or Esc.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [open]);

  /** Swap in another project: ask first unless the current one is still blank. */
  const replaceWith = (doc: PrimoDocument): boolean => {
    if (!isBlankDocument(documents.getState().doc) && !confirm(REPLACE_MESSAGE)) return false;
    documents.getState().reset(doc);
    const view = ui.getState();
    // Messages about the old project no longer apply.
    view.dismissNotice();
    view.select([]);
    view.setTool("select");
    view.zoomFit();
    return true;
  };

  const newProject = () => {
    setOpen(false);
    replaceWith(createDocument());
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
    const doc = importAsCopy.current ? withNewProjectId(result.value) : result.value;
    if (replaceWith(doc)) {
      ui.getState().setNotice({
        kind: "info",
        message: importAsCopy.current
          ? `Imported a copy of "${doc.name}" with a new project id.`
          : `Imported "${doc.name}".`,
      });
    }
  };

  const exportJson = () => {
    setOpen(false);
    const doc = documents.getState().doc;
    download(projectFileName(doc), serializeProject(doc), "application/json");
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
        <div
          role="menu"
          aria-label="Project"
          className="absolute top-full left-0 z-20 mt-1 w-56 rounded-md border border-border bg-panel p-1 shadow-lg"
        >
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
    </div>
  );
}
