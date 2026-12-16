// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEGACY_STORAGE_KEY } from "@/core/brand";
import { setName } from "@/core/model/settings";
import type { PrimoDocument } from "@/core/model/types";
import { parseProject, serializeProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { startEditor } from "@/components/BrowserOnlyEditor";
import { AUTOSAVE_DELAY, isQuotaError, startAutosave, type SaveStatus } from "./autosave";
import { createDocumentStore } from "./document-store";
import { createEditorStores } from "./editor-stores";
import { memoryBackend, openIndexedDb, type ProjectRecord } from "./project-db";
import {
  LAST_PROJECT,
  listProjects,
  migrateLegacyProject,
  recordFor,
  startLibrary,
  THUMBNAIL_MAX,
  thumbnailFor,
  UNREADABLE_NAME,
} from "./project-library";
import { localStorageAdapter, memoryStorage } from "./storage";
import { dropUnsaved, keepUnsaved, UNSAVED_KEY } from "./unsaved";

const quotaError = () => new DOMException("full", "QuotaExceededError");
const fresh = () => ({ ...emptyDoc(), projectId: "fresh1", name: "Fresh" });
const fixture = (v: number) =>
  readFileSync(join(__dirname, `../core/persistence/fixtures/project.v${v}.json`), "utf8");
const named = (name: string, projectId = "test01"): PrimoDocument => ({
  ...withShape(emptyDoc(), "a"),
  projectId,
  name,
});
const record = (id: string, doc: PrimoDocument, modified = 1000): ProjectRecord =>
  recordFor(id, doc, { modified });
const savedDoc = (raw: string | undefined) => {
  const parsed = parseProject(raw ?? "");
  if (!parsed.ok) throw new Error("unreadable");
  return parsed.value;
};

describe("startAutosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const documents = createDocumentStore(emptyDoc());
    const saved: string[] = [];
    let failWith: unknown = null;
    const save = vi.fn(async (doc: PrimoDocument) => {
      if (failWith) throw failWith;
      saved.push(doc.name);
    });
    const problems: (string | null)[] = [];
    const statuses: SaveStatus[] = [];
    const autosave = startAutosave(documents, save, {
      onProblem: (p) => problems.push(p),
      onStatus: (s) => statuses.push(s),
    });
    const rename = (name: string) => documents.getState().apply((d) => setName(d, name));
    const fail = (err: unknown) => (failWith = err);
    return { documents, save, saved, problems, statuses, autosave, rename, fail };
  };

  it("saves 500 ms after the last change, once", async () => {
    const h = setup();
    h.rename("One");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY - 100);
    h.rename("Two");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY - 1);
    expect(h.saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.saved).toEqual(["Two"]);
  });

  it("flush saves a waiting change right away; with nothing waiting it does nothing", async () => {
    const h = setup();
    h.autosave.flush();
    expect(h.save).not.toHaveBeenCalled();
    h.rename("Now");
    h.autosave.flush();
    expect(h.saved).toEqual(["Now"]);
    await vi.runAllTimersAsync();
    expect(h.save).toHaveBeenCalledOnce();
  });

  it("discard forgets a waiting change", async () => {
    const h = setup();
    h.rename("Dropped");
    expect(h.autosave.unsaved()).toBe(true);
    h.autosave.discard();
    expect(h.autosave.unsaved()).toBe(false);
    await vi.runAllTimersAsync();
    await h.autosave.flush();
    expect(h.save).not.toHaveBeenCalled();
  });

  it("counts a change as saved only once a save of it worked", async () => {
    const h = setup();
    h.fail(quotaError());
    h.rename("A");
    await vi.runAllTimersAsync();
    // The timer's save failed: the change still counts as unsaved, and flush says so.
    expect(h.autosave.unsaved()).toBe(true);
    await expect(h.autosave.flush()).rejects.toThrow();
    h.fail(null);
    await h.autosave.flush();
    expect(h.autosave.unsaved()).toBe(false);
    expect(h.saved).toEqual(["A"]);
    // A save under way for the same document is shared, not repeated.
    h.rename("B");
    const first = h.autosave.flush();
    const second = h.autosave.flush();
    await Promise.all([first, second]);
    // Failed by the timer, failed and then saved by the flushes, then B once.
    expect(h.save).toHaveBeenCalledTimes(4);
  });

  it("stop saves what's waiting and stops watching", async () => {
    const h = setup();
    h.rename("Last");
    h.autosave.stop();
    h.rename("Ignored");
    await vi.runAllTimersAsync();
    expect(h.saved).toEqual(["Last"]);
  });

  it("reports a full storage once, keeps editing, and reports when saving works again", async () => {
    const h = setup();
    h.fail(quotaError());
    h.rename("A");
    await vi.runAllTimersAsync();
    h.rename("B");
    await vi.runAllTimersAsync();
    expect(h.problems).toEqual(["quota"]);
    expect(h.documents.getState().doc.name).toBe("B");
    h.fail(null);
    h.rename("C");
    await vi.runAllTimersAsync();
    expect(h.problems).toEqual(["quota", null]);
    expect(h.saved).toEqual(["C"]);
  });

  it("tells storage that can't be used apart from a full one, even if saving throws at once", async () => {
    const documents = createDocumentStore(emptyDoc());
    const problems: (string | null)[] = [];
    startAutosave(
      documents,
      () => {
        throw new Error("SecurityError");
      },
      { onProblem: (p) => problems.push(p) },
    );
    documents.getState().apply((d) => setName(d, "A"));
    await vi.runAllTimersAsync();
    expect(problems).toEqual(["unavailable"]);
    expect(isQuotaError(quotaError())).toBe(true);
    expect(isQuotaError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
    expect(isQuotaError(null)).toBe(false);
  });

  it("a flush during an older write, after an undo, still saves the undone-to version", async () => {
    const documents = createDocumentStore(emptyDoc());
    const written: string[] = [];
    const statuses: SaveStatus[] = [];
    const pending: (() => void)[] = [];
    const autosave = startAutosave(
      documents,
      (doc) =>
        new Promise<void>((resolve) =>
          pending.push(() => {
            written.push(doc.name);
            resolve();
          }),
        ),
      { onStatus: (st) => statuses.push(st) },
    );
    const rename = (name: string) => documents.getState().apply((d) => setName(d, name));
    rename("A");
    const first = autosave.flush();
    pending.shift()!();
    await first; // A is saved
    rename("B");
    void autosave.flush(); // B is being written
    documents.temporal.getState().undo(); // back to A
    const second = autosave.flush();
    pending.shift()!(); // B's write finishes
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending.shift()!(); // A is written again
    await second;
    expect(written).toEqual(["A", "B", "A"]);
    expect(autosave.unsaved()).toBe(false);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("reports only the latest save's outcome", async () => {
    const documents = createDocumentStore(emptyDoc());
    const problems: (string | null)[] = [];
    const pending: { reject(e: unknown): void }[] = [];
    let slow = true;
    const autosave = startAutosave(
      documents,
      () => (slow ? new Promise((_, reject) => pending.push({ reject })) : Promise.resolve()),
      { onProblem: (p) => problems.push(p) },
    );
    documents.getState().apply((d) => setName(d, "A"));
    const first = autosave.flush();
    slow = false;
    documents.getState().apply((d) => setName(d, "B"));
    autosave.flush();
    pending[0].reject(quotaError());
    await expect(first).rejects.toThrow();
    await vi.runAllTimersAsync();
    expect(problems).toEqual([]);
  });

  it("reports its status: pending until the latest change is saved, then saved", async () => {
    const h = setup();
    expect(h.statuses).toEqual([]);
    h.rename("A");
    expect(h.statuses).toEqual(["pending"]);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY - 1);
    h.rename("B");
    await vi.runAllTimersAsync();
    // Only changes of status are reported, never the same one twice in a row.
    expect(h.statuses).toEqual(["pending", "saved"]);
    h.rename("C");
    await vi.runAllTimersAsync();
    expect(h.statuses).toEqual(["pending", "saved", "pending", "saved"]);
  });

  it("stays pending when a change arrives while saving, and fails when the latest save does", async () => {
    const h = setup();
    h.rename("A");
    h.autosave.flush();
    h.rename("B"); // while A is being written
    await Promise.resolve();
    await Promise.resolve();
    expect(h.saved).toEqual(["A"]);
    expect(h.statuses).toEqual(["pending"]);
    h.fail(quotaError());
    await vi.runAllTimersAsync();
    expect(h.statuses).toEqual(["pending", "failed"]);
    h.fail(null);
    h.rename("C");
    await vi.runAllTimersAsync();
    expect(h.statuses).toEqual(["pending", "failed", "pending", "saved"]);
  });

  it("is saved again when a change is undone before it was saved, and idle after discard", async () => {
    const h = setup();
    h.rename("A");
    await vi.runAllTimersAsync();
    h.rename("B");
    h.documents.temporal.getState().undo();
    await h.autosave.flush();
    expect(h.statuses).toEqual(["pending", "saved", "pending", "saved"]);
    h.rename("C");
    h.autosave.discard();
    expect(h.statuses.at(-1)).toBe("idle");
  });

  it("ignores state changes that leave the document alone", async () => {
    const h = setup();
    h.documents.getState().beginGesture();
    h.documents.getState().endGesture();
    await vi.runAllTimersAsync();
    expect(h.save).not.toHaveBeenCalled();
  });
});

describe("localStorageAdapter", () => {
  it("reads, writes and removes window.localStorage keys", () => {
    const storage = localStorageAdapter();
    storage.set("primo:test", "x");
    expect(window.localStorage.getItem("primo:test")).toBe("x");
    expect(storage.get("primo:test")).toBe("x");
    storage.remove("primo:test");
    expect(storage.get("primo:test")).toBeNull();
  });

  it("reads nothing and refuses removal when storage can't be used", () => {
    const spy = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    const storage = localStorageAdapter();
    expect(storage.get("primo:project")).toBeNull();
    expect(() => storage.remove("primo:project")).toThrow(/not available/);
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

describe("openIndexedDb", () => {
  it("keeps each project's data and summary together, plus meta values", async () => {
    const factory = new IDBFactory();
    const db = await openIndexedDb(factory);
    const a = record("a", named("A"));
    await db.put(a);
    await db.put(record("b", named("B")));
    await db.setMeta(LAST_PROJECT, "b");
    // A second connection (another tab, a reload) sees the same.
    const again = await openIndexedDb(factory);
    expect((await again.list()).map((s) => s.id).sort()).toEqual(["a", "b"]);
    expect(await again.read("a")).toBe(a.raw);
    expect(await again.getMeta(LAST_PROJECT)).toBe("b");
    await again.remove("a");
    expect(await db.read("a")).toBeUndefined();
    expect((await db.list()).map((s) => s.id)).toEqual(["b"]);
    expect(await db.read("missing")).toBeUndefined();
  });

  it("rejects, never throws, once another tab's upgrade has closed the connection", async () => {
    const factory = new IDBFactory();
    const db = await openIndexedDb(factory);
    await new Promise<void>((resolve) => {
      const upgrade = factory.open("primo", 2);
      upgrade.onsuccess = () => {
        upgrade.result.close();
        resolve();
      };
    });
    let put: Promise<void> | undefined;
    expect(() => (put = db.put(record("a", named("A"))))).not.toThrow();
    await expect(put).rejects.toThrow();
    await expect(db.setMeta(LAST_PROJECT, "a")).rejects.toThrow();
    await expect(db.read("a")).rejects.toThrow();
  });

  it("rejects when the browser has no IndexedDB", async () => {
    await expect(openIndexedDb(undefined)).rejects.toThrow(/isn't available/);
  });
});

describe("thumbnails and summaries", () => {
  it("makes a static SVG of the artboard, and skips one that's too big", () => {
    const svg = thumbnailFor(withShape(emptyDoc(), "a"));
    expect(svg).toMatch(/^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).not.toContain("<style");
    let big = emptyDoc();
    // Each shape adds about 100 characters.
    for (let i = 0; i < THUMBNAIL_MAX / 50; i++) big = withShape(big, `s${i}`);
    expect(thumbnailFor(big)).toBeUndefined();
    expect(recordFor("x", big).summary).not.toHaveProperty("thumbnail");
  });

  it("lists projects newest first", async () => {
    const backend = memoryBackend([
      record("old", named("Old"), 1),
      record("new", named("New"), 3),
      record("mid", named("Mid"), 2),
    ]);
    expect((await listProjects(backend)).map((s) => s.name)).toEqual(["New", "Mid", "Old"]);
  });
});

describe("migrateLegacyProject", () => {
  it.each([1, 2, 3, 4])(
    "moves a v%i project in without loss and removes the old key",
    async (v) => {
      const raw = fixture(v);
      const backend = memoryBackend();
      const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: raw });
      await migrateLegacyProject(backend, legacy);
      const id = backend.meta.get(LAST_PROJECT)!;
      expect(await backend.read(id)).toBe(raw);
      expect(legacy.data.has(LEGACY_STORAGE_KEY)).toBe(false);
      const started = await startLibrary(backend, legacy, fresh);
      expect(started).toMatchObject({ id, chooseProject: false });
      expect(started.doc).toEqual(savedDoc(raw));
    },
  );

  it("keeps the old key while the move fails, and doesn't move it twice", async () => {
    const raw = serializeProject(named("Old"));
    const backend = memoryBackend();
    backend.failWith = quotaError();
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: raw });
    await expect(migrateLegacyProject(backend, legacy)).rejects.toThrow();
    expect(legacy.data.get(LEGACY_STORAGE_KEY)).toBe(raw);
    backend.failWith = null;
    // The old key can't be removed: the next start finds the same record.
    legacy.failWith = new Error("blocked");
    await migrateLegacyProject(backend, legacy);
    await migrateLegacyProject(backend, legacy);
    expect(backend.records.size).toBe(1);
    legacy.failWith = null;
    await migrateLegacyProject(backend, legacy);
    expect(legacy.data.size).toBe(0);
  });

  it("moved before and edited here since: leaves the record and the last project alone", async () => {
    const backend = memoryBackend([record("legacy-test01", named("Edited here"))]);
    backend.meta.set(LAST_PROJECT, "other");
    // An old-version tab saved the old project again.
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: serializeProject(named("Old")) });
    await migrateLegacyProject(backend, legacy);
    expect(backend.records.size).toBe(1);
    expect(savedDoc(await backend.read("legacy-test01")).name).toBe("Edited here");
    expect(backend.meta.get(LAST_PROJECT)).toBe("other");
    expect(legacy.data.has(LEGACY_STORAGE_KEY)).toBe(false);
  });

  it("leaves the old key alone when nothing outlives the page", async () => {
    const backend = memoryBackend([], { volatile: "unavailable" });
    const raw = serializeProject(named("Old"));
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: raw });
    await migrateLegacyProject(backend, legacy);
    expect(backend.records.size).toBe(1);
    expect(legacy.data.get(LEGACY_STORAGE_KEY)).toBe(raw);
  });

  it("keeps unreadable data as a project of its own, one per distinct text", async () => {
    const backend = memoryBackend();
    await migrateLegacyProject(backend, memoryStorage({ [LEGACY_STORAGE_KEY]: "{ precious" }));
    await migrateLegacyProject(backend, memoryStorage({ [LEGACY_STORAGE_KEY]: "{ precious" }));
    await migrateLegacyProject(backend, memoryStorage({ [LEGACY_STORAGE_KEY]: "{ other" }));
    const raws = await Promise.all((await backend.list()).map((s) => backend.read(s.id)));
    expect(raws.sort()).toEqual(["{ other", "{ precious"]);
    expect((await backend.list())[0].name).toBe(UNREADABLE_NAME);
  });
});

describe("startLibrary", () => {
  it("starts a new, unsaved project when nothing is saved", async () => {
    const backend = memoryBackend();
    const started = await startLibrary(backend, memoryStorage(), fresh);
    expect(started).toMatchObject({ doc: fresh(), chooseProject: false });
    expect(started).not.toHaveProperty("problem");
    expect(backend.records.size).toBe(0);
  });

  it("reopens the last project used", async () => {
    const backend = memoryBackend([record("a", named("A")), record("b", named("B"))]);
    backend.meta.set(LAST_PROJECT, "a");
    const started = await startLibrary(backend, memoryStorage(), fresh);
    expect(started).toMatchObject({ id: "a", chooseProject: false });
    expect(started.doc.name).toBe("A");
  });

  it("offers the saved projects when there's no last one to reopen", async () => {
    const backend = memoryBackend([record("a", named("A"))]);
    backend.meta.set(LAST_PROJECT, "deleted");
    const started = await startLibrary(backend, memoryStorage(), fresh);
    expect(started).toMatchObject({ doc: fresh(), chooseProject: true });
    expect(started.id).not.toBe("a");
  });

  it("leaves an unreadable last project as it is, and says why", async () => {
    const backend = memoryBackend([
      { summary: { id: "bad", name: "Broken", modified: 1 }, raw: "{ garbage" },
    ]);
    backend.meta.set(LAST_PROJECT, "bad");
    const started = await startLibrary(backend, memoryStorage(), fresh);
    expect(started).toMatchObject({
      doc: fresh(),
      chooseProject: true,
      unreadable: { name: "Broken", raw: "{ garbage" },
    });
    expect(started.unreadable?.error).toMatch(/JSON/i);
    expect(await backend.read("bad")).toBe("{ garbage");
  });

  it("opens the old project anyway when it can't be moved in, keeping the old key", async () => {
    const backend = memoryBackend([record("a", named("A"))]);
    backend.failWith = quotaError();
    const raw = serializeProject(named("Old"));
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: raw });
    const started = await startLibrary(backend, legacy, fresh);
    expect(started).toMatchObject({ id: "legacy-test01", problem: "quota", chooseProject: false });
    expect(started.doc.name).toBe("Old");
    expect(legacy.data.get(LEGACY_STORAGE_KEY)).toBe(raw);
    // Saved later (space freed), the next start finds it and removes the key.
    backend.failWith = null;
    await backend.put(record("legacy-test01", named("Old, edited")));
    await startLibrary(backend, legacy, fresh);
    expect(legacy.data.has(LEGACY_STORAGE_KEY)).toBe(false);
    expect(savedDoc(await backend.read("legacy-test01")).name).toBe("Old, edited");
  });

  it("puts back changes a closing page couldn't save, then forgets them", async () => {
    const backend = memoryBackend([record("a", named("A")), record("b", named("B"))]);
    backend.meta.set(LAST_PROJECT, "a");
    const scratch = memoryStorage();
    keepUnsaved(scratch, "a", serializeProject(named("A, last change")));
    keepUnsaved(scratch, "b", "{ cut short");
    const started = await startLibrary(backend, scratch, fresh);
    expect(started.doc.name).toBe("A, last change");
    expect(savedDoc(await backend.read("b")).name).toBe("B");
    expect(scratch.data.has(UNSAVED_KEY)).toBe(false);
  });
});

describe("unsaved copies", () => {
  it("are dropped only by a save that started after them", () => {
    const scratch = memoryStorage();
    keepUnsaved(scratch, "a", "one", 100);
    keepUnsaved(scratch, "b", "two", 100);
    dropUnsaved(scratch, "a", 99);
    expect(JSON.parse(scratch.data.get(UNSAVED_KEY)!)).toHaveProperty("a");
    dropUnsaved(scratch, "a", 100);
    expect(Object.keys(JSON.parse(scratch.data.get(UNSAVED_KEY)!))).toEqual(["b"]);
    dropUnsaved(scratch, "b", 200);
    expect(scratch.data.has(UNSAVED_KEY)).toBe(false);
  });

  it("never throw, even when storage is full or holds junk", () => {
    const scratch = memoryStorage({ [UNSAVED_KEY]: "not json" });
    keepUnsaved(scratch, "a", "one", 1);
    expect(JSON.parse(scratch.data.get(UNSAVED_KEY)!)).toEqual({ a: { raw: "one", at: 1 } });
    scratch.failWith = quotaError();
    expect(() => keepUnsaved(scratch, "b", "two")).not.toThrow();
    expect(() => dropUnsaved(scratch, "a", 5)).not.toThrow();
  });
});

describe("createProjectLibrary", () => {
  const setup = (records: ProjectRecord[] = [], open = "a") => {
    const backend = memoryBackend(records);
    const scratch = memoryStorage();
    const current = records.find((r) => r.summary.id === open);
    const stores = createEditorStores(current ? savedDoc(current.raw) : emptyDoc(), {
      backend,
      projectKey: open,
      scratch,
    });
    const { library } = stores;
    const problems: (string | null)[] = [];
    const detach = library.attach({ onProblem: (p) => problems.push(p) });
    const doc = () => stores.documents.getState().doc;
    const rename = (name: string) => stores.documents.getState().apply((d) => setName(d, name));
    return { backend, scratch, stores, library, detach, doc, rename, problems };
  };

  it("saves the open project under its key, and remembers it as the last one", async () => {
    const h = setup();
    h.rename("Edited");
    await h.library.flush();
    expect(savedDoc(h.backend.records.get("a")?.raw).name).toBe("Edited");
    expect(h.backend.records.get("a")?.summary.name).toBe("Edited");
    expect(h.backend.meta.get(LAST_PROJECT)).toBe("a");
  });

  it("New and Import start another project; the one that was open stays saved", async () => {
    const h = setup([record("a", named("A"))]);
    h.rename("A edited");
    h.stores.ui.getState().select(["a"]);
    expect((await h.library.create(named("Imported"), { save: true })).ok).toBe(true);
    expect(h.doc().name).toBe("Imported");
    expect(h.stores.ui.getState().selection).toEqual([]);
    expect(h.stores.documents.temporal.getState().pastStates).toHaveLength(0);
    const imported = h.library.currentId();
    expect(imported).not.toBe("a");
    expect(savedDoc(h.backend.records.get("a")?.raw).name).toBe("A edited");
    expect(savedDoc(h.backend.records.get(imported)?.raw).name).toBe("Imported");
    // A new project isn't saved until it changes.
    await h.library.create(fresh(), { save: false });
    expect(h.backend.records.size).toBe(2);
    h.rename("Now saved");
    await h.library.flush();
    expect(h.backend.records.size).toBe(3);
  });

  it("keeps the open project when it can't be saved, instead of switching", async () => {
    const h = setup([record("a", named("A")), record("b", named("B"))]);
    h.rename("A edited");
    h.backend.failWith = quotaError();
    const created = await h.library.create(fresh(), { save: false });
    expect(created).toMatchObject({ ok: false, kept: true });
    expect(!created.ok && created.error).toContain('"A edited" couldn\'t be saved');
    const opened = await h.library.open("b");
    expect(opened).toMatchObject({ ok: false, kept: true });
    expect(h.doc().name).toBe("A edited");
    expect(h.library.currentId()).toBe("a");
    expect(h.problems).toContain("quota");
    // Once it saves, switching works.
    h.backend.failWith = null;
    expect((await h.library.open("b")).ok).toBe(true);
    expect(savedDoc(h.backend.records.get("a")?.raw).name).toBe("A edited");
  });

  it("an import's failed save shows the warning, even with autosave off", async () => {
    const backend = memoryBackend();
    const stores = createEditorStores(emptyDoc(), { backend });
    backend.failWith = quotaError();
    await stores.library.create(named("Imported"), { save: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stores.ui.getState().saveProblem).toBe("quota");
  });

  it("opens a saved project, saving the open one first", async () => {
    const h = setup([record("a", named("A")), record("b", named("B"))]);
    h.rename("A edited");
    expect((await h.library.open("b")).ok).toBe(true);
    expect(h.doc().name).toBe("B");
    expect(h.library.currentId()).toBe("b");
    expect(h.backend.meta.get(LAST_PROJECT)).toBe("b");
    expect(savedDoc(h.backend.records.get("a")?.raw).name).toBe("A edited");
    // Opening it changed nothing, so nothing is written for it.
    expect(h.backend.records.get("b")?.summary.modified).toBe(1000);
  });

  it("won't open an unreadable project, and changes nothing", async () => {
    const h = setup([
      record("a", named("A")),
      { summary: { id: "bad", name: "Bad", modified: 1 }, raw: "{ nope" },
    ]);
    const read = await h.library.open("bad");
    expect(read).toMatchObject({ ok: false, raw: "{ nope" });
    expect(h.library.currentId()).toBe("a");
    expect(await h.library.open("gone")).toMatchObject({ ok: false, raw: undefined });
  });

  it("keeps a synchronous copy when the page hides with unsaved changes", async () => {
    const h = setup([record("a", named("A"))]);
    // Nothing unsaved: no copy.
    h.library.saveOnHide();
    expect(h.scratch.data.has(UNSAVED_KEY)).toBe(false);
    // The save fails (or the page goes first): the copy stays for the next start.
    h.backend.failWith = quotaError();
    h.rename("Last change");
    h.library.saveOnHide();
    await h.library.flush();
    const copies = JSON.parse(h.scratch.data.get(UNSAVED_KEY)!);
    expect(savedDoc(copies.a.raw).name).toBe("Last change");
    // A save that works drops it.
    h.backend.failWith = null;
    await h.library.flush();
    expect(h.scratch.data.has(UNSAVED_KEY)).toBe(false);
  });

  it("duplicates a project under a new project id, without opening it", async () => {
    const h = setup([record("a", named("A")), record("b", named("B", "bbbbbb"))]);
    await h.library.duplicate("b");
    h.rename("A now");
    await h.library.duplicate("a");
    const names = (await h.library.list()).map((s) => s.name).sort();
    expect(names).toEqual(["A now", "A now copy", "B", "B copy"]);
    const copy = [...h.backend.records.values()].find((r) => r.summary.name === "B copy")!;
    expect(savedDoc(copy.raw).projectId).not.toBe("bbbbbb");
    expect(h.library.currentId()).toBe("a");
  });

  it("renames the open project in the editor, and others where they're saved", async () => {
    const h = setup([record("a", named("A")), record("b", named("B"))]);
    await h.library.rename("a", "Open one");
    await h.library.flush();
    expect(h.doc().name).toBe("Open one");
    expect(h.backend.records.get("a")?.summary.name).toBe("Open one");
    await h.library.rename("b", "  ");
    expect(savedDoc(h.backend.records.get("b")?.raw).name).toBe("Untitled");
  });

  it("deletes a project and can put it back; never the open one", async () => {
    const h = setup([record("a", named("A")), record("b", named("B"))]);
    const deleted = await h.library.remove("b");
    expect(h.backend.records.has("b")).toBe(false);
    await h.library.restore(deleted!);
    expect(h.backend.records.get("b")).toEqual(record("b", named("B")));
    await expect(h.library.remove("a")).rejects.toThrow(/open project/);
  });

  it("reports saves that can't be kept past the page, for the reason storage was refused", async () => {
    for (const reason of ["quota", "unavailable"] as const) {
      const backend = memoryBackend([], { volatile: reason });
      const scratch = memoryStorage();
      const stores = createEditorStores(emptyDoc(), { backend, scratch });
      const problems: (string | null)[] = [];
      stores.library.attach({ onProblem: (p) => problems.push(p) });
      stores.documents.getState().apply((d) => setName(d, "X"));
      stores.library.saveOnHide();
      await stores.library.flush();
      expect(problems).toEqual([reason]);
      // It's still kept for this visit, so switching projects loses nothing, and
      // the synchronous copy is kept: it's all that lasts.
      expect(backend.records.size).toBe(1);
      expect(scratch.data.has(UNSAVED_KEY)).toBe(true);
    }
  });
});

describe("startEditor", () => {
  it("keeps projects in memory when the browser won't give storage, and says so", async () => {
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: serializeProject(named("Old")) });
    const stores = await startEditor(() => Promise.reject(new Error("SecurityError")), legacy);
    expect(stores.documents.getState().doc.name).toBe("Old");
    expect(stores.ui.getState().saveProblem).toBe("unavailable");
    expect(stores.library.backend.volatile).toBe("unavailable");
    expect(legacy.data.has(LEGACY_STORAGE_KEY)).toBe(true);
    const full = await startEditor(() => Promise.reject(quotaError()), memoryStorage());
    expect(full.ui.getState().saveProblem).toBe("quota");
  });

  it("keeps the database when reading it fails, starting a new project with the warning", async () => {
    const backend = memoryBackend([record("a", named("A"))]);
    backend.list = () => Promise.reject(new Error("broken"));
    const stores = await startEditor(async () => backend, memoryStorage());
    expect(stores.library.backend).toBe(backend);
    expect(stores.ui.getState().saveProblem).toBe("unavailable");
    expect(stores.documents.getState().doc.root).toEqual([]);
  });

  it("opens the Projects dialog when there's no project to reopen", async () => {
    const backend = memoryBackend([record("a", named("A"))]);
    const stores = await startEditor(async () => backend, memoryStorage());
    expect(stores.ui.getState().projectsOpen).toBe(true);
    expect(stores.ui.getState().saveProblem).toBeNull();
  });

  it("explains an unreadable project and offers its data", async () => {
    const backend = memoryBackend([
      { summary: { id: "bad", name: "Broken", modified: 1 }, raw: "{ precious" },
    ]);
    backend.meta.set(LAST_PROJECT, "bad");
    const download = vi.fn();
    const stores = await startEditor(async () => backend, memoryStorage(), download);
    const notice = stores.ui.getState().notice!;
    expect(notice.message).toContain('"Broken" couldn\'t be opened');
    notice.action!.run();
    expect(download).toHaveBeenCalledWith(
      "primo-unreadable-project.json",
      "{ precious",
      "application/json",
    );
  });
});
