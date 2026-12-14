/**
 * Key-value storage: localStorage, where earlier versions kept the project.
 * Only read now, to move that project into the database (see `startLibrary`).
 * `remove` may throw (storage disabled).
 */
export interface StorageAdapter {
  get(key: string): string | null;
  remove(key: string): void;
}

/**
 * `window.localStorage`, or an empty store if it can't be used at all (some
 * private modes throw just for reading `window.localStorage`).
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
    remove(key) {
      if (!storage) throw new Error("Storage is not available");
      storage.removeItem(key);
    },
  };
}

/** In-memory storage, for tests. Set `failWith` to make every `remove` throw. */
export function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const adapter = {
    failWith: null as Error | null,
    data,
    get: (key: string) => data.get(key) ?? null,
    remove(key: string) {
      if (adapter.failWith) throw adapter.failWith;
      data.delete(key);
    },
  };
  return adapter;
}
