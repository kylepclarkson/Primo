"use client";

import { use } from "react";
import { browser } from "react-dom";
import { problemOf } from "@/store/autosave";
import { createEditorStores, type EditorStores } from "@/store/editor-stores";
import { memoryBackend, openIndexedDb, type ProjectBackend } from "@/store/project-db";
import { newRecordId, startLibrary, type Startup } from "@/store/project-library";
import { createDocument } from "@/core/model/defaults";
import { setTextMeasurer } from "@/core/shapes/text";
import { browserTextMeasurer } from "@/editor/text-measure";
import { localStorageAdapter, type StorageAdapter } from "@/store/storage";
import { Editor } from "./Editor";
import { ScreenGate } from "./ScreenGate";
import { downloadFile } from "./project/download";

/**
 * Renders the editor only in the browser. The editor reopens the last
 * project from the browser's storage before its first render, which the
 * server can't do, so prerendering it would cause a hydration mismatch.
 * `use(browser())` suspends during prerendering, and the page's <Suspense>
 * fallback is served instead; it shows until the project is read. A small
 * screen gets the small-screen page, and the editor doesn't start behind it.
 */
export function BrowserOnlyEditor() {
  use(browser("The editor reopens the last project from browser storage."));
  return (
    <ScreenGate>
      <StartedEditor />
    </ScreenGate>
  );
}

/** Suspends (showing the page's fallback) until the project is read. */
function StartedEditor() {
  return <Editor stores={use(starting())} autosave />;
}

/**
 * Started once per page, so a re-render (or a second Strict Mode one) reuses
 * it. A failed start is forgotten, so a retry starts again.
 */
let started: Promise<EditorStores> | null = null;
const starting = () =>
  (started ??= startEditor().catch((err: unknown) => {
    started = null;
    throw err;
  }));

/**
 * Open the projects database and the project to start with. If the browser
 * won't give the page a database, projects are kept in memory for this
 * visit, and the save warning says so. If the database opens but reading it
 * fails, a new project starts in it, with the warning.
 */
export async function startEditor(
  open: () => Promise<ProjectBackend> = openIndexedDb,
  legacy: StorageAdapter = localStorageAdapter(),
  download = downloadFile,
): Promise<EditorStores> {
  // Text is sized as this browser lays it out.
  setTextMeasurer(browserTextMeasurer());
  let backend: ProjectBackend;
  try {
    backend = await open();
  } catch (err) {
    backend = memoryBackend([], { volatile: problemOf(err) });
  }
  let startup: Startup;
  try {
    startup = await startLibrary(backend, legacy);
  } catch (err) {
    startup = {
      id: newRecordId(),
      doc: createDocument(),
      chooseProject: false,
      problem: problemOf(err),
    };
  }
  const stores = createEditorStores(startup.doc, {
    backend,
    projectKey: startup.id,
    scratch: legacy,
  });
  const ui = stores.ui.getState();
  ui.setSaveProblem(backend.volatile ?? startup.problem ?? null);
  if (startup.chooseProject) ui.setProjectsOpen(true);
  if (startup.unreadable) announceUnreadable(stores, startup.unreadable, download);
  return stores;
}

/**
 * Tell the user the project they had open couldn't be opened. It stays
 * saved as it was (the Projects dialog lists it), and the notice offers its
 * data as a download.
 */
export function announceUnreadable(
  stores: EditorStores,
  { name, error, raw }: NonNullable<Startup["unreadable"]>,
  download = downloadFile,
) {
  stores.ui.getState().setNotice({
    kind: "error",
    message: `"${name}" couldn't be opened, so a new project was started. It is still saved as it was.\n${error}`,
    ...(raw !== undefined && {
      action: {
        label: "Download its data",
        run: () => download("primo-unreadable-project.json", raw, "application/json"),
      },
    }),
  });
}
