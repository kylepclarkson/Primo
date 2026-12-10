"use client";

import { useEffect, useMemo } from "react";
import { runAction } from "@/editor/commands";
import { controlOwnsKey, resolveShortcut } from "@/editor/keymap";
import { toolList } from "@/editor/tools";
import type { EditorStores } from "@/store/editor-stores";
import { EditorStoresProvider, useEditorStores } from "@/store/react";
import { Canvas } from "./canvas/Canvas";
import { Inspector } from "./panels/Inspector";
import { Toolbar } from "./panels/Toolbar";

/** The editor. Pass `stores` to start from a given state (tests); otherwise it starts empty. */
export function Editor({ stores }: { stores?: EditorStores }) {
  return (
    <EditorStoresProvider stores={stores}>
      <Shortcuts />
      <div className="grid h-full grid-cols-[14rem_1fr_17rem] grid-rows-[3rem_1fr_12rem] gap-px bg-border text-sm">
        <header aria-label="Toolbar" className="col-span-3 bg-panel">
          <Toolbar />
        </header>

        <aside aria-label="Layers" className="bg-panel p-3">
          <h2 className="mb-2 font-medium">Layers</h2>
          <p className="text-muted">The layers panel arrives in M5.</p>
        </aside>

        <main aria-label="Canvas" className="min-h-0 min-w-0 overflow-hidden bg-background">
          <Canvas />
        </main>

        <aside aria-label="Inspector" className="flex flex-col gap-3 overflow-y-auto bg-panel p-3">
          <h2 className="sr-only">Inspector</h2>
          <Inspector />
        </aside>

        <section aria-label="Timeline" className="col-span-3 bg-panel p-3">
          <h2 className="mb-2 font-medium">Timeline</h2>
          <p className="text-muted">Keyframes arrive in M7.</p>
        </section>
      </div>
    </EditorStoresProvider>
  );
}

/** Keyboard shortcuts for the whole page, except while typing in a field. */
function Shortcuts() {
  const stores = useEditorStores();
  const tools = useMemo(() => toolList(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || controlOwnsKey(e.target, e.key)) return;
      const action = resolveShortcut(e, tools);
      if (action && runAction(action, stores)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stores, tools]);
  return null;
}
