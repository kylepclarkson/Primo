import type { PrimoDocument } from "../model/types";
import type { ShapeRegistry } from "../shapes";
import { buildIR } from "./build-ir";
import {
  EMITTERS,
  getEmitter,
  type Emitter,
  type ExportFile,
  type ExportOptions,
} from "./emitters";

/** A file-name-safe version of a project name: lowercase letters, digits and dashes. */
export function fileBaseFor(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // accents split off by NFKD: é → e
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

/**
 * Export a document in the given format. `emitters` (default: every
 * registered format) is where `emitterId` is looked up.
 */
export function exportProject(
  doc: PrimoDocument,
  emitterId = "svg-css",
  options: Partial<ExportOptions> & {
    registry?: ShapeRegistry;
    emitters?: readonly Emitter[];
  } = {},
): ExportFile[] {
  const emitter = getEmitter(emitterId, options.emitters ?? EMITTERS);
  const ir = buildIR(doc, { registry: options.registry });
  return emitter.emit(ir, {
    reducedMotion: options.reducedMotion ?? true,
    fileBase: options.fileBase ?? fileBaseFor(doc.name, `primo-${doc.projectId}`),
  });
}

export { buildIR } from "./build-ir";
export { emitCss } from "./css";
export { ExportError } from "./errors";
export { serializeSvg } from "./serialize-svg";
export { EMITTERS, getEmitter } from "./emitters";
export type { Emitter, ExportFile, ExportOptions } from "./emitters";
export type { ExportIR, SvgNode } from "./ir";
