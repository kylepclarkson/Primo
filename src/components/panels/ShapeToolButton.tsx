"use client";

import { useState } from "react";
import type { ToolInfo } from "@/editor/tools";
import { keepFocus } from "../ui/focus";
import { menuItemClass, menuPopupClass, useMenuButton } from "../ui/menu";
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

  const { open, container, triggerProps, menuProps, choose } = useMenuButton();

  return (
    <div ref={container} className="relative flex items-center">
      <button
        type="button"
        className={toolButton}
        aria-pressed={pressed}
        aria-label={current.label}
        title={current.label + hint(current)}
        // It's inside the menu's container, so the menu wouldn't close by itself.
        onClick={(e) => (open ? choose(e, () => onPick(current.id)) : onPick(current.id))}
      >
        <Icon d={current.icon} />
      </button>
      <button
        {...triggerProps}
        type="button"
        className="grid h-8 w-4 place-items-center rounded text-muted hover:bg-background hover:text-foreground"
        aria-label="More shapes"
        title="More shapes"
      >
        <svg viewBox="0 0 8 8" className="h-2 w-2" aria-hidden="true">
          <path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth={1.5} />
        </svg>
      </button>
      {open && (
        <div
          {...menuProps}
          role="menu"
          aria-label="Shapes"
          className={`${menuPopupClass} top-full left-0 mt-1`}
        >
          {tools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              role="menuitemradio"
              aria-checked={tool.id === current.id}
              className={`${menuItemClass} flex items-center gap-2`}
              onMouseDown={keepFocus}
              onClick={(e) => choose(e, () => onPick(tool.id))}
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
