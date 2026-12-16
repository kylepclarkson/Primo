"use client";

import { Fragment, useId, useMemo, useRef } from "react";
import { keyLabels, shortcutGroups, type KeyCombo } from "@/editor/shortcuts";
import { toolList } from "@/editor/tools";
import {
  dialogBackdropClass,
  dialogButtonClass,
  dialogPanelClass,
  useModalDialog,
} from "../ui/dialog";

/**
 * Every keyboard shortcut, grouped, from the same table the tooltips use. It
 * opens from Help or with ?, traps focus, and gives it back on close.
 */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const groups = useMemo(() => shortcutGroups(toolList()), []);
  useModalDialog(dialog, onClose);
  return (
    <div
      className={dialogBackdropClass}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${dialogPanelClass} max-w-3xl`}
      >
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="text-base font-semibold">
            Keyboard shortcuts
          </h2>
          <button type="button" className={dialogButtonClass} aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="columns-1 gap-8 sm:columns-2">
          {groups.map((group) => (
            <section key={group.title} className="mb-4 break-inside-avoid">
              <h3 className="mb-1.5 font-medium text-foreground">{group.title}</h3>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                {group.shortcuts.map((s) => (
                  <Fragment key={s.label}>
                    <dt className="text-muted">{s.label}</dt>
                    <dd className="flex flex-wrap justify-end gap-x-2 gap-y-1 self-start">
                      {(s.shown ?? s.bindings.map((b) => b.keys)).map((keys, i) => (
                        <Keys key={i} keys={keys} />
                      ))}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function Keys({ keys }: { keys: KeyCombo }) {
  return (
    <span className="flex gap-0.5">
      {keyLabels(keys).map((label, i) => (
        <kbd
          key={i}
          className="min-w-5 rounded border border-border bg-background px-1 text-center font-sans text-xs"
        >
          {label}
        </kbd>
      ))}
    </span>
  );
}
