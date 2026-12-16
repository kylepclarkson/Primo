import type { BooleanOp } from "@/core/geometry/boolean";
import type { AlignEdge, Axis } from "@/core/model/align";
import type { ToolInfo } from "./tools";

/** Something a shortcut can do. */
export type EditorAction =
  | { type: "tool"; tool: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "delete" }
  | { type: "selectAll" }
  | { type: "escape" }
  | { type: "nudge"; dx: number; dy: number }
  | { type: "zoomIn" }
  | { type: "zoomOut" }
  | { type: "zoomFit" }
  /** Zoom and scroll so the selection fills the view. */
  | { type: "zoomSelection" }
  | { type: "group" }
  | { type: "ungroup" }
  | { type: "duplicate" }
  | { type: "copy" }
  | { type: "cut" }
  /**
   * Paste copied layers. `text` is the system clipboard's text, when the
   * browser gives it (a paste event): layers there are pasted; otherwise
   * this tab's clipboard is.
   */
  | { type: "paste"; inPlace: boolean; text?: string }
  /** Line the selection up (see `alignNodes`). */
  | { type: "align"; edge: AlignEdge }
  /** Space the selection out evenly (see `distributeNodes`). */
  | { type: "distribute"; axis: Axis }
  /** Replace the selected shapes with one outline (see `combineShapes`). */
  | { type: "combine"; op: BooleanOp }
  /** Move the selection one layer up (+1, paints over more) or down (−1). */
  | { type: "layer"; delta: 1 | -1 }
  | { type: "togglePlay" }
  | { type: "goToStart" }
  /** Open the Keyboard shortcuts dialog. */
  | { type: "showShortcuts" };

/** The parts of a KeyboardEvent the keymap reads. */
export interface KeyInput {
  key: string;
  /** The physical key, for shortcuts whose character depends on the layout (Shift+2). */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Arrow keys move the selection 1 unit, or 10 with Shift. */
export const NUDGE = 1;
export const NUDGE_LARGE = 10;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * The action for a key press, or null. Ctrl and Cmd are treated alike, so the
 * same shortcuts work on every platform. Tool keys come from the tool list
 * (V for select, plus each registry tool's `shortcut`). Describe a new
 * shortcut in `SHORTCUT_GROUPS` (shortcuts.ts) too: a test checks for it.
 */
export function resolveShortcut(e: KeyInput, tools: readonly ToolInfo[]): EditorAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (mod) {
    if (e.altKey) return null;
    if (key === "z") return { type: e.shiftKey ? "redo" : "undo" };
    if (key === "y" && !e.shiftKey) return { type: "redo" };
    if (key === "a" && !e.shiftKey) return { type: "selectAll" };
    if (key === "g") return { type: e.shiftKey ? "ungroup" : "group" };
    if (key === "d" && !e.shiftKey) return { type: "duplicate" };
    if (key === "c" && !e.shiftKey) return { type: "copy" };
    if (key === "x" && !e.shiftKey) return { type: "cut" };
    if (key === "v") return { type: "paste", inPlace: e.shiftKey };
    if (key === "=" || key === "+") return { type: "zoomIn" };
    if (key === "-" || key === "_") return { type: "zoomOut" };
    if (key === "0") return { type: "zoomFit" };
    return null;
  }

  if (key in ARROWS && !e.altKey) {
    const step = e.shiftKey ? NUDGE_LARGE : NUDGE;
    const [x, y] = ARROWS[key];
    return { type: "nudge", dx: x * step, dy: y * step };
  }
  if (key === "Delete" || key === "Backspace") return { type: "delete" };
  if (key === "Escape") return { type: "escape" };
  // By the physical key: Shift+2 types "@" or '"', depending on the layout.
  if (e.shiftKey && !e.altKey && e.code === "Digit2") return { type: "zoomSelection" };
  // "?" is Shift+/ on some layouts and a key of its own on others.
  if (key === "?" && !e.altKey) return { type: "showShortcuts" };
  if (e.altKey || e.shiftKey) return null;
  // Space pans while held over the canvas; the editor toggles play when it
  // comes back up without having panned (see `Shortcuts`).
  if (key === " ") return { type: "togglePlay" };
  if (key === "Home") return { type: "goToStart" };
  if (key === "]") return { type: "layer", delta: 1 };
  if (key === "[") return { type: "layer", delta: -1 };

  const tool = tools.find((t) => t.shortcut === key);
  return tool ? { type: "tool", tool: tool.id } : null;
}

/** Keys a focused control (slider, checkbox, button, …) uses itself. */
const CONTROL_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Delete",
  "Backspace",
  // Space presses a focused button or ticks a checkbox; it plays only from elsewhere.
  " ",
]);

/**
 * True if the focused element should get this key instead of the editor:
 * any key while typing in a field, and arrows, Delete and Backspace on any
 * other form control (an arrow on the opacity slider changes the opacity, it
 * doesn't nudge the shape), and Home and End on a slider.
 */
export function controlOwnsKey(target: EventTarget | null, key: string): boolean {
  if (isTypingTarget(target)) return true;
  // Home and End move a focused slider to its ends.
  if (key === "Home" || key === "End") {
    return (
      typeof HTMLElement !== "undefined" &&
      target instanceof HTMLInputElement &&
      target.type === "range"
    );
  }
  if (!CONTROL_KEYS.has(key)) return false;
  return (
    typeof HTMLElement !== "undefined" &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLButtonElement ||
      target instanceof HTMLSelectElement)
  );
}

/** True if a key event comes from a place that handles its own typing (inputs, selects, …). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return !["button", "checkbox", "radio", "range", "color", "submit", "reset"].includes(
    target.type,
  );
}
