import { svgCssEmitter } from "./svg-css";
import type { Emitter } from "./types";

/**
 * Every export format, in menu order. To add one (P1: React component),
 * create an emitter in this folder and add it here.
 */
export const EMITTERS: readonly Emitter[] = [svgCssEmitter];

export function getEmitter(id: string, emitters: readonly Emitter[] = EMITTERS): Emitter {
  const emitter = emitters.find((e) => e.id === id);
  if (!emitter) throw new Error(`Unknown export format "${id}"`);
  return emitter;
}

export type { Emitter, ExportFile, ExportOptions } from "./types";
