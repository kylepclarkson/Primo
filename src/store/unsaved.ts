import { CLASS_PREFIX } from "@/core/brand";
import type { StorageAdapter } from "./storage";

/**
 * A database write started as the page closes may not finish. So, when the
 * page is hidden with changes not yet saved, the open project is also copied
 * here, in localStorage (written at once). The copy is dropped when a save
 * started after it works; one that's left over is put into the database on
 * the next start.
 */
export const UNSAVED_KEY = `${CLASS_PREFIX}:unsaved`;

/** Copies by record id: the project file text, and when it was taken. */
export type Copies = Record<string, { raw: string; at: number }>;

export function readCopies(storage: StorageAdapter): Copies {
  try {
    const value: unknown = JSON.parse(storage.get(UNSAVED_KEY) ?? "{}");
    return typeof value === "object" && value !== null ? (value as Copies) : {};
  } catch {
    return {};
  }
}

function writeCopies(storage: StorageAdapter, copies: Copies) {
  if (Object.keys(copies).length === 0) storage.remove(UNSAVED_KEY);
  else storage.set(UNSAVED_KEY, JSON.stringify(copies));
}

/** Keep a copy of project `id`. Never throws: a full or disabled storage just keeps nothing. */
export function keepUnsaved(storage: StorageAdapter, id: string, raw: string, at = Date.now()) {
  try {
    writeCopies(storage, { ...readCopies(storage), [id]: { raw, at } });
  } catch {
    // Nothing more can be done as the page closes.
  }
}

/** Forget every copy. Never throws. */
export function clearUnsaved(storage: StorageAdapter) {
  try {
    storage.remove(UNSAVED_KEY);
  } catch {
    // Put back again next time: the same text, so harmless.
  }
}

/** A save of `id` that started at `since` worked: drop a copy taken no later. */
export function dropUnsaved(storage: StorageAdapter, id: string, since: number) {
  const copies = readCopies(storage);
  const copy = copies[id];
  if (!copy || copy.at > since) return;
  delete copies[id];
  try {
    writeCopies(storage, copies);
  } catch {
    // Left over, it is put back on the next start: the same text, so harmless.
  }
}
