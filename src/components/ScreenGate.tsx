"use client";

import { useEffect, useState, type ReactNode } from "react";
import { EDITOR_ANYWAY_KEY } from "@/core/brand";
import { SmallScreen } from "./SmallScreen";

/**
 * Too small for the editor: a phone, or a touch screen narrower than a
 * tablet in landscape. A desktop window has to be very narrow to count.
 */
export const SMALL_SCREEN = "(max-width: 767px), (pointer: coarse) and (max-width: 1023px)";

const isSmall = () =>
  typeof window.matchMedia === "function" && window.matchMedia(SMALL_SCREEN).matches;

/** sessionStorage can be missing or refuse access (a locked-down private window). */
function openedAnyway() {
  try {
    return window.sessionStorage.getItem(EDITOR_ANYWAY_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberAnyway() {
  try {
    window.sessionStorage.setItem(EDITOR_ANYWAY_KEY, "1");
  } catch {
    // Only this visit then: the choice still holds until the page reloads.
  }
}

/**
 * Shows the editor (`children`) on a screen big enough for it, and the
 * small-screen page otherwise. The editor isn't mounted behind that page, so
 * nothing is opened or saved. Once the editor shows it stays, even if the
 * screen later turns small (a tablet rotated to portrait), so work is never
 * swept away; a small screen that grows (rotated to landscape) gets the editor.
 */
export function ScreenGate({ children }: { children: ReactNode }) {
  // Read now, not from a hook's first-render default, so a phone never mounts the editor.
  const [editorShown, setEditorShown] = useState(() => !isSmall() || openedAnyway());

  useEffect(() => {
    if (editorShown || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(SMALL_SCREEN);
    const onChange = () => {
      if (!query.matches) setEditorShown(true);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [editorShown]);

  if (editorShown) return children;
  return (
    <SmallScreen
      onOpenEditor={() => {
        rememberAnyway();
        setEditorShown(true);
      }}
    />
  );
}
