import type { ExportIR } from "../ir";

export interface ExportOptions {
  /** Include the `prefers-reduced-motion` block. Default true. */
  reducedMotion: boolean;
  /** File name without extension. */
  fileBase: string;
}

export interface ExportFile {
  name: string;
  mime: string;
  content: string;
}

/**
 * An export format. Emitters only see the IR, never the document, so a new
 * format (a React component, say) is one new file registered in `index.ts`.
 */
export interface Emitter {
  id: string;
  label: string;
  emit(ir: ExportIR, options: ExportOptions): ExportFile[];
}
