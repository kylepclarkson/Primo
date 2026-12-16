"use client";

import { useCallback, useId, useRef, useState, type ChangeEvent } from "react";
import { createDocument } from "@/core/model/defaults";
import { PROJECT_NAME_MAX, setName } from "@/core/model/settings";
import {
  describeProjectError,
  parseProject,
  projectFileName,
  serializeProject,
  withNewProjectId,
} from "@/core/persistence/project-file";
import { PROJECT_FILE_EXTENSION } from "@/core/brand";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import { menuItemClass as menuItem, menuPopupClass, useDismiss } from "../ui/menu";
import { downloadFile } from "./download";
import { EXAMPLES, useOpenExample } from "./examples";
import { ProjectsDialog } from "./ProjectsDialog";
import { SaveStatus } from "./SaveStatus";

/** Things the menu needs from the browser. Tests pass their own. */
export interface ProjectMenuEnv {
  download?: (fileName: string, content: string, type: string) => void;
}

/**
 * The project's name, and a menu to start a new project, open the Projects
 * dialog, open a project file (keeping its project id, or as a copy with a
 * new one), download this one as `<name>.primo.json`, or start from an
 * example. New, Open and the examples start another project in the library
 * once the open one is saved; if it can't be saved, it stays open and a
 * notice says why.
 */
export function ProjectMenu({ env = {} }: { env?: ProjectMenuEnv }) {
  const { documents, ui, library } = useEditorStores();
  const name = useDocument((s) => s.doc.name);
  const projectsOpen = useUi((s) => s.projectsOpen);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importAsCopy = useRef(false);
  const hintId = useId();
  const examplesId = useId();
  const openExample = useOpenExample();

  const download = env.download ?? downloadFile;

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, menu, close);

  /** Show why the open project was kept (it couldn't be saved). */
  const refused = (error: string) => ui.getState().setNotice({ kind: "error", message: error });

  const newProject = async () => {
    setOpen(false);
    const result = await library.create(createDocument(), { save: false });
    if (!result.ok) refused(result.error);
  };

  const showProjects = () => {
    setOpen(false);
    ui.getState().setProjectsOpen(true);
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
        message: `Couldn't open "${file.name}". ${describeProjectError(result.error)}`,
      });
      return;
    }
    const asCopy = importAsCopy.current;
    const doc = asCopy ? withNewProjectId(result.value) : result.value;
    const created = await library.create(doc, { save: true });
    if (!created.ok) {
      refused(created.error);
      return;
    }
    ui.getState().setNotice({
      kind: "info",
      message: asCopy
        ? `Opened a copy of "${doc.name}" with a new project id.`
        : `Opened "${doc.name}".`,
    });
  };

  const downloadProjectFile = () => {
    setOpen(false);
    const doc = documents.getState().doc;
    download(projectFileName(doc), serializeProject(doc), "application/json");
  };

  return (
    // It may shrink: the project name truncates before anything else in the toolbar gives way.
    <div ref={menu} className="relative flex min-w-0 items-center gap-1">
      <input
        key={name}
        aria-label="Project name"
        defaultValue={name}
        maxLength={PROJECT_NAME_MAX}
        title={`${name}. Click to rename.`}
        className="w-40 min-w-16 shrink truncate rounded border border-transparent bg-transparent px-1.5 py-0.5 text-foreground hover:border-border focus:border-border focus:bg-background focus:outline-2 focus:outline-accent"
        onBlur={(e) => {
          const value = e.currentTarget.value;
          // An emptied name keeps the old one rather than becoming "Untitled".
          if (value.trim() !== "") documents.getState().apply((d) => setName(d, value));
          e.currentTarget.value = documents.getState().doc.name;
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = name;
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      {/* Inside the menu's container, so not "outside" it: it closes the menu itself. */}
      <SaveStatus onShowProblem={close} />
      <button
        type="button"
        className="grid h-8 shrink-0 place-items-center rounded px-2 whitespace-nowrap text-foreground hover:bg-background"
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
          className={`${menuPopupClass} top-full left-0 mt-1 min-w-68`}
        >
          <button type="button" role="menuitem" className={menuItem} onClick={newProject}>
            New project
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={showProjects}>
            Projects…
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => chooseFile(false)}
          >
            Open project file…
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => chooseFile(true)}
          >
            Open project file as a copy…
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            // The hint describes the item rather than being part of its name.
            aria-label="Download project file"
            aria-describedby={hintId}
            onClick={downloadProjectFile}
          >
            Download project file
            <span id={hintId} className="block text-xs text-muted">
              {PROJECT_FILE_EXTENSION}, to open in Primo later
            </span>
          </button>
          <div role="separator" className="my-1 border-t border-border" />
          <div role="group" aria-labelledby={examplesId}>
            <div id={examplesId} className="px-3 py-1 text-xs text-muted">
              New from example
            </div>
            {EXAMPLES.map((example) => (
              <button
                key={example.id}
                type="button"
                role="menuitem"
                className={menuItem}
                onClick={() => {
                  setOpen(false);
                  void openExample(example);
                }}
              >
                {example.title}
              </button>
            ))}
          </div>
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
      {projectsOpen && (
        <ProjectsDialog download={download} onClose={() => ui.getState().setProjectsOpen(false)} />
      )}
    </div>
  );
}
