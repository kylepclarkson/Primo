"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createDocument } from "@/core/model/defaults";
import { PROJECT_NAME_MAX } from "@/core/model/settings";
import type { ProjectRecord, ProjectSummary } from "@/store/project-db";
import { useEditorStores } from "@/store/react";
import {
  dialogBackdropClass,
  dialogButtonClass,
  dialogPanelClass,
  dialogPrimaryButtonClass,
  useModalDialog,
} from "../ui/dialog";
import { downloadFile } from "./download";

/** A problem to show in the dialog, with the stored data if it can be downloaded. */
interface Problem {
  message: string;
  raw?: string;
}

const smallButton =
  "rounded border border-border px-2 py-0.5 text-xs text-foreground hover:bg-background " +
  "focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const thumbnailSrc = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * The projects saved in this browser, newest first: open one, start a new
 * one, or duplicate, rename or delete them. Deleting asks first, and can be
 * undone until the dialog closes. The open project can't be deleted.
 */
export function ProjectsDialog({
  onClose,
  download = downloadFile,
}: {
  onClose: () => void;
  download?: (fileName: string, content: string, type: string) => void;
}) {
  const { library } = useEditorStores();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<ProjectRecord | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const currentId = library.currentId();

  // Esc backs out of a rename or a delete before it closes the dialog.
  useModalDialog(dialog, () => {
    if (renaming) setRenaming(null);
    else if (confirming) setConfirming(null);
    else onClose();
  });

  const refresh = useCallback(async () => {
    try {
      setProjects(await library.list());
    } catch {
      setProjects([]);
      setProblem({ message: "Couldn't read the projects saved in this browser." });
    }
  }, [library]);

  useEffect(() => {
    // Reading is async; the list arrives in a later render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  /** Run a change, then show the list as it is now. A failure is shown, never thrown. */
  const act = async (run: () => Promise<Problem | null | void>) => {
    setProblem(null);
    let next: Problem | null = null;
    try {
      next = (await run()) ?? null;
    } catch {
      next = { message: "That didn't work: this browser refused to save the change." };
    }
    setProblem(next);
    await refresh();
  };

  const nameOf = (id: string) => projects?.find((p) => p.id === id)?.name ?? "";

  const open = (id: string) =>
    act(async () => {
      const read = await library.open(id);
      if (read.ok) {
        onClose();
        return;
      }
      // The open project couldn't be saved: the message names it.
      if (read.kept) return { message: read.error };
      return { message: `"${nameOf(id)}" couldn't be opened.\n${read.error}`, raw: read.raw };
    });

  const newProject = () =>
    act(async () => {
      const result = await library.create(createDocument(), { save: false });
      if (result.ok) onClose();
      else return { message: result.error };
    });

  const duplicate = (id: string) =>
    act(async () => {
      const read = await library.duplicate(id);
      if (!read.ok)
        return { message: `"${nameOf(id)}" couldn't be copied.\n${read.error}`, raw: read.raw };
    });

  const rename = (id: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get("name");
    setRenaming(null);
    void act(async () => {
      const read = await library.rename(id, typeof name === "string" ? name : "");
      if (!read.ok)
        return { message: `"${nameOf(id)}" couldn't be renamed.\n${read.error}`, raw: read.raw };
    });
  };

  const remove = (id: string) => {
    setConfirming(null);
    void act(async () => {
      setDeleted((await library.remove(id)) ?? null);
    });
  };

  const undoDelete = (record: ProjectRecord) => {
    setDeleted(null);
    void act(() => library.restore(record));
  };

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
        tabIndex={-1}
        className={`${dialogPanelClass} max-w-2xl`}
      >
        <div className="flex items-center gap-2">
          <h2 id={titleId} className="mr-auto text-base font-semibold">
            Projects
          </h2>
          <button type="button" className={dialogPrimaryButtonClass} onClick={newProject}>
            New project
          </button>
          <button type="button" className={dialogButtonClass} onClick={onClose}>
            Close
          </button>
        </div>
        <p className="text-muted">
          Projects are saved in this browser only. Download a project file to keep a copy elsewhere.
        </p>

        {problem && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded border border-danger px-3 py-2"
          >
            <p className="flex-1 whitespace-pre-line">{problem.message}</p>
            {problem.raw !== undefined && (
              <button
                type="button"
                className={smallButton}
                onClick={() =>
                  download("primo-unreadable-project.json", problem.raw!, "application/json")
                }
              >
                Download its data
              </button>
            )}
          </div>
        )}
        {deleted && (
          <div
            role="status"
            className="flex items-center gap-3 rounded border border-border px-3 py-2"
          >
            <p className="flex-1">Deleted &ldquo;{deleted.summary.name}&rdquo;.</p>
            <button type="button" className={smallButton} onClick={() => undoDelete(deleted)}>
              Undo
            </button>
          </div>
        )}

        {projects === null ? (
          <p className="text-muted">Loading…</p>
        ) : projects.length === 0 ? (
          <p className="text-muted">No projects are saved yet.</p>
        ) : (
          <ul aria-label="Saved projects" className="flex flex-col divide-y divide-border">
            {projects.map((p) => {
              const isOpen = p.id === currentId;
              return (
                <li key={p.id} aria-label={p.name} className="flex items-center gap-3 py-2">
                  <div className="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded border border-border bg-white">
                    {p.thumbnail && (
                      // A data URL: next/image has nothing to optimise.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        alt=""
                        src={thumbnailSrc(p.thumbnail)}
                        className="h-full w-full object-contain"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {renaming === p.id ? (
                      <form className="flex gap-1" onSubmit={rename(p.id)}>
                        <input
                          name="name"
                          aria-label="New name"
                          defaultValue={p.name}
                          maxLength={PROJECT_NAME_MAX}
                          autoFocus
                          className="min-w-0 flex-1 rounded border border-border bg-background px-1.5 py-0.5 text-foreground focus:outline-2 focus:outline-accent"
                        />
                        <button type="submit" className={smallButton}>
                          Save
                        </button>
                        <button
                          type="button"
                          className={smallButton}
                          onClick={() => setRenaming(null)}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <p className="truncate font-medium">
                        {p.name}
                        {isOpen && (
                          <span className="ml-2 text-xs font-normal text-muted">(open)</span>
                        )}
                      </p>
                    )}
                    <p className="text-xs text-muted">Edited {when.format(p.modified)}</p>
                  </div>
                  {confirming === p.id ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-xs">Delete?</span>
                      <button type="button" className={smallButton} onClick={() => remove(p.id)}>
                        Delete
                      </button>
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => setConfirming(null)}
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 gap-1">
                      <button type="button" className={smallButton} onClick={() => open(p.id)}>
                        Open
                      </button>
                      <button type="button" className={smallButton} onClick={() => duplicate(p.id)}>
                        Duplicate
                      </button>
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => {
                          setConfirming(null);
                          setRenaming(p.id);
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className={smallButton}
                        disabled={isOpen}
                        title={isOpen ? "Open another project to delete this one" : undefined}
                        onClick={() => {
                          setRenaming(null);
                          setConfirming(p.id);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
