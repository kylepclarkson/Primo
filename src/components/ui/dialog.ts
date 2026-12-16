"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Sent on the window when a modal dialog opens, with the dialog as `detail`:
 * an open menu outside it closes (see `useDismiss`), so it can't take keys
 * meant for the dialog.
 */
export const MODAL_OPEN_EVENT = "primo:modal-open";

/** Elements Tab can reach inside a dialog. */
export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const dialogButtonClass =
  "rounded border border-border px-2.5 py-1 text-foreground hover:bg-background " +
  "focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
export const dialogPrimaryButtonClass =
  "rounded bg-accent px-3 py-1 font-medium text-on-accent hover:opacity-90 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
/** The dimmed layer behind a dialog. */
export const dialogBackdropClass = "fixed inset-0 z-50 grid place-items-center bg-black/40 p-4";
/** The dialog box itself; add a max width. */
export const dialogPanelClass =
  "flex max-h-full w-full flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-panel p-5 text-sm shadow-xl";

/**
 * Modal behaviour for a dialog element:
 * - On open, focus `initialFocus`, or else the first focusable element.
 * - On close, give focus back to whatever had it before.
 * - Esc calls `onClose`, and Tab stays inside the dialog.
 * - No key reaches the editor behind the dialog, wherever focus is.
 * - A menu open behind it closes.
 */
export function useModalDialog(
  dialog: RefObject<HTMLElement | null>,
  onClose: () => void,
  initialFocus?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(MODAL_OPEN_EVENT, { detail: dialog.current }));
    const opener = document.activeElement;
    (initialFocus?.current ?? dialog.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
    // Ref objects never change, so this runs only on open and close.
  }, [dialog, initialFocus]);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const panel = dialog.current;
      if (!panel) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab") {
        const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        const focus = document.activeElement;
        const inside = focus !== panel && panel.contains(focus);
        if (e.shiftKey && (!inside || focus === first)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (!inside || focus === last)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    // In the capture phase, so it runs before the editor's own key listeners on
    // the window. Stopping the event doesn't stop typing, Space or Enter in the
    // dialog's fields and buttons: those are the browser's default actions.
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [dialog]);
}
