"use client";

import { useMemo, type ReactNode } from "react";
import { buildIR, emitCss } from "@/core/export";
import { useDocument } from "@/store/react";
import { SvgNodeView } from "./SvgNodeView";

/**
 * The scene, rendered from the same IR and CSS that export writes (with the
 * reduced-motion block off, so previews animate). In edit mode the canvas
 * switches animations off with an app-only CSS rule.
 *
 * The artboard's solid background is drawn here, outside the exported scene,
 * so that `underlay` (the grid) can sit between it and the shapes.
 */
export function SceneView({ underlay }: { underlay?: ReactNode }) {
  const doc = useDocument((s) => s.doc);
  const result = useMemo(() => {
    try {
      const ir = buildIR(doc, { background: false });
      return { ir, css: emitCss(ir, { reducedMotion: false }), error: null };
    } catch (error) {
      return { ir: null, css: "", error: error instanceof Error ? error.message : String(error) };
    }
  }, [doc]);

  if (!result.ir) {
    return (
      <text x={8} y={20} fill="#dc2626" fontSize={12}>
        Can&apos;t render this document: {result.error}
      </text>
    );
  }
  const { width, height, background } = doc.artboard;
  return (
    <>
      {background !== null && (
        <rect data-artboard-background="" width={width} height={height} fill={background} />
      )}
      {underlay}
      <style>{result.css}</style>
      <SvgNodeView node={result.ir.svg} />
    </>
  );
}
