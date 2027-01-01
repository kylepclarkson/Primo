# Contributing to Primo

Thanks for helping. This guide covers setting up, the rules the code follows, and what a pull request needs.

## Setup

You need **Node.js 24.15 or later** (`.nvmrc` pins the major version) and **pnpm**. The pnpm version is pinned in
`package.json`'s `packageManager` field; `corepack enable` installs it for you.

```bash
git clone https://github.com/kylepclarkson/Primo.git primo
cd primo
pnpm install
pnpm dev          # http://localhost:3000
```

`pnpm dev` and `pnpm build` need network access the first time: `next/font` downloads the interface typeface
(Instrument Sans) from Google Fonts at build time and serves it from Primo's own origin, so browsers never contact
Google.

The repository uses git's **SHA-256** object format. A recent git clones it normally, but some older tools and git
GUIs don't support SHA-256 repositories yet.

## Scripts

| Command                         | What it does                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm dev`                      | Start the dev server.                                                                          |
| `pnpm build`                    | Build the static site into `out/`.                                                             |
| `pnpm test` / `pnpm test:watch` | Run the Vitest suite once, or in watch mode.                                                   |
| `pnpm test:coverage`            | Run the tests with coverage. Each layer must keep 90% line coverage (see `vitest.config.mts`). |
| `pnpm typecheck`                | Generate Next's route types (`next typegen`), then type-check with `tsc`.                      |
| `pnpm lint`                     | Lint with ESLint.                                                                              |
| `pnpm format` / `format:check`  | Format with Prettier, or only check the formatting.                                            |
| `pnpm check`                    | Typecheck, lint and test.                                                                      |
| `pnpm export:fixtures`          | Write the export fixtures to `examples/` (not committed) as plain files.                       |

## How the code is organized

```
src/
  app/          Next.js shell (a single static page)
  components/   React UI
  store/        zustand stores: the document (with undo), the UI and playback
  editor/       Tools, shortcuts and commands: plain TypeScript the UI calls
  core/         Pure TypeScript: model, geometry, shapes, animation, export, persistence
```

Dependencies point inward: `components` → `store` and `editor` → `core`.
[How Primo works](docs/ARCHITECTURE.md) explains the design, and
[MODEL_AND_STATE.md](docs/MODEL_AND_STATE.md) diagrams the data model and editor state.

### `src/core` stays pure

Everything that decides what a project contains and what gets exported lives in `src/core`, and it must run in plain
Node:

- No imports from React, Next, or the outer layers (`@/components`, `@/store`, `@/editor`, `@/app`).
- No DOM or browser globals (`window`, `document`, `navigator`, `localStorage`). Storage goes through a
  `StorageAdapter` outside `core`.
- Functions take data and return new data. The stores own all state and history.

ESLint enforces the import and global rules, so `pnpm lint` fails if they're broken. The one exception is a test named
`*.dom.test.ts`, which runs in jsdom on purpose (for example, to check that exported SVG parses).

### Images and other files

The static export may be served from a subpath (for example GitHub Pages at `/primo/`), so a root path like
`src="/logo.svg"` would miss there. Import the file instead (`import logo from "../../../public/logo.svg"`): the
bundler gives it a URL that works anywhere. ESLint rejects a root `src` or `href` in components.

### Extension points

- **A new shape** is one file in `src/core/shapes/` plus one line in the registry. Follow
  [Adding a shape](docs/ADDING_A_SHAPE.md).
- **A new export format** is one emitter in `src/core/export/emitters/`, registered in `emitters/index.ts`. It receives
  the export IR, never the document, and the Export dialog lists it automatically.

## Tests

- Tests sit next to the code they test, as `*.test.ts` or `*.test.tsx`.
- They run in Node by default. A component test opts into a DOM with `// @vitest-environment jsdom` on its first line.
- New `src/core` code needs unit tests. UI changes need a component test for the behavior, not the markup.
- Fixed test data lives in `src/core/testing.ts` (small documents) and `src/core/export/fixtures.ts` (export fixtures).

### Snapshots

Snapshots pin down output that users depend on: exported `.svg` and `.css` files (`src/core/export/__snapshots__/`)
and shape path data (`src/core/shapes/__snapshots__/`). Any change to them changes what users get.

- **Never update snapshots just to make tests pass.** Run `pnpm test -u` only when you meant to change the output, then
  read the diff of every changed snapshot file.
- Explain each snapshot change in the pull request: what changed in the output and why. A reviewer should be able to
  check the reason against the diff.
- An unexpected snapshot change is a bug until shown otherwise. Fix the code, not the snapshot.
- If an export change could look different between browsers, open http://localhost:3000/examples with `pnpm dev`
  running in Chrome, Firefox and Safari. It shows every export fixture with its CSS, without it, and as a single file.
- A new shape or fixture adds new snapshots. Read them before committing, as you would a change.

## Pitfalls in the UI code

These have each caused a bug before. Where a test or lint rule can catch one, prefer adding it.

- **Menus, mouse and keyboard focus.** A menu opened with the mouse doesn't take focus (its buttons use `keepFocus`),
  so the editor's window shortcuts (arrows nudge, Home, Space) still fire while it's open: send the arrows into the open
  menu. Decide "keyboard use" on each open and each close (`e.detail === 0` is a click from Enter or Space), so a mouse
  close never moves focus. A control inside the `useDismiss` container isn't "outside", so it must close the menu
  itself. In tests, `fireEvent.click` defaults to `detail: 0` (a keyboard click): pass `{ detail: 1 }` for a mouse
  click. A modal that opens while a menu is open (a shortcut like `?`) must close the menu, or the menu's key handlers
  keep pulling focus out of the dialog: `useModalDialog` announces itself and `useDismiss` closes on it.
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

## Pull requests

1. Branch from `main` and keep the pull request to one change.
2. Make the change, with tests.
3. Fill in the checklist below in the pull request description.

CI runs `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm check` and `pnpm build` on every pull request, and
it must pass before merging.

### Checklist

- [ ] `pnpm check`, `pnpm format:check` and `pnpm build` pass.
- [ ] New or changed behavior has tests. New `src/core` code has unit tests.
- [ ] Any snapshot change is intentional and explained in the description.
- [ ] `pnpm dev` loads with no errors in the browser console, and I tried the change in a browser.
- [ ] The README and the docs describe the change where they need to.
- [ ] If a user-facing action was renamed, every message, notice and doc that tells people to use it says the new name
      (search the code for the old verb, not just the old label).
- [ ] If the project file format changed, old project files still load.
