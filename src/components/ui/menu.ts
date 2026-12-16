"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { MODAL_OPEN_EVENT } from "./dialog";
import { keepFocus } from "./focus";

/** Classes for a menu's items. */
export const menuItemClass =
  "block w-full rounded px-3 py-1.5 text-left text-foreground hover:bg-background focus:bg-background focus:outline-none disabled:opacity-50";

/** Classes for a dropdown menu's popup. */
export const menuPopupClass =
  "absolute z-20 w-56 rounded-md border border-border bg-panel p-1 shadow-lg";

/**
 * While `open`, call `close` on a pointer down outside `container`, or on Esc
 * (which then goes no further, so it doesn't also clear the selection), or
 * when a modal dialog opens elsewhere. It says which, so a menu used from the
 * keyboard can put focus back on its button.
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
    // A dialog opening over the menu (? with a menu open) closes it, unless the menu is in it.
    const onModal = (e: Event) => {
      const modal = (e as CustomEvent<Element | null>).detail;
      if (!modal?.contains(container.current)) close("outside");
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener(MODAL_OPEN_EVENT, onModal);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener(MODAL_OPEN_EVENT, onModal);
    };
  }, [open, container, close]);
}

/** A menu's items that can take focus, in order. */
const ITEMS = '[role^="menuitem"]:not(:disabled)';

/**
 * State and props for a button that opens a menu, as an ARIA menu button.
 *
 * From the keyboard (↓, Enter or Space on the button) the menu focuses its
 * checked item, or its first; ↑, ↓, Home and End move; Enter picks; Esc
 * closes. Focus then goes back to the button. From the mouse, focus stays
 * where it was, so keys like Space keep reaching the editor.
 *
 * Spread `triggerProps` on the button and `menuProps` on the popup (with
 * `role="menu"`), put both in `container`, and run each item's action
 * through `choose`. Any other control in `container` isn't "outside" it, so
 * it should close the menu itself (`choose` does).
 */
export function useMenuButton() {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** Whether the menu is being used from the keyboard. */
  const viaKeys = useRef(false);

  const close = useCallback(() => setOpen(false), []);
  const dismiss = useCallback((reason: "outside" | "escape") => {
    if (reason === "outside") viaKeys.current = false;
    setOpen(false);
  }, []);
  useDismiss(open, container, dismiss);

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];

  useEffect(() => {
    if (!viaKeys.current) return;
    if (open) {
      const all = items();
      (all.find((i) => i.getAttribute("aria-checked") === "true") ?? all[0])?.focus();
    } else {
      viaKeys.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  // Opened with the mouse, focus stays where it was, so the editor would get
  // the arrows (and nudge the selection). While the menu is open they move
  // into it instead.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      // Inside the menu, its own handler moves between the items.
      if (menu.current?.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      viaKeys.current = true;
      const all = items();
      (e.key === "ArrowUp" || e.key === "End" ? all[all.length - 1] : all[0])?.focus();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [open]);

  const show = (fromKeys: boolean) => {
    viaKeys.current = fromKeys;
    setOpen(true);
  };

  return {
    open,
    close,
    container,
    triggerProps: {
      ref: trigger,
      "aria-haspopup": "menu" as const,
      "aria-expanded": open,
      onMouseDown: keepFocus,
      // A click from Enter or Space has no pointer press (`detail` 0).
      onClick: (e: ReactMouseEvent) => {
        if (!open) return show(e.detail === 0);
        // Closed with the mouse, focus stays put, even if the keyboard opened it.
        viaKeys.current = e.detail === 0;
        close();
      },
      onKeyDown: (e: ReactKeyboardEvent) => {
        if (e.key === "ArrowDown" && !open) {
          e.preventDefault();
          show(true);
        }
      },
    },
    menuProps: {
      ref: menu,
      onKeyDown: (e: ReactKeyboardEvent) => {
        const all = items();
        const at = all.indexOf(document.activeElement as HTMLElement);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to !== undefined) {
          e.preventDefault();
          all[(to + all.length) % all.length]?.focus();
        } else if (e.key === "Tab") {
          viaKeys.current = false;
          close();
        }
      },
    },
    /** For an item's `onClick`: close the menu, then run `action`. */
    choose: (e: ReactMouseEvent, action: () => void) => {
      viaKeys.current = e.detail === 0;
      setOpen(false);
      action();
    },
  };
}
