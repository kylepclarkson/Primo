"use client";

import { useMemo, useState } from "react";
import { APP_NAME } from "@/core/brand";
import { runAction } from "@/editor/commands";
import type { EditorAction } from "@/editor/keymap";
import { isMac } from "@/editor/shortcuts";
import { toolbarItems } from "@/editor/tools";
import { useEditorStores, useHistoryAvailability, useUi } from "@/store/react";
import { HelpMenu } from "../help/HelpMenu";
import { ExportDialog } from "../project/ExportDialog";
import { ProjectMenu } from "../project/ProjectMenu";
import { PATH_EDIT_TOOL, SELECT_TOOL } from "@/store/ui-store";
import { keepFocus } from "../ui/focus";
import { menuItemClass, menuPopupClass, useMenuButton } from "../ui/menu";
import { ShapeToolButton } from "./ShapeToolButton";
import { Icon, toolButton } from "./toolbar-parts";

const UNDO_ICON = "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3";
const REDO_ICON = "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3";
/** A box between four frame corners. */
const FRAME_ICON = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9h6v6H9z";

/** App name, the tools (closed shapes in one Shape menu), undo / redo, zoom, Help and Export. */
export function Toolbar() {
  const stores = useEditorStores();
  const items = useMemo(() => toolbarItems(), []);
  // Editing a path's points is part of selecting, so Select stays highlighted.
  const active = useUi((s) => (s.tool === PATH_EDIT_TOOL ? SELECT_TOOL : s.tool));
  const zoom = useUi((s) => s.zoom);
  const hasSelection = useUi((s) => s.selection.length > 0);
  const { canUndo, canRedo } = useHistoryAvailability();
  const run = (action: EditorAction) => runAction(action, stores);
  const mod = isMac() ? "⌘" : "Ctrl+";
  const [exporting, setExporting] = useState(false);

  return (
    // A container, so the zoom controls can fold into a menu when the toolbar
    // is narrow (under 60rem). Export, the tools and undo/redo never shrink;
    // the project name gives way first.
    <div className="@container flex h-full min-w-0 items-center gap-4 px-3 @max-[60rem]:gap-2">
      <span className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
        {/* Plays once on load, the interface's only decorative motion; still under reduced motion. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-animated.svg" alt="" width={24} height={24} className="h-6 w-6" />
        {APP_NAME}
      </span>
      <ProjectMenu />

      <div role="toolbar" aria-label="Tools" className="flex shrink-0 items-center gap-0.5">
        {items.map((item) => {
          if (item.kind === "group") {
            return (
              <ShapeToolButton
                key={item.group}
                tools={item.tools}
                active={active}
                onPick={(tool) => run({ type: "tool", tool })}
              />
            );
          }
          const { tool } = item;
          const hint = tool.shortcut ? ` (${tool.shortcut.toUpperCase()})` : "";
          return (
            <button
              key={tool.id}
              type="button"
              className={toolButton}
              aria-pressed={active === tool.id}
              aria-label={tool.label}
              title={tool.label + hint}
              onClick={() => run({ type: "tool", tool: tool.id })}
            >
              <Icon d={tool.icon} />
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          className={toolButton}
          aria-label="Undo"
          title={`Undo (${mod}Z)`}
          disabled={!canUndo}
          onClick={() => run({ type: "undo" })}
        >
          <Icon d={UNDO_ICON} />
        </button>
        <button
          type="button"
          className={toolButton}
          aria-label="Redo"
          title={`Redo (${mod}Shift+Z)`}
          disabled={!canRedo}
          onClick={() => run({ type: "redo" })}
        >
          <Icon d={REDO_ICON} />
        </button>
      </div>

      <ZoomMenu
        zoom={zoom}
        hasSelection={hasSelection}
        mod={mod}
        run={run}
        className="ml-auto shrink-0 @min-[60rem]:hidden"
      />
      <div
        className="ml-auto hidden shrink-0 items-center gap-0.5 @min-[60rem]:flex"
        aria-label="Zoom"
        role="group"
      >
        <button
          type="button"
          className={toolButton}
          aria-label="Zoom out"
          title={`Zoom out (${mod}−)`}
          onClick={() => run({ type: "zoomOut" })}
        >
          −
        </button>
        <span className="w-12 text-center tabular-nums" aria-live="polite">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className={toolButton}
          aria-label="Zoom in"
          title={`Zoom in (${mod}+)`}
          onClick={() => run({ type: "zoomIn" })}
        >
          +
        </button>
        <button
          type="button"
          className={toolButton}
          title={`Fit to window (${mod}0)`}
          onClick={() => run({ type: "zoomFit" })}
        >
          Fit
        </button>
        <button
          type="button"
          className={toolButton}
          aria-label="Zoom to selection"
          title="Zoom to selection (Shift+2)"
          disabled={!hasSelection}
          onClick={() => run({ type: "zoomSelection" })}
        >
          <Icon d={FRAME_ICON} />
        </button>
      </div>

      <HelpMenu />
      <button
        type="button"
        className="h-8 shrink-0 rounded bg-accent px-3 font-medium whitespace-nowrap text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        aria-haspopup="dialog"
        onClick={() => setExporting(true)}
      >
        Export…
      </button>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}

/**
 * The zoom controls as one menu, for a narrow toolbar: the button shows the
 * zoom, and the menu holds zoom in and out, Fit and Zoom to selection.
 */
function ZoomMenu({
  zoom,
  hasSelection,
  mod,
  run,
  className,
}: {
  zoom: number;
  hasSelection: boolean;
  /** The shortcut modifier's label: "⌘" or "Ctrl+". */
  mod: string;
  run: (action: EditorAction) => void;
  className: string;
}) {
  const { open, container, triggerProps, menuProps, choose } = useMenuButton();
  const percent = `${Math.round(zoom * 100)}%`;
  const entries: { label: string; keys: string; action: EditorAction; disabled?: boolean }[] = [
    { label: "Zoom in", keys: `${mod}+`, action: { type: "zoomIn" } },
    { label: "Zoom out", keys: `${mod}−`, action: { type: "zoomOut" } },
    { label: "Fit to window", keys: `${mod}0`, action: { type: "zoomFit" } },
    {
      label: "Zoom to selection",
      keys: "Shift+2",
      action: { type: "zoomSelection" },
      disabled: !hasSelection,
    },
  ];
  return (
    <div ref={container} className={`relative ${className}`}>
      <button
        {...triggerProps}
        type="button"
        className="flex h-8 items-center gap-1 rounded px-2 whitespace-nowrap text-foreground tabular-nums hover:bg-background"
        aria-label={`Zoom, ${percent}`}
        title="Zoom"
      >
        {percent}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          {...menuProps}
          role="menu"
          aria-label="Zoom"
          className={`${menuPopupClass} top-full right-0 mt-1`}
        >
          {entries.map(({ label, keys, action, disabled }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              className={`${menuItemClass} flex items-center gap-2`}
              disabled={disabled}
              onMouseDown={keepFocus}
              onClick={(e) => choose(e, () => run(action))}
            >
              <span className="flex-1">{label}</span>
              <kbd className="font-sans text-xs text-muted">{keys}</kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
