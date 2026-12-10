"use client";

import { use, useState } from "react";
import { browser } from "react-dom";
import { createEditorStores } from "@/store/editor-stores";
import { loadProject, localStorageAdapter, type LoadedProject } from "@/store/storage";
import type { EditorStores } from "@/store/editor-stores";
import { Editor } from "./Editor";
import { downloadFile } from "./project/download";

/**
 * Renders the editor only in the browser. The editor restores the project from
 * localStorage on its first render, which the server can't reproduce, so
 * prerendering it would cause a hydration mismatch. `use(browser())` suspends
 * during prerendering, and the page's <Suspense> fallback is served instead.
 */
export function BrowserOnlyEditor() {
  use(browser("The editor restores the project from localStorage."));
  const [{ stores, storage }] = useState(() => {
    const storage = localStorageAdapter();
    const { doc, recovered } = loadProject(storage);
    const stores = createEditorStores(doc);
    if (recovered) announceRecovery(stores, recovered);
    return { stores, storage };
  });
  return <Editor stores={stores} storage={storage} />;
}

/**
 * Tell the user their saved project couldn't be opened. If it couldn't be
 * backed up either, autosave is paused so it isn't overwritten, and the
 * notice offers the old data as a download; dismissing it resumes saving.
 */
export function announceRecovery(
  stores: EditorStores,
  recovered: NonNullable<LoadedProject["recovered"]>,
  download = downloadFile,
) {
  const ui = stores.ui.getState();
  const opening = "Your saved project couldn't be opened, so a new one was started.";
  if (recovered.backupKey) {
    ui.setNotice({
      kind: "error",
      message: `${opening} The old data was kept in localStorage under "${recovered.backupKey}".`,
    });
    return;
  }
  ui.setAutosavePaused(true);
  ui.setNotice({
    kind: "error",
    message: `${opening} There wasn't room to back up the old data, so nothing is saved until you close this message. Closing it lets your next change replace the old data.`,
    action: {
      label: "Download old data",
      run: () => download("primo-unreadable-project.json", recovered.raw, "application/json"),
    },
    onDismiss: () => stores.ui.getState().setAutosavePaused(false),
  });
}
