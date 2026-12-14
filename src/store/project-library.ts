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
import { startAutosave, type Autosave, type AutosaveOptions } from "./autosave";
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

/**
 * Move the project earlier versions kept in localStorage into the database,
 * as it is (it's upgraded when opened), and make it the one to reopen. The
 * old key is removed only once the move has worked, and never when nothing
 * outlives the page. Running again (another tab, or a removal that failed)
 * finds the same record and adds nothing.
 */
export async function migrateLegacyProject(
  backend: ProjectBackend,
  legacy: StorageAdapter,
): Promise<void> {
  const raw = legacy.get(LEGACY_STORAGE_KEY);
  if (raw === null) return;
  const parsed = parseProject(raw);
  let id = parsed.ok ? `legacy-${parsed.value.projectId}` : "legacy-unreadable";
  const existing = await backend.read(id);
  if (existing !== raw) {
    if (existing !== undefined) id = newRecordId();
    await backend.put(
      parsed.ok
        ? recordFor(id, parsed.value, { raw })
        : { summary: { id, name: UNREADABLE_NAME, modified: Date.now() }, raw },
    );
  }
  await backend.setMeta(LAST_PROJECT, id);
  if (backend.volatile) return;
  try {
    legacy.remove(LEGACY_STORAGE_KEY);
  } catch {
    // It's in the database; the next start finds the same record and tries again.
  }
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
}

/**
 * Find the project to open: move the old localStorage project in, then reopen
 * the last project used. With none, start a new (unsaved) one, and offer the
 * saved ones if there are any. A project that can't be read is left as it is.
 */
export async function startLibrary(
  backend: ProjectBackend,
  legacy: StorageAdapter,
  fresh: () => PrimoDocument = createDocument,
): Promise<Startup> {
  await migrateLegacyProject(backend, legacy);
  const saved = await backend.list();
  const last = await backend.getMeta(LAST_PROJECT);
  const lastSummary = saved.find((s) => s.id === last);
  const start = { id: newRecordId(), doc: fresh(), chooseProject: saved.length > 0 };
  if (!lastSummary) return start;
  const read = await readProject(backend, lastSummary.id);
  if (read.ok) return { id: lastSummary.id, doc: read.doc, chooseProject: false };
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
 * switch the editor to another project, after saving the open one; nothing
 * is ever overwritten by another project.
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
  attach(options?: Pick<AutosaveOptions, "onProblem">): () => void;
  /** Save a waiting change now. */
  flush(): void;
  /** Switch to a saved project. If it can't be read, nothing changes. */
  open(id: string): Promise<ReadResult>;
  /** Switch to a new project. With `save`, it is saved at once; otherwise on its first change. */
  create(doc: PrimoDocument, options: { save: boolean }): void;
  /** Save a copy, with a new project id, without opening it. */
  duplicate(id: string): Promise<ReadResult>;
  rename(id: string, name: string): Promise<ReadResult>;
  /** Delete a saved project (not the open one). Returns what was deleted, to restore it. */
  remove(id: string): Promise<ProjectRecord | undefined>;
  /** Put back a deleted project. */
  restore(record: ProjectRecord): Promise<void>;
}

/** Thrown by saves to a backend that keeps nothing past the page. */
const notKept = () => new DOMException("Projects aren't kept in this browser", "InvalidStateError");

export function createProjectLibrary(
  stores: LibraryStores,
  backend: ProjectBackend = memoryBackend(),
  startId: string = newRecordId(),
): ProjectLibrary {
  let current = startId;
  let autosave: Autosave | null = null;

  const remember = (id: string) => backend.setMeta(LAST_PROJECT, id);

  /** Save `doc` as the open project. Starts writing before it returns. */
  const save = async (doc: PrimoDocument) => {
    // Both writes start now, in order, so a project opened next is remembered after this one.
    await Promise.all([backend.put(recordFor(current, doc)), remember(current)]);
    if (backend.volatile) throw notKept();
  };

  const switchTo = (id: string, doc: PrimoDocument, saveNow: boolean) => {
    autosave?.flush();
    current = id;
    const { documents, ui, playback } = stores;
    documents.getState().reset(doc);
    if (saveNow) {
      if (autosave) autosave.flush();
      else save(doc).catch(() => {});
    } else {
      autosave?.discard();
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

  const isCurrent = (id: string) => id === current;
  const currentDoc = () => stores.documents.getState().doc;

  /** The project's document: the open one as it is now, or a saved one read back. */
  const docOf = (id: string): Promise<ReadResult> =>
    isCurrent(id) ? Promise.resolve({ ok: true, doc: currentDoc() }) : readProject(backend, id);

  return {
    backend,
    currentId: () => current,
    list() {
      autosave?.flush();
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
    flush: () => autosave?.flush(),
    async open(id) {
      if (isCurrent(id)) return { ok: true, doc: currentDoc() };
      const read = await readProject(backend, id);
      if (read.ok) {
        switchTo(id, read.doc, false);
        remember(id).catch(() => {});
      }
      return read;
    },
    create(doc, { save: saveNow }) {
      switchTo(newRecordId(), doc, saveNow);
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
        autosave?.flush();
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
