import type { PrimoDocument } from "@/core/model/types";
import type { DocumentStore } from "./document-store";

/** Wait this long after the last change before saving (ms). */
export const AUTOSAVE_DELAY = 500;

/** Why saving failed: storage is full, or can't be used at all (e.g. disabled). */
export type SaveProblem = "quota" | "unavailable";

const QUOTA_ERRORS = new Set(["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"]);

export const isQuotaError = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  QUOTA_ERRORS.has((err as { name?: string }).name ?? "");

/** Writes a document somewhere. It should start writing before it returns. */
export type SaveDocument = (doc: PrimoDocument) => Promise<void>;

export interface AutosaveOptions {
  delay?: number;
  /** Called when saving starts failing (with the reason) and when it works again (null). */
  onProblem?(problem: SaveProblem | null): void;
}

export interface Autosave {
  /** Save now if a change is waiting (page hidden, before switching projects). */
  flush(): void;
  /** Forget a waiting change: the document was just replaced by one that needn't be saved. */
  discard(): void;
  /** Stop watching the document. A waiting change is saved first. */
  stop(): void;
}

/**
 * Save the document after it changes, debounced. Failures never throw into
 * the editor: they're reported through `onProblem`, and the next change tries
 * again.
 */
export function startAutosave(
  documents: DocumentStore,
  save: SaveDocument,
  options: AutosaveOptions = {},
): Autosave {
  const delay = options.delay ?? AUTOSAVE_DELAY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let problem: SaveProblem | null = null;
  /** Counts saves, so only the latest one's outcome is reported. */
  let latest = 0;

  const report = (next: SaveProblem | null) => {
    if (next === problem) return;
    problem = next;
    options.onProblem?.(next);
  };

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const saveNow = () => {
    cancel();
    const run = ++latest;
    let writing: Promise<void>;
    try {
      writing = save(documents.getState().doc);
    } catch (err) {
      writing = Promise.reject(err);
    }
    writing.then(
      () => run === latest && report(null),
      (err: unknown) => run === latest && report(isQuotaError(err) ? "quota" : "unavailable"),
    );
  };

  const unsubscribe = documents.subscribe((state, previous) => {
    if (state.doc === previous.doc) return;
    cancel();
    timer = setTimeout(saveNow, delay);
  });

  return {
    flush() {
      if (timer !== null) saveNow();
    },
    discard: cancel,
    stop() {
      if (timer !== null) saveNow();
      unsubscribe();
    },
  };
}
