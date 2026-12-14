/**
 * Key-value storage: localStorage. Earlier versions kept the project there
 * (it is moved into the database on start); now it only holds what couldn't
 * be saved to the database before the page closed (see `unsaved.ts`), because
 * it can be written synchronously. `set` and `remove` may throw (storage full
 * or disabled).
 */
export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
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
    set(key, value) {
      if (!storage) throw new Error("Storage is not available");
      storage.setItem(key, value);
    },
    remove(key) {
      if (!storage) throw new Error("Storage is not available");
      storage.removeItem(key);
    },
  };
}

/** In-memory storage, for tests. Set `failWith` to make every write throw. */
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
    remove(key: string) {
      if (adapter.failWith) throw adapter.failWith;
      data.delete(key);
    },
  };
  return adapter;
}
