"use client";

import { useEffect, type RefObject } from "react";

/** Classes for a menu's items. */
export const menuItemClass =
  "block w-full rounded px-3 py-1.5 text-left text-foreground hover:bg-background focus:bg-background focus:outline-none disabled:opacity-50";

/** Classes for a dropdown menu's popup. */
export const menuPopupClass =
  "absolute z-20 w-56 rounded-md border border-border bg-panel p-1 shadow-lg";

/**
 * While `open`, call `close` on a pointer down outside `container`, or on Esc
 * (which then goes no further, so it doesn't also clear the selection). It
 * says which, so a menu used from the keyboard can put focus back on its button.
 */
export function useDismiss(
  open: boolean,
  container: RefObject<HTMLElement | null>,
  close: (reason: "outside" | "escape") => void,
): void {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) close("outside");
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close("escape");
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [open, container, close]);
}
