"use client";

import { useMemo, useState } from "react";
import { APP_NAME } from "@/core/brand";
import { runAction } from "@/editor/commands";
import type { EditorAction } from "@/editor/keymap";
import { toolList } from "@/editor/tools";
import { useEditorStores, useHistoryAvailability, useUi } from "@/store/react";
import { ExportDialog } from "../project/ExportDialog";
import { ProjectMenu } from "../project/ProjectMenu";
import { PATH_EDIT_TOOL, SELECT_TOOL } from "@/store/ui-store";

const button =
  "grid h-8 min-w-8 place-items-center rounded px-1.5 text-foreground hover:bg-background " +
  "disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:bg-accent aria-pressed:text-white";

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" />
    </svg>
  );
}

const UNDO_ICON = "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3";
const REDO_ICON = "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3";

/** App name, every tool from the registry, undo / redo, zoom and Export. */
export function Toolbar() {
  const stores = useEditorStores();
  const tools = useMemo(() => toolList(), []);
  // Editing a path's points is part of selecting, so Select stays highlighted.
  const active = useUi((s) => (s.tool === PATH_EDIT_TOOL ? SELECT_TOOL : s.tool));
  const zoom = useUi((s) => s.zoom);
  const { canUndo, canRedo } = useHistoryAvailability();
  const run = (action: EditorAction) => runAction(action, stores);
  const mod = isMac() ? "⌘" : "Ctrl+";
  const [exporting, setExporting] = useState(false);

  return (
    <div className="flex h-full items-center gap-4 px-3">
      <span className="font-semibold tracking-tight">{APP_NAME}</span>
      <ProjectMenu />

      <div role="toolbar" aria-label="Tools" className="flex items-center gap-0.5">
        {tools.map((tool) => {
          const hint = tool.shortcut ? ` (${tool.shortcut.toUpperCase()})` : "";
          return (
            <button
              key={tool.id}
              type="button"
              className={button}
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

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          className={button}
          aria-label="Undo"
          title={`Undo (${mod}Z)`}
          disabled={!canUndo}
          onClick={() => run({ type: "undo" })}
        >
          <Icon d={UNDO_ICON} />
        </button>
        <button
          type="button"
          className={button}
          aria-label="Redo"
          title={`Redo (${mod}Shift+Z)`}
          disabled={!canRedo}
          onClick={() => run({ type: "redo" })}
        >
          <Icon d={REDO_ICON} />
        </button>
      </div>

      <div className="ml-auto flex items-center gap-0.5" aria-label="Zoom" role="group">
        <button
          type="button"
          className={button}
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
          className={button}
          aria-label="Zoom in"
          title={`Zoom in (${mod}+)`}
          onClick={() => run({ type: "zoomIn" })}
        >
          +
        </button>
        <button
          type="button"
          className={button}
          title={`Fit to window (${mod}0)`}
          onClick={() => run({ type: "zoomFit" })}
        >
          Fit
        </button>
      </div>

      <button
        type="button"
        className="h-8 rounded bg-accent px-3 font-medium text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        aria-haspopup="dialog"
        onClick={() => setExporting(true)}
      >
        Export…
      </button>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}
