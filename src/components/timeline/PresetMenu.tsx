"use client";

import { useCallback, useRef, useState } from "react";
import { presetsFor } from "@/core/animation/presets";
import type { SceneNode } from "@/core/model/types";
import { applyPresetTo, presetTarget } from "@/editor/animation";
import { useEditorStores } from "@/store/react";
import { keepFocus } from "../ui/focus";
import { menuItemClass, menuPopupClass, useDismiss } from "../ui/menu";

/**
 * Applies a preset to the node. Only presets the node can use are offered:
 * groups get transform and opacity presets, and draw-on needs a shape that
 * can draw on.
 */
export function PresetMenu({ node }: { node: SceneNode | null }) {
  const stores = useEditorStores();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, container, close);
  const presets = node ? presetsFor(presetTarget(node)) : [];

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        className="grid h-7 place-items-center rounded px-2 text-foreground hover:bg-background disabled:opacity-50"
        aria-haspopup="menu"
        onMouseDown={keepFocus}
        aria-expanded={open}
        disabled={!node}
        onClick={() => setOpen((o) => !o)}
      >
        Presets ▾
      </button>
      {open && node && (
        <div
          role="menu"
          aria-label="Presets"
          className={`${menuPopupClass} bottom-full left-0 mb-1`}
        >
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              role="menuitem"
              className={menuItemClass}
              onMouseDown={keepFocus}
              onClick={() => {
                setOpen(false);
                applyPresetTo(stores, node.id, preset.id);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
