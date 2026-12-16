import type { EditorAction } from "./keymap";
import type { ToolInfo } from "./tools";

/**
 * The keyboard shortcuts, described for people: the Keyboard shortcuts
 * dialog and the tooltips read this table. A test presses every key the
 * keymap knows and checks that each action it finds is described here, and
 * that each combination here does what it says, so the two can't drift.
 */

/**
 * One key combination: modifiers, then the key as `KeyboardEvent.key` gives
 * it ("z", "ArrowLeft", " "). "Mod" is Ctrl, or ⌘ on a Mac.
 */
export type KeyCombo = readonly string[];

export interface ShortcutBinding {
  keys: KeyCombo;
  action: EditorAction;
}

export interface Shortcut {
  label: string;
  /** Every combination that does it; the first is the one tooltips show. */
  bindings: readonly ShortcutBinding[];
  /** What the dialog shows, when listing every binding would be noise. */
  shown?: readonly KeyCombo[];
}

export interface ShortcutGroup {
  title: string;
  shortcuts: readonly Shortcut[];
}

const one = (label: string, keys: KeyCombo, action: EditorAction): Shortcut => ({
  label,
  bindings: [{ keys, action }],
});

const arrows = (step: number, shift: boolean): ShortcutBinding[] =>
  (
    [
      ["ArrowLeft", -step, 0],
      ["ArrowRight", step, 0],
      ["ArrowUp", 0, -step],
      ["ArrowDown", 0, step],
    ] as const
  ).map(([key, dx, dy]) => ({
    keys: shift ? ["Shift", key] : [key],
    action: { type: "nudge", dx, dy },
  }));

/** The shortcuts that don't depend on the tool list. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Edit",
    shortcuts: [
      one("Undo", ["Mod", "z"], { type: "undo" }),
      {
        label: "Redo",
        bindings: [
          { keys: ["Mod", "Shift", "z"], action: { type: "redo" } },
          { keys: ["Mod", "y"], action: { type: "redo" } },
        ],
      },
      one("Copy", ["Mod", "c"], { type: "copy" }),
      one("Cut", ["Mod", "x"], { type: "cut" }),
      one("Paste", ["Mod", "v"], { type: "paste", inPlace: false }),
      one("Paste in place", ["Mod", "Shift", "v"], { type: "paste", inPlace: true }),
      one("Duplicate", ["Mod", "d"], { type: "duplicate" }),
      {
        label: "Delete",
        bindings: [
          { keys: ["Delete"], action: { type: "delete" } },
          { keys: ["Backspace"], action: { type: "delete" } },
        ],
      },
      one("Select all", ["Mod", "a"], { type: "selectAll" }),
      one("Deselect or cancel", ["Escape"], { type: "escape" }),
    ],
  },
  {
    title: "Arrange",
    shortcuts: [
      one("Group", ["Mod", "g"], { type: "group" }),
      one("Ungroup", ["Mod", "Shift", "g"], { type: "ungroup" }),
      one("Move up a layer", ["]"], { type: "layer", delta: 1 }),
      one("Move down a layer", ["["], { type: "layer", delta: -1 }),
      { label: "Nudge 1 unit", bindings: arrows(1, false), shown: [["Arrow keys"]] },
      { label: "Nudge 10 units", bindings: arrows(10, true), shown: [["Shift", "Arrow keys"]] },
    ],
  },
  {
    title: "View",
    shortcuts: [
      {
        label: "Zoom in",
        bindings: [
          { keys: ["Mod", "="], action: { type: "zoomIn" } },
          { keys: ["Mod", "+"], action: { type: "zoomIn" } },
        ],
        shown: [["Mod", "+"]],
      },
      {
        label: "Zoom out",
        bindings: [
          { keys: ["Mod", "-"], action: { type: "zoomOut" } },
          { keys: ["Mod", "_"], action: { type: "zoomOut" } },
        ],
        shown: [["Mod", "-"]],
      },
      one("Fit to window", ["Mod", "0"], { type: "zoomFit" }),
      one("Zoom to selection", ["Shift", "2"], { type: "zoomSelection" }),
      one("Keyboard shortcuts", ["?"], { type: "showShortcuts" }),
    ],
  },
  {
    title: "Timeline",
    shortcuts: [
      one("Play or pause", [" "], { type: "togglePlay" }),
      one("Go to start", ["Home"], { type: "goToStart" }),
    ],
  },
];

/** The Tools group: each tool with a key, in toolbar order. */
export function toolShortcuts(tools: readonly ToolInfo[]): ShortcutGroup {
  return {
    title: "Tools",
    shortcuts: tools.flatMap((t) =>
      t.shortcut ? [one(t.label, [t.shortcut], { type: "tool", tool: t.id })] : [],
    ),
  };
}

/** Every group, tools first. */
export const shortcutGroups = (tools: readonly ToolInfo[]): ShortcutGroup[] => [
  toolShortcuts(tools),
  ...SHORTCUT_GROUPS,
];

/** The first combination that does `action`, if any shortcut does. */
export function keysFor(action: EditorAction): KeyCombo | undefined {
  const target = JSON.stringify(action);
  for (const group of SHORTCUT_GROUPS) {
    for (const shortcut of group.shortcuts) {
      const found = shortcut.bindings.find((b) => JSON.stringify(b.action) === target);
      if (found) return found.keys;
    }
  }
  return undefined;
}

/** True on a Mac, where "Mod" is ⌘. */
export const isMac = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const KEY_NAMES: Record<string, string> = {
  " ": "Space",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Escape: "Esc",
  "-": "−",
};

/** The keys of a combination as shown: ["Ctrl", "Shift", "Z"], or ["⌘", "Shift", "Z"] on a Mac. */
export function keyLabels(keys: KeyCombo, mac: boolean = isMac()): string[] {
  return keys.map((k) => {
    if (k === "Mod") return mac ? "⌘" : "Ctrl";
    return KEY_NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k);
  });
}

/** A combination as one string, for tooltips: "Ctrl+Shift+Z", or "⌘Shift+Z" on a Mac. */
export function formatKeys(keys: KeyCombo, mac: boolean = isMac()): string {
  const [first, ...rest] = keyLabels(keys, mac);
  return first === "⌘" ? `⌘${rest.join("+")}` : [first, ...rest].join("+");
}
