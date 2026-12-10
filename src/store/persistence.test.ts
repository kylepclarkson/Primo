// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_STORAGE_KEY, STORAGE_KEY } from "@/core/brand";
import { setName } from "@/core/model/settings";
import { serializeProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { AUTOSAVE_DELAY, isQuotaError, startAutosave } from "./autosave";
import { createDocumentStore } from "./document-store";
import {
  backupKeyFor,
  loadProject,
  localStorageAdapter,
  MAX_BACKUPS,
  memoryStorage,
} from "./storage";

const quotaError = () => new DOMException("full", "QuotaExceededError");
const fresh = () => ({ ...emptyDoc(), projectId: "fresh1" });

describe("loadProject", () => {
  it("starts a new project when nothing is stored", () => {
    expect(loadProject(memoryStorage(), fresh)).toEqual({ doc: fresh() });
  });

  it("restores the stored project", () => {
    const doc = withShape(emptyDoc(), "a");
    const storage = memoryStorage({ [STORAGE_KEY]: serializeProject(doc) });
    expect(loadProject(storage, fresh)).toEqual({ doc });
  });

  it("backs up unreadable data, starts fresh and saves the fresh project", () => {
    const storage = memoryStorage({ [STORAGE_KEY]: "{ garbage" });
    const loaded = loadProject(storage, fresh);
    expect(loaded.doc.projectId).toBe("fresh1");
    expect(loaded.recovered).toMatchObject({
      error: { code: "invalid-json" },
      backupKey: BACKUP_STORAGE_KEY,
    });
    expect(storage.data.get(BACKUP_STORAGE_KEY)).toBe("{ garbage");
    // The next load is clean.
    expect(loadProject(storage, fresh).recovered).toBeUndefined();
  });

  it("leaves unreadable data in place if it can't be backed up", () => {
    const storage = memoryStorage({ [STORAGE_KEY]: "{ garbage" });
    storage.failWith = quotaError();
    expect(loadProject(storage, fresh).recovered).toMatchObject({
      backupKey: null,
      raw: "{ garbage",
    });
    expect(storage.data.get(STORAGE_KEY)).toBe("{ garbage");
  });

  it("never overwrites an earlier, different backup", () => {
    const storage = memoryStorage({ [STORAGE_KEY]: "{ first" });
    loadProject(storage, fresh);
    storage.data.set(STORAGE_KEY, "{ second");
    expect(loadProject(storage, fresh).recovered?.backupKey).toBe(`${BACKUP_STORAGE_KEY}:2`);
    expect(storage.data.get(BACKUP_STORAGE_KEY)).toBe("{ first");
    expect(storage.data.get(`${BACKUP_STORAGE_KEY}:2`)).toBe("{ second");
    // The same data again reuses its own backup.
    storage.data.set(STORAGE_KEY, "{ first");
    expect(loadProject(storage, fresh).recovered?.backupKey).toBe(BACKUP_STORAGE_KEY);
  });

  it("reuses the last slot once every backup slot is taken", () => {
    const full: Record<string, string> = { [BACKUP_STORAGE_KEY]: "old 1" };
    for (let i = 2; i <= MAX_BACKUPS; i++) full[`${BACKUP_STORAGE_KEY}:${i}`] = `old ${i}`;
    expect(backupKeyFor(memoryStorage(full), "new")).toBe(`${BACKUP_STORAGE_KEY}:${MAX_BACKUPS}`);
  });

  it("still recovers if the fresh project can't be saved after the backup", () => {
    const storage = memoryStorage({ [STORAGE_KEY]: "{ garbage" });
    const set = storage.set;
    storage.set = (key, value) => {
      if (key === STORAGE_KEY) throw quotaError();
      set(key, value);
    };
    expect(loadProject(storage, fresh).recovered?.backupKey).toBe(BACKUP_STORAGE_KEY);
  });
});

describe("startAutosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const documents = createDocumentStore(emptyDoc());
    const storage = memoryStorage();
    const problems: (string | null)[] = [];
    const autosave = startAutosave(documents, storage, { onProblem: (p) => problems.push(p) });
    const rename = (name: string) => documents.getState().apply((d) => setName(d, name));
    const saved = () => {
      const raw = storage.data.get(STORAGE_KEY);
      return raw === undefined ? null : JSON.parse(raw).document.name;
    };
    return { documents, storage, problems, autosave, rename, saved };
  };

  it("saves 500 ms after the last change, once", () => {
    const h = setup();
    const set = vi.spyOn(h.storage, "set");
    h.rename("One");
    vi.advanceTimersByTime(AUTOSAVE_DELAY - 100);
    h.rename("Two");
    vi.advanceTimersByTime(AUTOSAVE_DELAY - 1);
    expect(h.saved()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(h.saved()).toBe("Two");
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("flush saves a waiting change right away; with nothing waiting it does nothing", () => {
    const h = setup();
    const set = vi.spyOn(h.storage, "set");
    h.autosave.flush();
    expect(set).not.toHaveBeenCalled();
    h.rename("Now");
    h.autosave.flush();
    expect(h.saved()).toBe("Now");
    vi.runAllTimers();
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("stop saves what's waiting and stops watching", () => {
    const h = setup();
    h.rename("Last");
    h.autosave.stop();
    expect(h.saved()).toBe("Last");
    h.rename("Ignored");
    vi.runAllTimers();
    expect(h.saved()).toBe("Last");
  });

  it("reports a full storage once, keeps editing, and reports when saving works again", () => {
    const h = setup();
    h.storage.failWith = quotaError();
    h.rename("A");
    vi.runAllTimers();
    h.rename("B");
    vi.runAllTimers();
    expect(h.problems).toEqual(["quota"]);
    expect(h.documents.getState().doc.name).toBe("B");
    h.storage.failWith = null;
    h.rename("C");
    vi.runAllTimers();
    expect(h.problems).toEqual(["quota", null]);
    expect(h.saved()).toBe("C");
  });

  it("tells storage that can't be used apart from a full one", () => {
    const h = setup();
    h.storage.failWith = new Error("SecurityError");
    h.rename("A");
    vi.runAllTimers();
    expect(h.problems).toEqual(["unavailable"]);
    expect(isQuotaError(quotaError())).toBe(true);
    expect(isQuotaError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
    expect(isQuotaError(null)).toBe(false);
  });

  it("holds changes back while paused, and saves them on flush once resumed", () => {
    const documents = createDocumentStore(emptyDoc());
    const storage = memoryStorage();
    let paused = true;
    const autosave = startAutosave(documents, storage, { paused: () => paused });
    documents.getState().apply((d) => setName(d, "Held"));
    vi.runAllTimers();
    autosave.flush();
    expect(storage.data.has(STORAGE_KEY)).toBe(false);
    paused = false;
    autosave.flush();
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!).document.name).toBe("Held");
  });

  it("ignores state changes that leave the document alone", () => {
    const h = setup();
    h.documents.getState().beginGesture();
    h.documents.getState().endGesture();
    vi.runAllTimers();
    expect(h.saved()).toBeNull();
  });
});

describe("localStorageAdapter", () => {
  it("reads and writes window.localStorage", () => {
    const storage = localStorageAdapter();
    storage.set("primo:test", "x");
    expect(storage.get("primo:test")).toBe("x");
    expect(storage.get("primo:missing")).toBeNull();
    window.localStorage.removeItem("primo:test");
  });

  it("reads nothing and refuses writes when storage can't be used", () => {
    const spy = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    const storage = localStorageAdapter();
    expect(storage.get("primo:project")).toBeNull();
    expect(() => storage.set("primo:project", "x")).toThrow(/not available/);
    spy.mockRestore();
  });

  it("treats a failing read as nothing stored", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("broken");
    });
    expect(localStorageAdapter().get("primo:project")).toBeNull();
    spy.mockRestore();
  });
});
