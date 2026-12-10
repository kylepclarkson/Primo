import { NAME_MAX } from "./defaults";
import type { PrimoDocument } from "./types";

/** Limits for artboard size, in artboard units. */
export const ARTBOARD_MIN = 1;
export const ARTBOARD_MAX = 10000;
/** Limits for the grid size. */
export const GRID_MIN = 1;
export const GRID_MAX = 1000;

export type ArtboardPatch = Partial<PrimoDocument["artboard"]>;
export type GridPatch = Partial<PrimoDocument["grid"]>;

const inRange = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

/** "none" and "transparent" mean no background, which is stored as null. */
const normalizeBackground = (bg: string | null): string | null =>
  bg === null || ["none", "transparent"].includes(bg.trim().toLowerCase()) ? null : bg;

/**
 * Change artboard settings. Sizes outside [ARTBOARD_MIN, ARTBOARD_MAX] are
 * ignored, and so are undefined keys. Returns the same document if nothing
 * changes. A background of "none" or "transparent" is stored as null (no
 * background); other colors are stored as given, and export validates them.
 */
export function setArtboard(doc: PrimoDocument, patch: ArtboardPatch): PrimoDocument {
  const next = { ...doc.artboard };
  if (inRange(patch.width, ARTBOARD_MIN, ARTBOARD_MAX)) next.width = patch.width;
  if (inRange(patch.height, ARTBOARD_MIN, ARTBOARD_MAX)) next.height = patch.height;
  if (patch.background !== undefined) next.background = normalizeBackground(patch.background);
  const same =
    next.width === doc.artboard.width &&
    next.height === doc.artboard.height &&
    next.background === doc.artboard.background;
  return same ? doc : { ...doc, artboard: next };
}

/** Change grid settings. Sizes outside [GRID_MIN, GRID_MAX] are ignored. */
export function setGrid(doc: PrimoDocument, patch: GridPatch): PrimoDocument {
  const next = { ...doc.grid };
  if (inRange(patch.size, GRID_MIN, GRID_MAX)) next.size = patch.size;
  if (typeof patch.snap === "boolean") next.snap = patch.snap;
  const same = next.size === doc.grid.size && next.snap === doc.grid.snap;
  return same ? doc : { ...doc, grid: next };
}

/** Longest project name. Matches the limit on imported files. */
export const PROJECT_NAME_MAX = NAME_MAX;

/** Rename the project. Blank names become "Untitled". */
export function setName(doc: PrimoDocument, name: string): PrimoDocument {
  const next = name.trim().slice(0, PROJECT_NAME_MAX) || "Untitled";
  return next === doc.name ? doc : { ...doc, name: next };
}
