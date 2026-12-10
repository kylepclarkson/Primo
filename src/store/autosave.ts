import { STORAGE_KEY } from "@/core/brand";
import { serializeProject } from "@/core/persistence/project-file";
import type { DocumentStore } from "./document-store";
import type { StorageAdapter } from "./storage";

/** Wait this long after the last change before saving (ms). */
export const AUTOSAVE_DELAY = 500;

/** Why saving failed: storage is full, or can't be used at all (e.g. disabled). */
export type SaveProblem = "quota" | "unavailable";

const QUOTA_ERRORS = new Set(["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"]);

export const isQuotaError = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  QUOTA_ERRORS.has((err as { name?: string }).name ?? "");

export interface AutosaveOptions {
  delay?: number;
  /** Called when saving starts failing (with the reason) and when it works again (null). */
  onProblem?(problem: SaveProblem | null): void;
  /** While this returns true, nothing is written; `flush` after resuming saves what's waiting. */
  paused?(): boolean;
}

export interface Autosave {
  /** Save now if a change is waiting (page hidden, before replacing the project). */
  flush(): void;
  /** Stop watching the document. A waiting change is saved first. */
  stop(): void;
}

/**
 * Save the document to storage after it changes, debounced. Failures never
 * throw into the editor: they're reported through `onProblem`, and the next
 * change tries again.
 */
export function startAutosave(
  documents: DocumentStore,
  storage: StorageAdapter,
  options: AutosaveOptions = {},
): Autosave {
  const delay = options.delay ?? AUTOSAVE_DELAY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let problem: SaveProblem | null = null;
  /** A change is waiting: its timer fired while paused, or hasn't fired yet. */
  let dirty = false;

  const report = (next: SaveProblem | null) => {
    if (next === problem) return;
    problem = next;
    options.onProblem?.(next);
  };

  const save = () => {
    timer = null;
    if (options.paused?.()) return;
    dirty = false;
    try {
      storage.set(STORAGE_KEY, serializeProject(documents.getState().doc));
      report(null);
    } catch (err) {
      report(isQuotaError(err) ? "quota" : "unavailable");
    }
  };

  const unsubscribe = documents.subscribe((state, previous) => {
    if (state.doc === previous.doc) return;
    if (timer !== null) clearTimeout(timer);
    dirty = true;
    timer = setTimeout(save, delay);
  });

  const flush = () => {
    if (!dirty) return;
    if (timer !== null) clearTimeout(timer);
    save();
  };

  return {
    flush,
    stop() {
      flush();
      unsubscribe();
    },
  };
}
