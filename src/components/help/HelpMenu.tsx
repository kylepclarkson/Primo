"use client";

import { useId, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { APP_DESCRIPTION, APP_NAME, APP_VERSION, LICENSE_NAME, REPO_URL } from "@/core/brand";
import { useEditorStores, useUi } from "@/store/react";
import { EXAMPLES, useOpenExample } from "../project/examples";
import { keepFocus } from "../ui/focus";
import {
  dialogBackdropClass,
  dialogButtonClass,
  dialogPanelClass,
  useModalDialog,
} from "../ui/dialog";
import { menuItemClass, menuPopupClass, useMenuButton } from "../ui/menu";
import { ShortcutsDialog } from "./ShortcutsDialog";

/**
 * A new issue on GitHub with the version and browser filled in, and nothing
 * about the project: that stays in the browser unless the reporter attaches it.
 */
export function reportProblemUrl(version: string, userAgent: string): string {
  const body = [
    "**What happened?**",
    "",
    "",
    "**What did you expect?**",
    "",
    "",
    "**Steps to reproduce**",
    "",
    "1. ",
    "",
    "---",
    `Primo ${version}`,
    `Browser: ${userAgent}`,
  ].join("\n");
  return `${REPO_URL}/issues/new?body=${encodeURIComponent(body)}`;
}

/**
 * Help: the keyboard shortcuts (also ?), the examples to open as a new
 * project (as in Project ▾), the source code, a way to report a problem, and
 * the version.
 */
export function HelpMenu() {
  const { ui } = useEditorStores();
  const shortcutsOpen = useUi((s) => s.shortcutsOpen);
  const [about, setAbout] = useState(false);
  const { open, container, triggerProps, menuProps, choose } = useMenuButton();
  const openExample = useOpenExample();
  const examplesId = useId();
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;

  // A dialog opens once the menu has closed, so a menu used from the keyboard
  // has put focus back on Help first; the dialog then gives it back there.
  const openDialog = (e: ReactMouseEvent, show: () => void) => choose(e, () => setTimeout(show));
  const link = (e: ReactMouseEvent) => choose(e, () => {});

  return (
    <div ref={container} className="relative shrink-0">
      <button
        {...triggerProps}
        type="button"
        className="flex h-8 items-center gap-1 rounded px-2 whitespace-nowrap text-foreground hover:bg-background"
      >
        Help <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          {...menuProps}
          role="menu"
          aria-label="Help"
          className={`${menuPopupClass} top-full right-0 mt-1`}
        >
          <button
            type="button"
            role="menuitem"
            className={`${menuItemClass} flex items-center gap-2`}
            onMouseDown={keepFocus}
            onClick={(e) => openDialog(e, () => ui.getState().setShortcutsOpen(true))}
          >
            <span className="flex-1">Keyboard shortcuts</span>
            <kbd className="font-sans text-xs text-muted">?</kbd>
          </button>
          <div role="separator" className="my-1 border-t border-border" />
          <div role="group" aria-labelledby={examplesId}>
            <div id={examplesId} className="px-3 py-1 text-xs text-muted">
              Open an example
            </div>
            {EXAMPLES.map((example) => (
              <button
                key={example.id}
                type="button"
                role="menuitem"
                className={menuItemClass}
                onMouseDown={keepFocus}
                onClick={(e) => choose(e, () => void openExample(example))}
              >
                {example.title}
              </button>
            ))}
          </div>
          <div role="separator" className="my-1 border-t border-border" />
          <a
            role="menuitem"
            className={menuItemClass}
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={link}
          >
            Source on GitHub
          </a>
          <a
            role="menuitem"
            className={menuItemClass}
            href={reportProblemUrl(APP_VERSION, userAgent)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={link}
          >
            Report a problem
          </a>
          <button
            type="button"
            role="menuitem"
            className={menuItemClass}
            onMouseDown={keepFocus}
            onClick={(e) => openDialog(e, () => setAbout(true))}
          >
            About {APP_NAME}
          </button>
        </div>
      )}
      {shortcutsOpen && <ShortcutsDialog onClose={() => ui.getState().setShortcutsOpen(false)} />}
      {about && <AboutDialog onClose={() => setAbout(false)} />}
    </div>
  );
}

function AboutDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useModalDialog(dialog, onClose, closeButton);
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
        className={`${dialogPanelClass} max-w-sm`}
      >
        <h2 id={titleId} className="text-base font-semibold">
          {APP_NAME} {APP_VERSION}
        </h2>
        <p>{APP_DESCRIPTION}</p>
        <p className="text-muted">
          Open source under the {LICENSE_NAME}.{" "}
          <a
            className="text-accent underline underline-offset-2"
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Source on GitHub
          </a>
        </p>
        <div className="flex justify-end">
          <button ref={closeButton} type="button" className={dialogButtonClass} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
