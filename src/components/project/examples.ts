"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { EXAMPLES, loadExample, type Example } from "@/core/examples";
import { exportProject } from "@/core/export";
import { describeProjectError, withNewProjectId } from "@/core/persistence/project-file";
import { useEditorStores } from "@/store/react";

export { EXAMPLES, type Example };

/** Libraries with an example being opened: a second click waits its turn instead of making a copy. */
const opening = new WeakSet<object>();

/**
 * Open an example as a new project, with a new project id so its exported
 * names never clash with an earlier copy. Like New project, the open project
 * is saved first; if it can't be, it stays open and a notice says why. While
 * one example is opening, another click does nothing.
 */
export function useOpenExample() {
  const { library, ui } = useEditorStores();
  return useCallback(
    async (example: Example) => {
      if (opening.has(library)) return;
      opening.add(library);
      const notice = ui.getState().setNotice;
      const failed = (why: string) =>
        notice({ kind: "error", message: `Couldn't open the example "${example.title}". ${why}` });
      try {
        let parsed: Awaited<ReturnType<typeof loadExample>>;
        try {
          parsed = await loadExample(example);
        } catch {
          // Its file didn't download: offline, or a newer version replaced it.
          failed("Check your connection, or reload the page, and try again.");
          return;
        }
        if (!parsed.ok) {
          failed(describeProjectError(parsed.error));
          return;
        }
        const created = await library.create(withNewProjectId(parsed.value), { save: true });
        if (!created.ok) notice({ kind: "error", message: created.error });
        else notice({ kind: "info", message: `Opened the example "${example.title}".` });
      } finally {
        opening.delete(library);
      }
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

/** Forget every preview (tests start each from scratch). */
export const clearExamplePreviews = () => previews.clear();

const dataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * Export an example once per page load; later calls share the result. One
 * that fails (its file didn't download, say) is forgotten, so the next
 * showing tries again.
 */
function previewOf(example: Example): Promise<ExamplePreview | null> {
  let preview = previews.get(example.id);
  if (!preview) {
    preview = loadExample(example)
      .then((parsed) => {
        if (!parsed.ok) return null;
        const svg = (reducedMotion: boolean) =>
          dataUrl(exportProject(parsed.value, "svg-inline", { reducedMotion })[0].content);
        return { playing: svg(false), still: svg(true) };
      })
      .catch(() => null)
      .then((result) => {
        if (result === null) previews.delete(example.id);
        return result;
      });
    previews.set(example.id, preview);
  }
  return preview;
}

/** An example's preview: `loading` until it is ready, `failed` if it can't be made this time. */
export function useExamplePreview(example: Example): ExamplePreview | "loading" | "failed" {
  const [preview, setPreview] = useState<ExamplePreview | "loading" | "failed">("loading");
  useEffect(() => {
    let live = true;
    void previewOf(example).then((p) => {
      if (live) setPreview(p ?? "failed");
    });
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
