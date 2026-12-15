"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import type { DocumentState } from "./document-store";
import { createEditorStores, type EditorStores } from "./editor-stores";
import type { PlaybackState } from "./playback-store";
import type { UiState } from "./ui-store";

const StoresContext = createContext<EditorStores | null>(null);

/** Provides the editor stores. Pass `stores` in tests; the app lets it create them. */
export function EditorStoresProvider({
  stores,
  children,
}: {
  stores?: EditorStores;
  children: ReactNode;
}) {
  const [value] = useState(() => stores ?? createEditorStores());
  return <StoresContext.Provider value={value}>{children}</StoresContext.Provider>;
}

export function useEditorStores(): EditorStores {
  const stores = useContext(StoresContext);
  if (!stores) throw new Error("useEditorStores must be used inside <EditorStoresProvider>");
  return stores;
}

export const useDocument = <T,>(selector: (s: DocumentState) => T): T =>
  useStore(useEditorStores().documents, selector);

export const useUi = <T,>(selector: (s: UiState) => T): T =>
  useStore(useEditorStores().ui, selector);

export const usePlayback = <T,>(selector: (s: PlaybackState) => T): T =>
  useStore(useEditorStores().playback, selector);

/**
 * The playhead time while auto-key shows the selection posed there (on, in
 * preview, paused), or null. Overlays and the Inspector then follow the pose at that time.
 */
export function usePoseTime(): number | null {
  const autoKey = useUi((s) => s.autoKey && s.mode === "preview");
  const time = usePlayback((s) => (s.playing ? null : s.time));
  return autoKey ? time : null;
}

/** Whether undo / redo is possible. Re-renders only when that changes. */
export function useHistoryAvailability(): { canUndo: boolean; canRedo: boolean } {
  const { temporal } = useEditorStores().documents;
  const canUndo = useStore(temporal, (s) => s.pastStates.length > 0);
  const canRedo = useStore(temporal, (s) => s.futureStates.length > 0);
  return { canUndo, canRedo };
}
