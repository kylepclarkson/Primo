import { createDocument } from "@/core/model/defaults";
import type { PrimoDocument } from "@/core/model/types";
import { createDocumentStore, type DocumentStore } from "./document-store";
import { createPlaybackStore, type PlaybackStore } from "./playback-store";
import { createUiStore, type UiStore } from "./ui-store";

/** All editor state. One set per editor; tests make their own. */
export interface EditorStores {
  documents: DocumentStore;
  ui: UiStore;
  playback: PlaybackStore;
}

export function createEditorStores(doc: PrimoDocument = createDocument()): EditorStores {
  const documents = createDocumentStore(doc);
  return { documents, ui: createUiStore(documents), playback: createPlaybackStore() };
}
