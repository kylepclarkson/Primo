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

export const problemOf = (err: unknown): SaveProblem =>
  isQuotaError(err) ? "quota" : "unavailable";

/**
 * Where saving stands: `idle` before anything needed saving (or after the
 * document was replaced by one that needn't be), `pending` while a change
 * waits or is being written, `saved` once the latest change is, `failed` if
 * the latest save didn't work.
 */
export type SaveStatus = "idle" | "pending" | "saved" | "failed";

/** Writes a document somewhere. It should start writing before it returns. */
export type SaveDocument = (doc: PrimoDocument) => Promise<void>;

export interface AutosaveOptions {
  delay?: number;
  /** Called when saving starts failing (with the reason) and when it works again (null). */
  onProblem?(problem: SaveProblem | null): void;
  /** Called when the save status changes (never twice in a row with the same one). */
  onStatus?(status: SaveStatus): void;
}

export interface Autosave {
  /**
   * Save now unless the document as it is now is already saved (or being
   * saved). Resolves once it is saved; rejects if that save fails.
   */
  flush(): Promise<void>;
  /** Whether the document has changes that aren't saved yet. */
  unsaved(): boolean;
  /** Treat the document as it is now as saved: it was just replaced by one that needn't be. */
  discard(): void;
  /** Stop watching the document. A waiting change is saved first. */
  stop(): void;
}

/**
 * Save the document after it changes, debounced. Failures never throw into
 * the editor: they're reported through `onProblem`, and the next change (or
 * flush) tries again. A document counts as saved only once a save of it worked.
 */
export function startAutosave(
  documents: DocumentStore,
  save: SaveDocument,
  options: AutosaveOptions = {},
): Autosave {
  const delay = options.delay ?? AUTOSAVE_DELAY;
  const current = () => documents.getState().doc;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let problem: SaveProblem | null = null;
  let status: SaveStatus = "idle";
  /** The document as last saved. */
  let saved = current();
  /** The save under way, if any. */
  let writing: { doc: PrimoDocument; done: Promise<void> } | null = null;
  /** Counts saves, so only the latest one's outcome is reported. */
  let latest = 0;

  const report = (next: SaveProblem | null) => {
    if (next === problem) return;
    problem = next;
    options.onProblem?.(next);
  };

  const setStatus = (next: SaveStatus) => {
    if (next === status) return;
    status = next;
    options.onStatus?.(next);
  };

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const saveNow = (): Promise<void> => {
    cancel();
    const run = ++latest;
    const doc = current();
    let started: Promise<void>;
    try {
      started = save(doc);
    } catch (err) {
      started = Promise.reject(err);
    }
    const done: Promise<void> = started.then(
      () => {
        if (writing?.done === done) writing = null;
        if (run === latest) {
          saved = doc;
          report(null);
          // A change made while this one was written is still waiting.
          setStatus(timer === null && current() === doc ? "saved" : "pending");
        }
      },
      (err: unknown) => {
        // A flush after this tries again rather than sharing the failure.
        if (writing?.done === done) writing = null;
        if (run === latest) {
          report(problemOf(err));
          setStatus("failed");
        }
        throw err;
      },
    );
    writing = { doc, done };
    setStatus("pending");
    return done;
  };

  const unsubscribe = documents.subscribe((state, previous) => {
    if (state.doc === previous.doc) return;
    cancel();
    timer = setTimeout(() => saveNow().catch(() => {}), delay);
    setStatus("pending");
  });

  const flush = (): Promise<void> => {
    const doc = current();
    if (doc === saved) {
      // Undone back to what was saved while a newer version is still being
      // written: once that lands, this isn't what's saved any more. Wait for
      // it, then look again.
      if (writing && writing.doc !== doc) return writing.done.catch(() => {}).then(flush);
      cancel();
      // A change was undone before it was saved: what's saved is current again.
      if (status === "pending") setStatus("saved");
      return Promise.resolve();
    }
    if (writing?.doc === doc && timer === null) return writing.done;
    return saveNow();
  };

  return {
    flush,
    unsaved: () => current() !== saved,
    discard() {
      cancel();
      saved = current();
      setStatus("idle");
    },
    stop() {
      if (timer !== null) saveNow().catch(() => {});
      unsubscribe();
    },
  };
}
