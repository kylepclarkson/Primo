/**
 * Project files and stored projects: `{ format, version, document }`. Layers
 * on the clipboard use the same envelope with their own `format`.
 *
 * `parseProject` is the only way untrusted JSON becomes a document. It parses,
 * migrates old versions forward, validates with zod and the structural
 * checks, and returns a Result rather than throwing, with a message a user can
 * read.
 */
import { NODES_CLIPBOARD_FORMAT, PROJECT_FILE_EXTENSION, PROJECT_FILE_FORMAT } from "../brand";
import { fileBaseFor } from "../export";
import { isCssSafeId, newProjectId } from "../model/ids";
import type { PrimoDocument } from "../model/types";
import { validateDocument } from "../model/validate";
import { shapes, type ShapeRegistry } from "../shapes";
import { documentSchema } from "./schema";

/** The file format version this build writes. */
export const CURRENT_VERSION = 6;

/**
 * Upgrades, keyed by the version they upgrade from: `MIGRATIONS[n]` turns a
 * version-n document into version n + 1. Each is a pure function of plain
 * JSON. Never edit one once released; add the next instead, and keep a
 * fixture file of every version (see `fixtures/`).
 */
export const MIGRATIONS: Readonly<Record<number, (document: unknown) => unknown>> = {
  1: pathsToSubpaths,
  2: (document) => document,
  3: scaleToXY,
  4: (document) => document,
  5: (document) => document,
};

/*
 * v5 → v6 changes nothing: v6 adds gradient strokes (and their per-stop
 * stroke keyframes), and every v5 stroke (a color) is still valid. The
 * version goes up so that older builds refuse a project with a gradient
 * stroke as "made with a newer version" rather than as damaged.
 */

/*
 * v4 → v5 changes nothing: v5 adds the text shape, and every v4 document is
 * still valid. The version goes up so that older builds refuse a project
 * with text as "made with a newer version" rather than as damaged.
 */

/**
 * v3 → v4: a scale keyframe's single factor `n` becomes `{ x: n, y: n }`, so
 * scale can differ per axis. Anything unexpected is left as it is, for
 * validation to report.
 */
function scaleToXY(document: unknown): unknown {
  if (!isRecord(document) || !isRecord(document.nodes)) return document;
  const nodes: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(document.nodes)) {
    const animation = isRecord(node) ? node.animation : null;
    if (!isRecord(node) || !isRecord(animation) || !Array.isArray(animation.tracks)) {
      nodes[id] = node;
      continue;
    }
    const tracks = animation.tracks.map((track: unknown) =>
      isRecord(track) && track.prop === "scale" && Array.isArray(track.keyframes)
        ? {
            ...track,
            keyframes: track.keyframes.map((kf: unknown) =>
              isRecord(kf) && typeof kf.value === "number"
                ? { ...kf, value: { x: kf.value, y: kf.value } }
                : kf,
            ),
          }
        : track,
    );
    nodes[id] = { ...node, animation: { ...animation, tracks } };
  }
  return { ...document, nodes };
}

/*
 * v2 → v3 changes nothing: v3 adds gradient fills, and every v2 fill (a
 * color) is still valid. The version goes up so that older builds refuse a
 * project with gradients as "made with a newer version" rather than as
 * damaged.
 */

/**
 * v1 → v2: a path's `{ points, closed }` (straight segments only) becomes
 * `{ subpaths: [{ nodes, closed }], fillRule: "nonzero" }`, which can also
 * hold curves, several pieces and holes. Anything unexpected is left as it
 * is, for validation to report.
 */
function pathsToSubpaths(document: unknown): unknown {
  if (!isRecord(document) || !isRecord(document.nodes)) return document;
  const nodes: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(document.nodes)) {
    const geometry = isRecord(node) && node.shape === "path" ? node.geometry : null;
    if (isRecord(node) && isRecord(geometry) && Array.isArray(geometry.points)) {
      const { points, closed, ...rest } = geometry;
      nodes[id] = {
        ...node,
        geometry: { ...rest, subpaths: [{ nodes: points, closed }], fillRule: "nonzero" },
      };
    } else {
      nodes[id] = node;
    }
  }
  return { ...document, nodes };
}

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export type ProjectErrorCode =
  "invalid-json" | "wrong-format" | "newer-version" | "bad-version" | "invalid-document";

export interface ProjectError {
  code: ProjectErrorCode;
  /** One line, for the user. */
  message: string;
  /** Specific problems (path: reason), at most `MAX_DETAILS`. */
  details: string[];
}

const MAX_DETAILS = 5;

const fail = (code: ProjectErrorCode, message: string, details: string[] = []) =>
  ({ ok: false, error: { code, message, details: details.slice(0, MAX_DETAILS) } }) as const;

/** The JSON text of a project file (also what autosave stores). */
export function serializeProject(doc: PrimoDocument): string {
  return JSON.stringify(
    { format: PROJECT_FILE_FORMAT, version: CURRENT_VERSION, document: doc },
    null,
    2,
  );
}

/**
 * The clipboard text for copied layers: a document holding only them (from
 * `copyNodes`), marked with its own format so it can't be opened as a
 * project, or a project pasted as layers.
 */
export const serializeNodes = (clip: PrimoDocument): string =>
  JSON.stringify({ format: NODES_CLIPBOARD_FORMAT, version: CURRENT_VERSION, document: clip });

/** Run the migrations from `version` up to the current version. */
export function migrate(document: unknown, version: number): unknown {
  let doc = document;
  for (let v = version; v < CURRENT_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`No migration from version ${v}`);
    doc = step(doc);
  }
  return doc;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Parse and validate a project file. Never throws. */
export function parseProject(
  text: string,
  registry: ShapeRegistry = shapes,
): Result<PrimoDocument, ProjectError> {
  return parseEnvelope(text, PROJECT_FILE_FORMAT, registry);
}

/**
 * Layers copied with `serializeNodes`, from this tab or another, checked as
 * strictly as a project file. Null for anything else: clipboard text from
 * elsewhere isn't an error.
 */
export function parseNodes(text: string, registry: ShapeRegistry = shapes): PrimoDocument | null {
  const result = parseEnvelope(text, NODES_CLIPBOARD_FORMAT, registry);
  return result.ok ? result.value : null;
}

function parseEnvelope(
  text: string,
  format: string,
  registry: ShapeRegistry,
): Result<PrimoDocument, ProjectError> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail("invalid-json", "This file isn't valid JSON.");
  }
  if (!isRecord(data) || data.format !== format) {
    return fail("wrong-format", "This isn't a Primo project file.");
  }
  const { version } = data;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return fail("bad-version", "This project file has an unknown version.");
  }
  if (version > CURRENT_VERSION) {
    return fail(
      "newer-version",
      `This project was made with a newer version of Primo (file version ${version}). Update Primo to open it.`,
    );
  }

  let migrated: unknown;
  try {
    migrated = migrate(data.document, version);
  } catch (err) {
    return fail("invalid-document", "This project file couldn't be upgraded.", [String(err)]);
  }

  const parsed = documentSchema(registry).safeParse(migrated);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) =>
      i.path.length > 0 ? `${i.path.map(String).join(".")}: ${i.message}` : i.message,
    );
    return fail("invalid-document", "This project file is damaged or incomplete.", details);
  }
  const doc = parsed.data as PrimoDocument;
  const problems = validateDocument(doc);
  if (problems.length > 0) {
    return fail("invalid-document", "This project file is damaged or incomplete.", problems);
  }
  return { ok: true, value: doc };
}

/** A copy of the document under a new project id, so its exported class names don't clash with the original's. */
export function withNewProjectId(
  doc: PrimoDocument,
  newId: () => string = newProjectId,
): PrimoDocument {
  let projectId = newId();
  while (projectId === doc.projectId || !isCssSafeId(projectId)) projectId = newId();
  return { ...doc, projectId };
}

/** `<name>.primo.json`, with the name made file-safe. */
export const projectFileName = (doc: PrimoDocument): string =>
  `${fileBaseFor(doc.name, "untitled")}${PROJECT_FILE_EXTENSION}`;

/** A readable summary of a parse error: the message, then its details. */
export const describeProjectError = (error: ProjectError): string =>
  [error.message, ...error.details].join("\n");
