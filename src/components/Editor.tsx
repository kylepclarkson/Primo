"use client";

import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { startAutosave } from "@/store/autosave";
import type { StorageAdapter } from "@/store/storage";
import { createClipboardHandler, isClipboardAction } from "@/editor/clipboard";
import { runAction } from "@/editor/commands";
import { controlOwnsKey, isTypingTarget, resolveShortcut } from "@/editor/keymap";
import {
  CANVAS_MIN_HEIGHT,
  maxSidePanelWidth,
  maxTimelineHeight,
  sidePanelWidths,
} from "@/editor/layout";
import { toolList } from "@/editor/tools";
import type { EditorStores } from "@/store/editor-stores";
import { EditorStoresProvider, useEditorStores, useUi } from "@/store/react";
import { Canvas } from "./canvas/Canvas";
import { Inspector } from "./panels/Inspector";
import { LayersPanel } from "./panels/LayersPanel";
import { Notices } from "./project/Notices";
import { Toolbar } from "./panels/Toolbar";
import { Timeline } from "./timeline/Timeline";
import { PanelResizer, PanelToggle } from "./ui/PanelResizer";
import type { PanelId } from "@/store/ui-store";

/**
 * The editor. Pass `stores` to start from a given state (tests); otherwise it
 * starts empty. With `storage`, the project is autosaved there.
 */
export function Editor({ stores, storage }: { stores?: EditorStores; storage?: StorageAdapter }) {
  return (
    <EditorStoresProvider stores={stores}>
      <Shortcuts />
      {storage && <Autosave storage={storage} />}
      <EditorGrid>
        <header aria-label="Toolbar" className="col-span-3 bg-panel">
          <Toolbar />
        </header>

        <SidePanel panel="layers" label="Layers" side="left" className="p-3">
          <LayersPanel />
        </SidePanel>

        <main
          aria-label="Canvas"
          className="relative min-h-0 min-w-0 overflow-hidden bg-background"
        >
          <Notices />
          <Canvas />
        </main>

        <SidePanel
          panel="inspector"
          label="Inspector"
          side="right"
          className="flex flex-col gap-3 overflow-y-auto p-3"
        >
          <div className="-my-1 flex items-center">
            <h2 className="mr-auto font-medium">Inspector</h2>
            <PanelToggle panel="inspector" name="inspector" side="right" />
          </div>
          <Inspector />
        </SidePanel>

        <TimelinePanel />
      </EditorGrid>
    </EditorStoresProvider>
  );
}

const subscribeToResize = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

/** The window's width, kept up to date. */
const useWindowWidth = () =>
  useSyncExternalStore(
    subscribeToResize,
    () => window.innerWidth,
    () => 1280,
  );

/**
 * The editor's grid: toolbar on top, the canvas between the side panels at
 * their chosen widths (fitted to the window so the canvas keeps its minimum
 * width), and the timeline below.
 */
function EditorGrid({ children }: { children: ReactNode }) {
  const layers = useUi((s) => s.panels.layers);
  const inspector = useUi((s) => s.panels.inspector);
  const widths = sidePanelWidths(useWindowWidth(), { layers, inspector });
  return (
    <div
      className="grid h-full grid-rows-[3rem_minmax(0,1fr)_auto] gap-px bg-border text-sm"
      style={{
        gridTemplateColumns: `${widths.layers}px minmax(0, 1fr) ${widths.inspector}px`,
      }}
    >
      {children}
    </div>
  );
}

/**
 * A side panel with a resizable inner edge. Collapsed, it is a narrow strip
 * with a button to expand it; its content stays mounted (hidden), so it keeps
 * its own state, such as which groups are open in the layer list.
 */
function SidePanel({
  panel,
  label,
  side,
  className,
  children,
}: {
  panel: Extract<PanelId, "layers" | "inspector">;
  label: string;
  side: "left" | "right";
  className: string;
  children: ReactNode;
}) {
  const { ui } = useEditorStores();
  const collapsed = useUi((s) => s.panels[panel].collapsed);
  const name = label.toLowerCase();
  // A resize starts from the widths as shown, so the panel follows the
  // pointer even when the window had squeezed the panels.
  const settle = () => {
    const state = ui.getState();
    const shown = sidePanelWidths(window.innerWidth, state.panels);
    for (const id of ["layers", "inspector"] as const) {
      if (!state.panels[id].collapsed && shown[id] < state.panels[id].size) {
        state.setPanelSize(id, shown[id]);
      }
    }
  };
  return (
    <aside aria-label={label} data-panel={panel} className="relative min-h-0 min-w-0 bg-panel">
      <PanelResizer
        panel={panel}
        edge={side === "left" ? "right" : "left"}
        label={`Resize ${name}`}
        maxSize={() => maxSidePanelWidth(panel, window.innerWidth, ui.getState().panels)}
        onResizeStart={settle}
      />
      {collapsed && (
        <div className="flex h-full flex-col items-center gap-2 py-2">
          <PanelToggle panel={panel} name={name} side={side} />
          <span aria-hidden="true" className="text-muted [writing-mode:vertical-rl]">
            {label}
          </span>
        </div>
      )}
      <div hidden={collapsed} className={`h-full min-h-0 ${className}`}>
        {children}
      </div>
    </aside>
  );
}

/** The timeline, at the height the user chose, or just its header when collapsed. */
function TimelinePanel() {
  const { size: height, collapsed } = useUi((s) => s.panels.timeline);
  return (
    <section
      aria-label="Timeline"
      className="relative col-span-3 min-h-0 bg-panel"
      // A smaller window never squeezes the canvas below its minimum: 3rem is the toolbar.
      style={
        collapsed ? undefined : { height, maxHeight: `calc(100vh - 3rem - ${CANVAS_MIN_HEIGHT}px)` }
      }
    >
      <PanelResizer
        panel="timeline"
        edge="top"
        label="Resize timeline"
        maxSize={() => maxTimelineHeight(window.innerHeight)}
      />
      <Timeline />
    </section>
  );
}

/** Keyboard shortcuts for the whole page, except while typing in a field. */
function Shortcuts() {
  const stores = useEditorStores();
  const tools = useMemo(() => toolList(), []);
  useEffect(() => {
    const clipboard = createClipboardHandler(stores);
    /** Anything else done while Space is down makes it a hold, not a tap. */
    const spaceUsed = () => {
      const { spacePan, setSpacePan } = stores.ui.getState();
      if (spacePan && !spacePan.used) setSpacePan({ used: true });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " ") spaceUsed();
      if (e.defaultPrevented || e.isComposing || controlOwnsKey(e.target, e.key)) return;
      const action = resolveShortcut(e, tools);
      if (!action) return;
      if (action.type === "togglePlay" && e.key === " ") {
        // Held, Space pans the canvas; play toggles when it comes back up.
        e.preventDefault();
        const { spacePan, setSpacePan } = stores.ui.getState();
        if (!spacePan) setSpacePan({ used: false });
        return;
      }
      // Not cancelled: the browser's copy, cut or paste event comes next.
      if (isClipboardAction(action)) clipboard.onShortcut(action);
      else if (runAction(action, stores)) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const { spacePan, setSpacePan } = stores.ui.getState();
      if (e.key !== " " || !spacePan) return;
      setSpacePan(null);
      // A tap toggles play; a hold that panned, or did anything else, doesn't.
      // Nor does a key-up in a field that took focus meanwhile.
      if (!spacePan.used && !isTypingTarget(e.target)) runAction({ type: "togglePlay" }, stores);
    };
    // Switching windows while Space is down: its key-up never comes.
    const onBlur = () => stores.ui.getState().setSpacePan(null);
    const clipboardEvents = ["copy", "cut", "paste"] as const;
    const pressEvents = ["pointerdown", "mousedown"] as const;
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    // Capture: some presses (the canvas's) stop before reaching the window.
    window.addEventListener("pointerdown", spaceUsed, true);
    window.addEventListener("blur", onBlur);
    for (const type of clipboardEvents) window.addEventListener(type, clipboard.onEvent);
    for (const type of pressEvents) window.addEventListener(type, clipboard.onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointerdown", spaceUsed, true);
      window.removeEventListener("blur", onBlur);
      for (const type of clipboardEvents) window.removeEventListener(type, clipboard.onEvent);
      for (const type of pressEvents) window.removeEventListener(type, clipboard.onPress);
    };
  }, [stores, tools]);
  return null;
}

/**
 * Saves the project to `storage` 500 ms after each change, and right away
 * when the page is hidden or closed. Failures show a warning; editing goes on.
 */
function Autosave({ storage }: { storage: StorageAdapter }) {
  const { documents, ui } = useEditorStores();
  useEffect(() => {
    const autosave = startAutosave(documents, storage, {
      onProblem: (problem) => ui.getState().setSaveProblem(problem),
      paused: () => ui.getState().autosavePaused,
    });
    // Save what was held back as soon as autosave is allowed again.
    const unsubscribe = ui.subscribe((state, previous) => {
      if (previous.autosavePaused && !state.autosavePaused) autosave.flush();
    });
    const onHidden = () => {
      if (document.visibilityState === "hidden") autosave.flush();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", autosave.flush);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", autosave.flush);
      unsubscribe();
      autosave.stop();
    };
  }, [documents, ui, storage]);
  return null;
}
