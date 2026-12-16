import { nanoid } from "nanoid";
import { LEGACY_STORAGE_KEY } from "@/core/brand";
import { buildIR, serializeSvg } from "@/core/export";
import { createDocument } from "@/core/model/defaults";
import { setName } from "@/core/model/settings";
import type { PrimoDocument } from "@/core/model/types";
import {
  describeProjectError,
  parseProject,
  serializeProject,
  withNewProjectId,
} from "@/core/persistence/project-file";
import {
  problemOf,
  startAutosave,
  type Autosave,
  type AutosaveOptions,
  type SaveProblem,
} from "./autosave";
import type { DocumentStore } from "./document-store";
import type { PlaybackStore } from "./playback-store";
import {
  memoryBackend,
  type ProjectBackend,
  type ProjectRecord,
  type ProjectSummary,
} from "./project-db";
import type { StorageAdapter } from "./storage";
import type { UiStore } from "./ui-store";
import { clearUnsaved, dropUnsaved, keepUnsaved, readCopies } from "./unsaved";

/** The `meta` key naming the project to reopen on the next start. */
export const LAST_PROJECT = "lastProject";
/** Thumbnails longer than this (characters of SVG) aren't kept. */
export const THUMBNAIL_MAX = 32 * 1024;
/** The name of a migrated project whose data couldn't be read. */
export const UNREADABLE_NAME = "Unreadable project";

/** A new record id. Record ids are storage keys only; they never reach exported files. */
export const newRecordId = (): string => nanoid();

/**
 * A small picture of the artboard for the Projects dialog: the exported SVG
 * at rest, without its animation CSS. None if it is too big or can't be
 * exported.
 */
export function thumbnailFor(doc: PrimoDocument): string | undefined {
  try {
    const svg = serializeSvg(buildIR(doc).svg);
    return svg.length <= THUMBNAIL_MAX ? svg : undefined;
  } catch {
    return undefined;
  }
}

/** What's stored for `doc` under `id`. Pass `raw` to keep text exactly as it was read. */
export function recordFor(
  id: string,
  doc: PrimoDocument,
  options: { modified?: number; raw?: string } = {},
): ProjectRecord {
  const thumbnail = thumbnailFor(doc);
  return {
    summary: {
      id,
      name: doc.name,
      modified: options.modified ?? Date.now(),
      ...(thumbnail !== undefined && { thumbnail }),
    },
    raw: options.raw ?? serializeProject(doc),
  };
}

/** A stored project, read: its document, or why it couldn't be read. */
export type ReadResult =
  | { ok: true; doc: PrimoDocument }
  | {
      ok: false;
      /** For the user: one line, then details. */
      error: string;
      /** The stored text, if there is any, so it can be downloaded. */
      raw?: string;
      /** Not switched: the open project couldn't be saved, so it was kept open. */
      kept?: true;
    };

const failed = (error: string, raw?: string): ReadResult => ({ ok: false, error, raw });

export async function readProject(backend: ProjectBackend, id: string): Promise<ReadResult> {
  const raw = await backend.read(id);
  if (raw === undefined) return failed("It's no longer saved in this browser.");
  const parsed = parseProject(raw);
  return parsed.ok
    ? { ok: true, doc: parsed.value }
    : failed(describeProjectError(parsed.error), raw);
}

/** Saved projects, the most recently saved first. */
export async function listProjects(backend: ProjectBackend): Promise<ProjectSummary[]> {
  return (await backend.list()).sort((a, b) => b.modified - a.modified);
}

/** A short, stable hash, so the same unreadable data always gets the same record. */
function hashOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** The record the old localStorage project goes to, and the project in it (if readable). */
export function legacyRecord(raw: string): { id: string; doc?: PrimoDocument } {
  const parsed = parseProject(raw);
  return parsed.ok
    ? { id: `legacy-${parsed.value.projectId}`, doc: parsed.value }
    : { id: `legacy-unreadable-${hashOf(raw)}` };
}

/**
 * Move the project earlier versions kept in localStorage into the database,
 * as it is (it's upgraded when opened), and make it the one to reopen. The
 * old key is removed only once the move has worked, and never when nothing
 * outlives the page.
 *
 * If the record is there already, it was moved before, and the key is back
 * (an old-version tab saved again) or couldn't be removed. The record may have
 * been edited here since, so it is left alone, nothing else is reopened in its
 * place, and the key is just removed.
 */
export async function migrateLegacyProject(
  backend: ProjectBackend,
  legacy: StorageAdapter,
): Promise<void> {
  const raw = legacy.get(LEGACY_STORAGE_KEY);
  if (raw === null) return;
  const { id, doc } = legacyRecord(raw);
  if ((await backend.read(id)) === undefined) {
    await backend.put(
      doc
        ? recordFor(id, doc, { raw })
        : { summary: { id, name: UNREADABLE_NAME, modified: Date.now() }, raw },
    );
    await backend.setMeta(LAST_PROJECT, id);
  }
  if (backend.volatile) return;
  try {
    legacy.remove(LEGACY_STORAGE_KEY);
  } catch {
    // It's in the database; the next start finds the record and tries again.
  }
}

/**
 * Put copies of projects that a page took as it closed, before its save
 * finished (see `unsaved.ts`), into the database, then forget them. A copy
 * that can't be read is dropped: the database has the project as last saved.
 */
export async function recoverUnsaved(backend: ProjectBackend, storage: StorageAdapter) {
  const copies = readCopies(storage);
  const ids = Object.keys(copies);
  if (ids.length === 0) return;
  for (const id of ids) {
    const raw = copies[id]?.raw;
    const parsed = typeof raw === "string" ? parseProject(raw) : null;
    if (parsed?.ok && (await backend.read(id)) !== raw) {
      await backend.put(recordFor(id, parsed.value, { raw }));
    }
  }
  if (!backend.volatile) clearUnsaved(storage);
}

/** Where the editor starts. */
export interface Startup {
  /** The open project's record id. */
  id: string;
  doc: PrimoDocument;
  /** Show the Projects dialog: projects are saved, but there's none to reopen. */
  chooseProject: boolean;
  /** The project to reopen couldn't be read: its name, why, and its data. */
  unreadable?: { name: string; error: string; raw?: string };
  /** Saving already failed while starting. */
  problem?: SaveProblem;
}

/**
 * Find the project to open: move the old localStorage project in, put back
 * changes a closing page couldn't save, then reopen the last project used.
 * With none, start a new (unsaved) one, and offer the saved ones if there are
 * any. A project that can't be read is left as it is.
 *
 * If the old project can't be moved in (storage full), it is opened anyway,
 * under the record it would have had, and the old key is kept: saving it
 * later moves it in.
 */
export async function startLibrary(
  backend: ProjectBackend,
  legacy: StorageAdapter,
  fresh: () => PrimoDocument = createDocument,
): Promise<Startup> {
  let problem: SaveProblem | undefined;
  try {
    await migrateLegacyProject(backend, legacy);
  } catch (err) {
    problem = problemOf(err);
    const raw = legacy.get(LEGACY_STORAGE_KEY);
    const old = raw === null ? null : legacyRecord(raw);
    if (old?.doc) return { id: old.id, doc: old.doc, chooseProject: false, problem };
  }
  try {
    await recoverUnsaved(backend, legacy);
  } catch (err) {
    problem ??= problemOf(err);
  }
  const saved = await backend.list();
  const last = await backend.getMeta(LAST_PROJECT);
  const lastSummary = saved.find((s) => s.id === last);
  const start = {
    id: newRecordId(),
    doc: fresh(),
    chooseProject: saved.length > 0,
    ...(problem && { problem }),
  };
  if (!lastSummary) return start;
  const read = await readProject(backend, lastSummary.id);
  if (read.ok) return { ...start, id: lastSummary.id, doc: read.doc, chooseProject: false };
  return { ...start, unreadable: { name: lastSummary.name, error: read.error, raw: read.raw } };
}

/** The stores the library swaps a project into. */
export interface LibraryStores {
  documents: DocumentStore;
  ui: UiStore;
  playback: PlaybackStore;
}

/**
 * The saved projects, and the open one. Opening, creating and importing
 * switch the editor to another project once the open one is saved; if it
 * can't be saved, they don't switch. Nothing is ever overwritten by another
 * project.
 */
export interface ProjectLibrary {
  readonly backend: ProjectBackend;
  /** The open project's record id. */
  currentId(): string;
  /** Saved projects, newest first. A change waiting to be saved is saved first. */
  list(): Promise<ProjectSummary[]>;
  /**
   * Save the open project as it changes, until the returned function is
   * called (which saves what's waiting). Only one at a time.
   */
  attach(options?: Pick<AutosaveOptions, "onProblem" | "onStatus">): () => void;
  /** Save a waiting change now. Never rejects: failures go to the save warning. */
  flush(): Promise<void>;
  /**
   * The page is being hidden or closed: save, and keep a synchronous copy
   * of unsaved changes in case the page goes before the save finishes.
   */
  saveOnHide(): void;
  /** Switch to a saved project. If it can't be read, or the open one can't be saved, nothing changes. */
  open(id: string): Promise<ReadResult>;
  /**
   * Switch to a new project, unless the open one can't be saved. With
   * `save`, the new one is saved at once; otherwise on its first change.
   */
  create(doc: PrimoDocument, options: { save: boolean }): Promise<ReadResult>;
  /** Save a copy, with a new project id, without opening it. */
  duplicate(id: string): Promise<ReadResult>;
  rename(id: string, name: string): Promise<ReadResult>;
  /** Delete a saved project (not the open one). Returns what was deleted, to restore it. */
  remove(id: string): Promise<ProjectRecord | undefined>;
  /** Put back a deleted project. */
  restore(record: ProjectRecord): Promise<void>;
}

/** Thrown by saves to a backend that keeps nothing past the page, for its reason. */
const notKept = (reason: SaveProblem) =>
  new DOMException(
    "Projects aren't kept in this browser",
    reason === "quota" ? "QuotaExceededError" : "InvalidStateError",
  );

export function createProjectLibrary(
  stores: LibraryStores,
  backend: ProjectBackend = memoryBackend(),
  startId: string = newRecordId(),
  /** Synchronous storage for copies taken as the page closes (see `unsaved.ts`). */
  scratch?: StorageAdapter,
): ProjectLibrary {
  let current = startId;
  let autosave: Autosave | null = null;

  const remember = (id: string) => backend.setMeta(LAST_PROJECT, id);
  const isCurrent = (id: string) => id === current;
  const currentDoc = () => stores.documents.getState().doc;

  /** Save `doc` as the open project. Starts writing before it returns. */
  const save = async (doc: PrimoDocument) => {
    const id = current;
    const at = Date.now();
    // Both writes start now, in order, so a project opened next is remembered after this one.
    await Promise.all([backend.put(recordFor(id, doc)), remember(id)]);
    if (backend.volatile) throw notKept(backend.volatile);
    // Not when nothing else lasts: then the copy is all that's left on the next visit.
    if (scratch) dropUnsaved(scratch, id, at);
  };

  /** Save the open project before leaving it. Null once it's saved; otherwise why it isn't. */
  const saveBeforeLeaving = async (): Promise<ReadResult | null> => {
    if (!autosave) return null;
    try {
      // Changes made while it saved are saved too.
      while (autosave.unsaved()) await autosave.flush();
      return null;
    } catch {
      return {
        ok: false,
        kept: true,
        error: `"${currentDoc().name}" couldn't be saved, so it is still open. Download the project file (Project ▾) to keep a copy, or free up space and try again.`,
      };
    }
  };

  const switchTo = (id: string, doc: PrimoDocument, saveNow: boolean) => {
    current = id;
    const { documents, ui, playback } = stores;
    documents.getState().reset(doc);
    if (autosave) {
      if (saveNow) autosave.flush().catch(() => {});
      else autosave.discard();
    } else if (saveNow) {
      save(doc).catch((err: unknown) => ui.getState().setSaveProblem(problemOf(err)));
    }
    // Playback belongs to the old project too (its length override, the playhead).
    playback.getState().reset();
    const view = ui.getState();
    view.setMode("edit");
    // Messages about the old project no longer apply.
    view.dismissNotice();
    view.select([]);
    view.setTool("select");
    view.zoomFit();
  };

  /** The project's document: the open one as it is now, or a saved one read back. */
  const docOf = (id: string): Promise<ReadResult> =>
    isCurrent(id) ? Promise.resolve({ ok: true, doc: currentDoc() }) : readProject(backend, id);

  const flush = async () => {
    await autosave?.flush().catch(() => {});
  };

  return {
    backend,
    currentId: () => current,
    async list() {
      await flush();
      return listProjects(backend);
    },
    attach(options = {}) {
      autosave?.stop();
      const own = startAutosave(stores.documents, save, options);
      autosave = own;
      return () => {
        own.stop();
        if (autosave === own) autosave = null;
      };
    },
    flush,
    saveOnHide() {
      if (!autosave) return;
      if (scratch && autosave.unsaved()) {
        keepUnsaved(scratch, current, serializeProject(currentDoc()));
      }
      void flush();
    },
    async open(id) {
      if (isCurrent(id)) return { ok: true, doc: currentDoc() };
      const read = await readProject(backend, id);
      if (!read.ok) return read;
      const kept = await saveBeforeLeaving();
      if (kept) return kept;
      switchTo(id, read.doc, false);
      remember(id).catch(() => {});
      return read;
    },
    async create(doc, { save: saveNow }) {
      const kept = await saveBeforeLeaving();
      if (kept) return kept;
      switchTo(newRecordId(), doc, saveNow);
      return { ok: true, doc };
    },
    async duplicate(id) {
      const read = await docOf(id);
      if (!read.ok) return read;
      const copy = withNewProjectId(setName(read.doc, `${read.doc.name} copy`));
      await backend.put(recordFor(newRecordId(), copy));
      return { ok: true, doc: copy };
    },
    async rename(id, name) {
      if (isCurrent(id)) {
        stores.documents.getState().apply((d) => setName(d, name));
        void flush();
        return { ok: true, doc: currentDoc() };
      }
      const read = await readProject(backend, id);
      if (!read.ok) return read;
      const doc = setName(read.doc, name);
      if (doc !== read.doc) await backend.put(recordFor(id, doc));
      return { ok: true, doc };
    },
    async remove(id) {
      if (isCurrent(id)) throw new Error("The open project can't be deleted");
      const [raw, summary] = await Promise.all([
        backend.read(id),
        backend.list().then((all) => all.find((s) => s.id === id)),
      ]);
      await backend.remove(id);
      return raw !== undefined && summary ? { summary, raw } : undefined;
    },
    restore: (record) => backend.put(record),
  };
}
