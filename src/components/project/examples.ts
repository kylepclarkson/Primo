"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { EXAMPLES, loadExample, type Example } from "@/core/examples";
import { exportProject } from "@/core/export";
import { describeProjectError, withNewProjectId } from "@/core/persistence/project-file";
import { useEditorStores } from "@/store/react";

export { EXAMPLES, type Example };

/**
 * Open an example as a new project, with a new project id so its exported
 * names never clash with an earlier copy. Like New project, the open project
 * is saved first; if it can't be, it stays open and a notice says why.
 */
export function useOpenExample() {
  const { library, ui } = useEditorStores();
  return useCallback(
    async (example: Example) => {
      const notice = ui.getState().setNotice;
      const parsed = await loadExample(example);
      if (!parsed.ok) {
        const why = describeProjectError(parsed.error);
        notice({ kind: "error", message: `Couldn't open the example "${example.title}". ${why}` });
        return;
      }
      const created = await library.create(withNewProjectId(parsed.value), { save: true });
      if (!created.ok) notice({ kind: "error", message: created.error });
      else notice({ kind: "info", message: `Opened the example "${example.title}".` });
    },
    [library, ui],
  );
}

/** An example's single-file SVG as `data:` URLs: `playing` always animates, `still` follows reduced motion. */
export interface ExamplePreview {
  playing: string;
  still: string;
}

const previews = new Map<string, Promise<ExamplePreview | null>>();

const dataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Export an example once per page load; later calls share the result. */
function previewOf(example: Example): Promise<ExamplePreview | null> {
  let preview = previews.get(example.id);
  if (!preview) {
    preview = loadExample(example).then((parsed) => {
      if (!parsed.ok) return null;
      const svg = (reducedMotion: boolean) =>
        dataUrl(exportProject(parsed.value, "svg-inline", { reducedMotion })[0].content);
      return { playing: svg(false), still: svg(true) };
    });
    previews.set(example.id, preview);
  }
  return preview;
}

/** An example's preview once it is ready (null until then, or if it can't be made). */
export function useExamplePreview(example: Example): ExamplePreview | null {
  const [preview, setPreview] = useState<ExamplePreview | null>(null);
  useEffect(() => {
    let live = true;
    previewOf(example).then(
      (p) => live && setPreview(p),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [example]);
  return preview;
}

const REDUCE_MOTION = "(prefers-reduced-motion: reduce)";

const subscribeToMotion = (onChange: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(REDUCE_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** True if the user asked for reduced motion. */
export const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeToMotion,
    () => typeof window.matchMedia === "function" && window.matchMedia(REDUCE_MOTION).matches,
    () => false,
  );
