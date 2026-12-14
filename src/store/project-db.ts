import { DATABASE_NAME } from "@/core/brand";

/** What the Projects dialog lists for each saved project. */
export interface ProjectSummary {
  /** The record's key. Not the document's `projectId`: two records may share one. */
  id: string;
  name: string;
  /** When it was last saved (ms since the epoch). */
  modified: number;
  /** A small static SVG of the artboard, if one could be made. */
  thumbnail?: string;
}

/** A saved project: its summary and its project file text. */
export interface ProjectRecord {
  summary: ProjectSummary;
  raw: string;
}

/**
 * Where projects are kept. Each project is one record (its project file text)
 * plus a summary in an index, written together. `meta` holds small values such
 * as which project was open last.
 *
 * Writes are started synchronously when called, so one issued while the page
 * is being hidden is already under way; and writes run in the order issued.
 */
export interface ProjectBackend {
  /** Saved projects, in no particular order. */
  list(): Promise<ProjectSummary[]>;
  read(id: string): Promise<string | undefined>;
  put(record: ProjectRecord): Promise<void>;
  remove(id: string): Promise<void>;
  getMeta(key: string): Promise<string | undefined>;
  setMeta(key: string, value: string): Promise<void>;
  /**
   * Set when nothing outlives the page: the browser refused real storage, for
   * this reason. Writes still work, for this visit.
   */
  readonly volatile?: "quota" | "unavailable";
}

const PROJECTS = "projects";
const INDEX = "index";
const META = "meta";
const DB_VERSION = 1;

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const committed = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    // A quota error shows up on the transaction, not on the request.
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
  });

/**
 * Open (creating if needed) the projects database. Rejects if the browser
 * won't give the page IndexedDB, e.g. it's disabled.
 */
export async function openIndexedDb(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  name = DATABASE_NAME,
): Promise<ProjectBackend> {
  if (!factory) throw new DOMException("IndexedDB isn't available", "InvalidStateError");
  const request = factory.open(name, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    for (const store of [PROJECTS, INDEX, META]) {
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
    }
  };
  const db = await done(request);
  // Another tab is upgrading the database: let it, and stop using this connection.
  db.onversionchange = () => db.close();

  // Every method is async, so a closed connection (`db.transaction` throws)
  // rejects like any other failure instead of throwing at the caller. The
  // transaction is still created before the first await, so a write starts at once.
  const read = async <T>(store: string, run: (s: IDBObjectStore) => IDBRequest<T>) =>
    done(run(db.transaction(store, "readonly").objectStore(store)));

  return {
    list: () => read(INDEX, (s) => s.getAll() as IDBRequest<ProjectSummary[]>),
    read: (id) => read(PROJECTS, (s) => s.get(id) as IDBRequest<string | undefined>),
    getMeta: (key) => read(META, (s) => s.get(key) as IDBRequest<string | undefined>),
    async put({ summary, raw }) {
      const tx = db.transaction([PROJECTS, INDEX], "readwrite");
      tx.objectStore(PROJECTS).put(raw, summary.id);
      tx.objectStore(INDEX).put(summary, summary.id);
      return committed(tx);
    },
    async remove(id) {
      const tx = db.transaction([PROJECTS, INDEX], "readwrite");
      tx.objectStore(PROJECTS).delete(id);
      tx.objectStore(INDEX).delete(id);
      return committed(tx);
    },
    async setMeta(key, value) {
      const tx = db.transaction(META, "readwrite");
      tx.objectStore(META).put(value, key);
      return committed(tx);
    },
  };
}

/** A backend in memory. Tests use it (`failWith` makes writes fail); so does a browser without storage. */
export interface MemoryBackend extends ProjectBackend {
  records: Map<string, ProjectRecord>;
  meta: Map<string, string>;
  /** While set, every write rejects with this. */
  failWith: unknown;
}

export function memoryBackend(
  records: readonly ProjectRecord[] = [],
  options: { volatile?: "quota" | "unavailable" } = {},
): MemoryBackend {
  const backend: MemoryBackend = {
    records: new Map(records.map((r) => [r.summary.id, structuredClone(r)])),
    meta: new Map(),
    failWith: null,
    volatile: options.volatile,
    list: async () => [...backend.records.values()].map((r) => structuredClone(r.summary)),
    read: async (id) => backend.records.get(id)?.raw,
    getMeta: async (key) => backend.meta.get(key),
    put(record) {
      return write(() => backend.records.set(record.summary.id, structuredClone(record)));
    },
    remove(id) {
      return write(() => backend.records.delete(id));
    },
    setMeta(key, value) {
      return write(() => backend.meta.set(key, value));
    },
  };
  // Like IndexedDB, the write happens (or fails) now; callers learn of it later.
  const write = (run: () => void): Promise<void> => {
    if (backend.failWith) return Promise.reject(backend.failWith);
    run();
    return Promise.resolve();
  };
  return backend;
}
