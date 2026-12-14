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
import { AUTOSAVE_DELAY, isQuotaError, startAutosave } from "./autosave";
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
    const autosave = startAutosave(documents, save, { onProblem: (p) => problems.push(p) });
    const rename = (name: string) => documents.getState().apply((d) => setName(d, name));
    const fail = (err: unknown) => (failWith = err);
    return { documents, save, saved, problems, autosave, rename, fail };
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
    h.autosave.discard();
    await vi.runAllTimersAsync();
    h.autosave.flush();
    expect(h.save).not.toHaveBeenCalled();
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
    autosave.flush();
    slow = false;
    documents.getState().apply((d) => setName(d, "B"));
    autosave.flush();
    pending[0].reject(quotaError());
    await vi.runAllTimersAsync();
    expect(problems).toEqual([]);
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
  it("reads and removes window.localStorage keys", () => {
    window.localStorage.setItem("primo:test", "x");
    const storage = localStorageAdapter();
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

  it("never overwrites a different record, and leaves the old key alone when nothing is kept", async () => {
    const backend = memoryBackend([], { volatile: true });
    await backend.put(record("legacy-test01", named("Already here")));
    const raw = serializeProject(named("Old"));
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: raw });
    await migrateLegacyProject(backend, legacy);
    expect(backend.records.size).toBe(2);
    expect(savedDoc(await backend.read("legacy-test01")).name).toBe("Already here");
    expect(legacy.data.get(LEGACY_STORAGE_KEY)).toBe(raw);
  });

  it("keeps unreadable data as a project of its own", async () => {
    const backend = memoryBackend();
    await migrateLegacyProject(backend, memoryStorage({ [LEGACY_STORAGE_KEY]: "{ precious" }));
    const [summary] = await backend.list();
    expect(summary.name).toBe(UNREADABLE_NAME);
    expect(await backend.read(summary.id)).toBe("{ precious");
  });
});

describe("startLibrary", () => {
  it("starts a new, unsaved project when nothing is saved", async () => {
    const backend = memoryBackend();
    const started = await startLibrary(backend, memoryStorage(), fresh);
    expect(started).toMatchObject({ doc: fresh(), chooseProject: false });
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
});

describe("createProjectLibrary", () => {
  const setup = (records: ProjectRecord[] = [], open = "a") => {
    const backend = memoryBackend(records);
    const current = records.find((r) => r.summary.id === open);
    const stores = createEditorStores(current ? savedDoc(current.raw) : emptyDoc(), {
      backend,
      projectKey: open,
    });
    const { library } = stores;
    const detach = library.attach();
    const doc = () => stores.documents.getState().doc;
    const rename = (name: string) => stores.documents.getState().apply((d) => setName(d, name));
    return { backend, stores, library, detach, doc, rename };
  };

  it("saves the open project under its key, and remembers it as the last one", () => {
    const h = setup();
    h.rename("Edited");
    h.library.flush();
    expect(savedDoc(h.backend.records.get("a")?.raw).name).toBe("Edited");
    expect(h.backend.records.get("a")?.summary.name).toBe("Edited");
    expect(h.backend.meta.get(LAST_PROJECT)).toBe("a");
  });

  it("New and Import start another project; the one that was open stays saved", () => {
    const h = setup([record("a", named("A"))]);
    h.rename("A edited");
    h.stores.ui.getState().select(["a"]);
    h.library.create(named("Imported"), { save: true });
    expect(h.doc().name).toBe("Imported");
    expect(h.stores.ui.getState().selection).toEqual([]);
    expect(h.stores.documents.temporal.getState().pastStates).toHaveLength(0);
    const imported = h.library.currentId();
    expect(imported).not.toBe("a");
    expect(savedDoc(h.backend.records.get("a")?.raw).name).toBe("A edited");
    expect(savedDoc(h.backend.records.get(imported)?.raw).name).toBe("Imported");
    // A new project isn't saved until it changes.
    h.library.create(fresh(), { save: false });
    expect(h.backend.records.size).toBe(2);
    h.rename("Now saved");
    h.library.flush();
    expect(h.backend.records.size).toBe(3);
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

  it("duplicates a project under a new project id, without opening it", async () => {
    const h = setup([record("a", named("A")), record("b", named("B", "bbbbbb"))]);
    await h.library.duplicate("b");
    h.rename("A now");
    await h.library.duplicate("a");
    const names = (await h.library.list()).map((s) => s.name).sort();
    expect(names).toEqual(
      ["A copy", "A now", "A now copy", "B", "B copy"].filter((n) => n !== "A copy"),
    );
    const copy = [...h.backend.records.values()].find((r) => r.summary.name === "B copy")!;
    expect(savedDoc(copy.raw).projectId).not.toBe("bbbbbb");
    expect(h.library.currentId()).toBe("a");
  });

  it("renames the open project in the editor, and others where they're saved", async () => {
    const h = setup([record("a", named("A")), record("b", named("B"))]);
    await h.library.rename("a", "Open one");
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

  it("reports saves that can't be kept past the page", async () => {
    const backend = memoryBackend([], { volatile: true });
    const stores = createEditorStores(emptyDoc(), { backend });
    const problems: (string | null)[] = [];
    stores.library.attach({ onProblem: (p) => problems.push(p) });
    stores.documents.getState().apply((d) => setName(d, "X"));
    stores.library.flush();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(problems).toEqual(["unavailable"]);
    // It's still kept for this visit, so switching projects loses nothing.
    expect(backend.records.size).toBe(1);
  });
});

describe("startEditor", () => {
  it("keeps projects in memory when the browser won't give storage, and says so", async () => {
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: serializeProject(named("Old")) });
    const stores = await startEditor(() => Promise.reject(new Error("SecurityError")), legacy);
    expect(stores.documents.getState().doc.name).toBe("Old");
    expect(stores.ui.getState().saveProblem).toBe("unavailable");
    expect(stores.library.backend.volatile).toBe(true);
    expect(legacy.data.has(LEGACY_STORAGE_KEY)).toBe(true);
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
