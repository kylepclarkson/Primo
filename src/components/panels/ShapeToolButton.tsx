"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ToolInfo } from "@/editor/tools";
import { keepFocus } from "../ui/focus";
import { menuItemClass, menuPopupClass, useDismiss } from "../ui/menu";
import { Icon, toolButton } from "./toolbar-parts";

const hint = (tool: ToolInfo) => (tool.shortcut ? ` (${tool.shortcut.toUpperCase()})` : "");

/**
 * The Shape split button. Its main part draws with the shape tool used last
 * (picked here or by its shortcut); its ▾ opens a menu of every shape tool.
 * Which one was last is the toolbar's own state: it isn't saved.
 */
export function ShapeToolButton({
  tools,
  active,
  onPick,
}: {
  tools: readonly ToolInfo[];
  /** The active tool's id. */
  active: string;
  onPick: (id: string) => void;
}) {
  const [lastId, setLastId] = useState(tools[0].id);
  // Follow the active tool into the group, whichever way it was chosen.
  if (active !== lastId && tools.some((t) => t.id === active)) setLastId(active);
  const current = tools.find((t) => t.id === lastId) ?? tools[0];
  const pressed = tools.some((t) => t.id === active);

  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /**
   * Whether the menu is being used from the keyboard: it then focuses its
   * items, and gives focus back to ▾ when it closes. From the mouse, focus
   * stays put, so keys like Space keep reaching the editor.
   */
  const viaKeys = useRef(false);
  const close = useCallback(() => setOpen(false), []);
  const dismiss = useCallback((reason: "outside" | "escape") => {
    if (reason === "outside") viaKeys.current = false;
    setOpen(false);
  }, []);
  useDismiss(open, container, dismiss);

  const items = () => [
    ...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []),
  ];

  useEffect(() => {
    if (!viaKeys.current) return;
    if (open) {
      // Start on the current shape, so Enter picks it again.
      (items().find((i) => i.getAttribute("aria-checked") === "true") ?? items()[0])?.focus();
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
    const onKey = (e: globalThis.KeyboardEvent) => {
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

  const openMenu = (fromKeys: boolean) => {
    viaKeys.current = fromKeys;
    setOpen(true);
  };

  const pick = (id: string, fromKeys: boolean) => {
    viaKeys.current = fromKeys;
    setOpen(false);
    onPick(id);
  };

  const onMenuKey = (e: KeyboardEvent) => {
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
  };

  return (
    <div ref={container} className="relative flex items-center">
      <button
        type="button"
        className={toolButton}
        aria-pressed={pressed}
        aria-label={current.label}
        title={current.label + hint(current)}
        onClick={() => {
          // It's inside the menu's container, so the menu wouldn't close by itself.
          viaKeys.current = false;
          close();
          onPick(current.id);
        }}
      >
        <Icon d={current.icon} />
      </button>
      <button
        ref={trigger}
        type="button"
        className="grid h-8 w-4 place-items-center rounded text-muted hover:bg-background hover:text-foreground"
        aria-label="More shapes"
        title="More shapes"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={keepFocus}
        // A click from Enter or Space has no pointer press (`detail` 0).
        onClick={(e) => {
          if (!open) return openMenu(e.detail === 0);
          // Closed with the mouse, focus stays put, even if the keyboard opened it.
          viaKeys.current = e.detail === 0;
          close();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openMenu(true);
          }
        }}
      >
        <svg viewBox="0 0 8 8" className="h-2 w-2" aria-hidden="true">
          <path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth={1.5} />
        </svg>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="Shapes"
          className={`${menuPopupClass} top-full left-0 mt-1`}
          onKeyDown={onMenuKey}
        >
          {tools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              role="menuitemradio"
              aria-checked={tool.id === current.id}
              className={`${menuItemClass} flex items-center gap-2`}
              onMouseDown={keepFocus}
              onClick={(e) => pick(tool.id, e.detail === 0)}
            >
              <Icon d={tool.icon} />
              <span className="flex-1">{tool.label}</span>
              {tool.shortcut && (
                <kbd className="font-sans text-xs text-muted">{tool.shortcut.toUpperCase()}</kbd>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
