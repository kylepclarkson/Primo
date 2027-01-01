import type { AnimProp } from "../animation/types";

/**
 * Export IR: a format-neutral description of the output, produced once by
 * `buildIR` and consumed by every emitter and by the editor's preview. Nothing
 * downstream walks the document itself.
 */

/** One SVG element. Attribute order is preserved in the output. */
export interface SvgNode {
  tag: string;
  attrs: Record<string, string | number>;
  children: SvgNode[];
  /** Text content (`<title>`, a text shape, and the single-file export's `<style>`). */
  text?: string;
  /** Source node, for the editor's hit testing. Never serialized. */
  nodeId?: string;
}

/** One `@keyframes` stop: CSS declarations at `offset` (0..1). */
export interface IRStop {
  offset: number;
  declarations: [property: string, value: string][];
  /** CSS easing for the segment that starts at this stop. */
  easing?: string;
}

export interface IRTrack {
  prop: AnimProp;
  /** `@keyframes` name. */
  name: string;
  stops: IRStop[];
}

/** CSS-ready timing (already serialized values). */
export interface IRTiming {
  duration: string;
  delay: string;
  easing: string;
  iterations: string;
  direction: string;
  fillMode: string;
}

export interface IRAnimation {
  nodeId: string;
  /**
   * What the class is on: the node's own element, or a `<stop>` of its
   * gradient fill or stroke (which has no transform, so needs no transform
   * origin).
   */
  target: "node" | "stop";
  className: string;
  timing: IRTiming;
  /** Static declarations the animation needs on the element (e.g. the draw-on dash pattern). */
  base: [property: string, value: string][];
  tracks: IRTrack[];
}

export interface ExportIR {
  projectId: string;
  /** The `<svg>` element, with the whole scene inside it. */
  svg: SvgNode;
  /** Animated nodes, in paint order. */
  animations: IRAnimation[];
}
