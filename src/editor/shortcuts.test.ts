import { describe, expect, it } from "vitest";
import { resolveShortcut, type EditorAction, type KeyInput } from "./keymap";
import {
  formatKeys,
  keyLabels,
  keysFor,
  shortcutGroups,
  SHORTCUT_GROUPS,
  type KeyCombo,
} from "./shortcuts";
import { toolList } from "./tools";

const tools = toolList();
const described = shortcutGroups(tools).flatMap((g) => g.shortcuts.flatMap((s) => s.bindings));
const same = (a: EditorAction, b: EditorAction) => JSON.stringify(a) === JSON.stringify(b);

/** The key event a combination makes. */
function input(keys: KeyCombo): KeyInput {
  const key = keys[keys.length - 1];
  return {
    key,
    code: /^\d$/.test(key) ? `Digit${key}` : undefined,
    ctrlKey: keys.includes("Mod"),
    metaKey: false,
    shiftKey: keys.includes("Shift"),
    altKey: keys.includes("Alt"),
  };
}

/** Every key the keymap could care about, with every mix of modifiers. */
function* everyKeyPress(): Generator<KeyInput> {
  const printable = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
  const named = [
    ...["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete", "Backspace", "Escape"],
    ...["Home", "End", "Enter", "Tab", "PageUp", "PageDown"],
  ];
  for (const key of [...printable, ...named]) {
    for (let mods = 0; mods < 16; mods++) {
      yield {
        key,
        code: /^\d$/.test(key) ? `Digit${key}` : undefined,
        ctrlKey: (mods & 1) !== 0,
        metaKey: (mods & 2) !== 0,
        shiftKey: (mods & 4) !== 0,
        altKey: (mods & 8) !== 0,
      };
    }
  }
}

describe("shortcut descriptions", () => {
  it("describe every action a key press can do", () => {
    const missing = new Set<string>();
    for (const press of everyKeyPress()) {
      const action = resolveShortcut(press, tools);
      if (action && !described.some((b) => same(b.action, action))) {
        missing.add(JSON.stringify(action));
      }
    }
    // Add a new shortcut to SHORTCUT_GROUPS in shortcuts.ts.
    expect([...missing]).toEqual([]);
  });

  it("do what they say: each combination resolves to its action", () => {
    for (const { keys, action } of described) {
      expect(resolveShortcut(input(keys), tools), keys.join("+")).toEqual(action);
    }
  });

  it("list every tool with a key, in toolbar order", () => {
    const [toolGroup] = shortcutGroups(tools);
    expect(toolGroup.title).toBe("Tools");
    expect(toolGroup.shortcuts.map((s) => s.label)).toEqual(
      tools.filter((t) => t.shortcut).map((t) => t.label),
    );
  });

  it("have unique labels in each group", () => {
    for (const group of shortcutGroups(tools)) {
      const labels = group.shortcuts.map((s) => s.label);
      expect(new Set(labels).size, group.title).toBe(labels.length);
    }
  });

  it("show Ctrl, or ⌘ on a Mac", () => {
    expect(keyLabels(["Mod", "Shift", "z"], false)).toEqual(["Ctrl", "Shift", "Z"]);
    expect(keyLabels(["Mod", "z"], true)).toEqual(["⌘", "Z"]);
    expect(keyLabels([" "], false)).toEqual(["Space"]);
    expect(keyLabels(["ArrowLeft"], false)).toEqual(["←"]);
    expect(formatKeys(["Mod", "Shift", "g"], false)).toBe("Ctrl+Shift+G");
    expect(formatKeys(["Mod", "Shift", "g"], true)).toBe("⌘Shift+G");
    expect(formatKeys(["]"], true)).toBe("]");
  });

  it("keysFor finds an action's first combination", () => {
    expect(keysFor({ type: "group" })).toEqual(["Mod", "g"]);
    expect(keysFor({ type: "layer", delta: -1 })).toEqual(["["]);
    expect(keysFor({ type: "align", edge: "left" })).toBeUndefined();
    expect(SHORTCUT_GROUPS.map((g) => g.title)).toEqual(["Edit", "Arrange", "View", "Timeline"]);
  });
});
