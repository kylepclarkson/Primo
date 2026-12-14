import type { MouseEvent } from "react";

/**
 * For a button's `onMouseDown`: a mouse click doesn't move focus to the
 * button, so keys keep reaching the editor (a focused button would take
 * Space, Delete and the arrows). Whatever had focus still loses it, so a
 * field being edited commits and closes its undo step before the button
 * acts. Tab still focuses the button, and Space and Enter still press it then.
 */
export function keepFocus(e: MouseEvent): void {
  e.preventDefault();
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}
