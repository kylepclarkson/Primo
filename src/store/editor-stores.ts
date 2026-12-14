import { createDocument } from "@/core/model/defaults";
import type { PrimoDocument } from "@/core/model/types";
import { createDocumentStore, type DocumentStore } from "./document-store";
import { createPlaybackStore, type PlaybackStore } from "./playback-store";
import type { ProjectBackend } from "./project-db";
import { createProjectLibrary, type ProjectLibrary } from "./project-library";
import type { StorageAdapter } from "./storage";
import { createUiStore, type UiStore } from "./ui-store";

/** All editor state. One set per editor; tests make their own. */
export interface EditorStores {
  documents: DocumentStore;
  ui: UiStore;
  playback: PlaybackStore;
  /** The saved projects, and which one is open. */
  library: ProjectLibrary;
}

/**
 * Stores for `doc`. Its projects are kept in `backend` (default: in memory)
 * under `projectKey` (default: a new key); `scratch` holds copies taken as the
 * page closes (default: none).
 */
export function createEditorStores(
  doc: PrimoDocument = createDocument(),
  options: { backend?: ProjectBackend; projectKey?: string; scratch?: StorageAdapter } = {},
): EditorStores {
  const documents = createDocumentStore(doc);
  const stores = { documents, ui: createUiStore(documents), playback: createPlaybackStore() };
  return {
    ...stores,
    library: createProjectLibrary(stores, options.backend, options.projectKey, options.scratch),
  };
}
