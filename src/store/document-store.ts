import { temporal, type TemporalState } from "zundo";
import { createStore, type StoreApi } from "zustand/vanilla";
import { createDocument } from "@/core/model/defaults";
import type { PrimoDocument } from "@/core/model/types";

/** How many undo steps are kept. */
export const HISTORY_LIMIT = 100;

type Recipe = (doc: PrimoDocument) => PrimoDocument;

export interface DocumentState {
  doc: PrimoDocument;
  /**
   * Replace the document with `recipe(doc)`. Recipes are the pure operations
   * in `core/model/tree.ts`. Outside a gesture, every change is one undo step.
   */
  apply(recipe: Recipe): void;
  /**
   * Like `apply`, but a change right after another with the same `key`
   * (nothing else having changed the document in between) joins its undo
   * step, e.g. repeated arrow-key nudges keying the same frame.
   */
  applyMerged(key: string, recipe: Recipe): void;
  /**
   * Start a gesture (a drag, or a focused input). Changes until `endGesture`
   * become a single undo step. Nested calls are ignored.
   */
  beginGesture(): void;
  /** Finish the gesture, recording one undo step if the document changed. */
  endGesture(): void;
  /** Finish the gesture and put the document back as it was before it. */
  cancelGesture(): void;
  inGesture(): boolean;
  undo(): void;
  redo(): void;
  /** Start over with a new document and an empty history. */
  reset(doc: PrimoDocument): void;
}

type History = StoreApi<TemporalState<{ doc: PrimoDocument }>>;
export type DocumentStore = StoreApi<DocumentState> & { temporal: History };

/**
 * The undoable store. History holds only `doc` (selection, tool and zoom live
 * in the UI store), and it only records when the document object changes.
 */
export function createDocumentStore(initial: PrimoDocument = createDocument()): DocumentStore {
  let gestureStart: PrimoDocument | null = null;
  /** The last `applyMerged` change: its key, and the document it left. */
  let lastMerge: { key: string; doc: PrimoDocument } | null = null;

  const store = createStore<DocumentState>()(
    temporal(
      (set, get) => {
        const history = (): History => (store as DocumentStore).temporal;
        const finishGesture = (): PrimoDocument | null => {
          const start = gestureStart;
          gestureStart = null;
          history().getState().resume();
          return start;
        };
        return {
          doc: initial,
          apply(recipe) {
            const next = recipe(get().doc);
            if (next !== get().doc) set({ doc: next });
          },
          applyMerged(key, recipe) {
            const current = get().doc;
            const next = recipe(current);
            if (next === current) return;
            const joins = lastMerge?.key === key && lastMerge.doc === current && !gestureStart;
            if (joins) {
              // Replace the document without recording a step: the earlier one covers it.
              history().getState().pause();
              set({ doc: next });
              history().getState().resume();
            } else {
              set({ doc: next });
            }
            lastMerge = { key, doc: next };
          },
          beginGesture() {
            if (gestureStart) return;
            gestureStart = get().doc;
            history().getState().pause();
          },
          endGesture() {
            const start = finishGesture();
            if (!start || start === get().doc) return;
            const { pastStates } = history().getState();
            history().setState({
              pastStates: [...pastStates, { doc: start }].slice(-HISTORY_LIMIT),
              futureStates: [],
            });
          },
          cancelGesture() {
            const start = gestureStart;
            if (!start) return;
            history().getState().pause();
            set({ doc: start });
            finishGesture();
          },
          inGesture: () => gestureStart !== null,
          undo() {
            lastMerge = null;
            get().endGesture();
            history().getState().undo();
          },
          redo() {
            lastMerge = null;
            get().endGesture();
            history().getState().redo();
          },
          reset(doc) {
            lastMerge = null;
            gestureStart = null;
            history().getState().pause();
            set({ doc });
            history().getState().resume();
            history().getState().clear();
          },
        };
      },
      {
        partialize: (s) => ({ doc: s.doc }),
        equality: (a, b) => a.doc === b.doc,
        limit: HISTORY_LIMIT,
      },
    ),
  );
  return store as DocumentStore;
}
