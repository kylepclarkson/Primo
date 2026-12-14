import type { EditorStores } from "@/store/editor-stores";
import { runAction } from "./commands";
import { isTypingTarget, type EditorAction } from "./keymap";

export type ClipboardAction = Extract<EditorAction, { type: "copy" | "cut" | "paste" }>;

export const isClipboardAction = (action: EditorAction): action is ClipboardAction =>
  action.type === "copy" || action.type === "cut" || action.type === "paste";

/** True if the page has text selected. */
function hasTextSelection(): boolean {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  return !!selection && !selection.isCollapsed && selection.toString() !== "";
}

/**
 * Copy, cut and paste for layers. They go through the browser's clipboard
 * events, which can read and write the system clipboard without a permission
 * prompt, so layers can be pasted into another tab. A shortcut only notes its
 * action (Ctrl+Shift+V pastes in place) and must not cancel the key, which
 * would stop the event. If no event follows (Safari sends none without a text
 * selection), the action runs on this tab's clipboard alone.
 *
 * Typing in a field, and copying text selected on the page, are left to the
 * browser.
 */
export function createClipboardHandler(stores: EditorStores) {
  let pending: { action: ClipboardAction; handled: boolean } | null = null;

  return {
    /** A copy, cut or paste shortcut was pressed. */
    onShortcut(action: ClipboardAction): void {
      const entry = { action, handled: false };
      pending = entry;
      setTimeout(() => {
        if (pending === entry) pending = null;
        if (entry.handled) return;
        if (action.type !== "paste" && hasTextSelection()) return;
        if (runAction(action, stores) && action.type !== "paste") {
          // Best effort: without an event, writing may be refused.
          const text = stores.ui.getState().clipboard?.text;
          if (text) navigator.clipboard?.writeText(text).catch(() => {});
        }
      }, 0);
    },

    /**
     * A `pointerdown` or `mousedown` that has reached the window. A click
     * clears the page's selected text, unless the press was cancelled, as the
     * canvas and some buttons do. Clear it then too, so Ctrl+C after clicking
     * a shape copies the shape, not text selected earlier.
     */
    onPress(e: MouseEvent): void {
      if (e.button === 0 && e.defaultPrevented) window.getSelection()?.removeAllRanges();
    },

    /** A `copy`, `cut` or `paste` event, from a shortcut or the browser's menu. */
    onEvent(e: ClipboardEvent): void {
      const entry = pending;
      if (entry) entry.handled = true;
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (e.type === "paste") {
        const inPlace = entry?.action.type === "paste" && entry.action.inPlace;
        const text = e.clipboardData?.getData("text/plain");
        if (runAction({ type: "paste", inPlace, text }, stores)) {
          e.preventDefault();
        }
        return;
      }
      if (e.type !== "copy" && e.type !== "cut") return;
      if (hasTextSelection() || !runAction({ type: e.type }, stores)) return;
      const text = stores.ui.getState().clipboard?.text;
      if (text && e.clipboardData) e.clipboardData.setData("text/plain", text);
      e.preventDefault();
    },
  };
}
