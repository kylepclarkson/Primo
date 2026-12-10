"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { effectiveLength } from "@/core/animation/sample";
import { createAnimationClock, type AnimationClock } from "@/editor/animation-clock";
import { useDocument, useEditorStores, useUi } from "@/store/react";

/**
 * Connects the playback store to the CSS animations running inside `svg`.
 * In edit mode there are none (an app-only rule turns them off), so the clock
 * only matters in preview mode. Going back to edit mode stops playback.
 */
export function useAnimationClock(svg: RefObject<SVGSVGElement | null>): void {
  const stores = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const mode = useUi((s) => s.mode);
  const clock = useRef<AnimationClock | null>(null);

  useEffect(() => {
    const { documents, playback } = stores;
    const created = createAnimationClock(playback, {
      getAnimations: () => svg.current?.getAnimations?.({ subtree: true }) ?? [],
      now: () => performance.now(),
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (handle) => cancelAnimationFrame(handle),
      length: () => effectiveLength(documents.getState().doc, playback.getState().lengthOverride),
    });
    clock.current = created;
    created.resync();
    return () => {
      created.stop();
      clock.current = null;
    };
  }, [stores, svg]);

  // Edit mode shows the resting pose, so nothing can be playing.
  useEffect(() => {
    if (mode === "edit") stores.playback.getState().setPlaying(false);
  }, [mode, stores]);

  // New CSS (any document change) or preview starting: the browser has
  // (re)started its animations, so put them back at the playhead. A layout
  // effect, so the frame is right before the browser paints.
  useLayoutEffect(() => {
    if (mode === "preview") clock.current?.resync();
  }, [doc, mode]);
}
