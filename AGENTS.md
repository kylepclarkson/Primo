<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Working on Primo

Read CONTRIBUTING.md before changing code.

After fixing review findings, record any lesson likely to recur: in CONTRIBUTING.md if it applies to all contributors,
otherwise under "Agent pitfalls" below. Prefer a test or lint rule where one can catch it.

### Agent pitfalls

- **Menus: mouse and keyboard focus.** A menu opened with the mouse doesn't take focus (buttons use `keepFocus`), so the
  editor's window shortcuts (arrows nudge, Home, Space) still fire while it's open: send the arrows into the open menu.
  Decide "keyboard use" on each open and each close (`e.detail === 0` is a click from Enter or Space), so a mouse close
  never moves focus. A control inside the `useDismiss` container isn't "outside", so it must close the menu itself. In
  tests, `fireEvent.click` defaults to `detail: 0` (a keyboard click): pass `{ detail: 1 }` for a mouse click. A modal
  that opens while a menu is open (a shortcut like `?`) must close the menu, or the menu's window key handlers keep
  pulling focus out of the dialog: `useModalDialog` announces itself and `useDismiss` closes on it.
- **Async UI actions.** A click that starts async work (a dynamic `import()`, a save) can be clicked again before it
  ends: guard against running twice where that would duplicate data. Catch a failed `import()` and say so in a notice;
  a fire-and-forget `void promise` otherwise fails silently. Don't cache a failed promise for the page's life: forget it
  so the next attempt retries.
- **Swapping a class or token across the UI.** Shared class strings live in `.ts` files too (`ui/dialog.ts`,
  `panels/toolbar-parts.ts`), so search `src/components` for the old class in every file type, not just `.tsx`.
  Interface colours come only from the palette in `globals.css`: `palette.test.ts` rejects `text-white` and stock
  Tailwind colours in components.
- **Moving focus after a view switch.** When a keyboard action swaps one view for another (the timeline's tracks and
  its overview), the control that had focus unmounts. Focus the matching element in the new view, and fall back to
  something always there when it may not render (a layer with no row), or focus drops to the page. Test both cases.
- **Drag gestures and keys.** A drag wraps its changes in `beginGesture`/`endGesture` to make one undo step, but an
  undo (Ctrl+Z) mid-drag ends that gesture, and every later move becomes its own step. While a drag is under way,
  swallow keys on the dragged element (Escape can `cancelGesture`). A new drag handle laid over existing controls must
  not cover them: keep it under clickable markers (DOM order and z-index), and test both the drag and the marker.
  Gestures don't nest, so a field elsewhere that still has focus ends the drag's gesture when it blurs mid-drag: on
  pointerdown, blur a focused element outside the drag surface before `beginGesture`. jsdom has no default actions,
  so a test must blur that field itself after the pointerdown, or it passes without the fix.
