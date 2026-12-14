import { svgCssEmitter } from "./svg-css";
import { svgInlineEmitter } from "./svg-inline";
import type { Emitter } from "./types";

/**
 * Every export format, in menu order; the first is the Export dialog's
 * default. To add one (P1: React component), create an emitter in this folder
 * and add it here.
 */
export const EMITTERS: readonly Emitter[] = [svgInlineEmitter, svgCssEmitter];

export function getEmitter(id: string, emitters: readonly Emitter[] = EMITTERS): Emitter {
  const emitter = emitters.find((e) => e.id === id);
  if (!emitter) throw new Error(`Unknown export format "${id}"`);
  return emitter;
}

export type { Emitter, ExportFile, ExportOptions } from "./types";
