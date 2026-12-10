import { BACKUP_STORAGE_KEY, STORAGE_KEY } from "@/core/brand";
import { createDocument } from "@/core/model/defaults";
import type { PrimoDocument } from "@/core/model/types";
import { parseProject, serializeProject, type ProjectError } from "@/core/persistence/project-file";

/** Key-value storage for the project. `set` may throw (quota exceeded, storage disabled). */
export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/**
 * `window.localStorage`, or a do-nothing store if it can't be used at all
 * (some private modes throw just for reading `window.localStorage`).
 */
export function localStorageAdapter(): StorageAdapter {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  return {
    get(key) {
      try {
        return storage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      if (!storage) throw new Error("Storage is not available");
      storage.setItem(key, value);
    },
  };
}

/** In-memory storage, for tests. Pass `failWith` to make every `set` throw. */
export function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const adapter = {
    failWith: null as Error | null,
    data,
    get: (key: string) => data.get(key) ?? null,
    set(key: string, value: string) {
      if (adapter.failWith) throw adapter.failWith;
      data.set(key, value);
    },
  };
  return adapter;
}

export interface LoadedProject {
  doc: PrimoDocument;
  /**
   * Set when the stored project couldn't be read and a fresh one was started.
   * `backupKey` says where the old data was copied, or is null if it couldn't
   * be (it is then still under the main key, in `raw`).
   */
  recovered?: { error: ProjectError; backupKey: string | null; raw: string };
}

/** How many backups are kept before the newest one replaces the last slot. */
export const MAX_BACKUPS = 10;

/**
 * Where to back up `raw`: the first backup key that is free or already holds
 * the same data, so an earlier backup is never overwritten.
 */
export function backupKeyFor(storage: StorageAdapter, raw: string): string {
  const keys = Array.from({ length: MAX_BACKUPS }, (_, i) =>
    i === 0 ? BACKUP_STORAGE_KEY : `${BACKUP_STORAGE_KEY}:${i + 1}`,
  );
  return (
    keys.find((key) => {
      const existing = storage.get(key);
      return existing === null || existing === raw;
    }) ?? keys[keys.length - 1]
  );
}

/**
 * The project to start with: the stored one, or a new one. If the stored data
 * can't be read, it is copied to a backup key (if possible) so nothing is
 * lost, and a fresh project starts and is saved in its place. If it can't be
 * backed up it is left where it is: the editor must not autosave over it
 * until the user says so.
 */
export function loadProject(
  storage: StorageAdapter,
  fresh: () => PrimoDocument = createDocument,
): LoadedProject {
  const raw = storage.get(STORAGE_KEY);
  if (raw === null) return { doc: fresh() };
  const result = parseProject(raw);
  if (result.ok) return { doc: result.value };
  const doc = fresh();
  const key = backupKeyFor(storage, raw);
  try {
    storage.set(key, raw);
  } catch {
    return { doc, recovered: { error: result.error, backupKey: null, raw } };
  }
  try {
    // The old data is safe: replace it, so the next reload doesn't recover again.
    storage.set(STORAGE_KEY, serializeProject(doc));
  } catch {
    // Autosave will try again on the first change.
  }
  return { doc, recovered: { error: result.error, backupKey: key, raw } };
}
