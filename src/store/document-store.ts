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
            get().endGesture();
            history().getState().undo();
          },
          redo() {
            get().endGesture();
            history().getState().redo();
          },
          reset(doc) {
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
