# Primo

**Primitives in motion.** Draw primitive SVG shapes, animate them with CSS keyframes, and export
plain `.svg` + `.css` files you can drop into any web app. No runtime library is needed.

> Status: early development (milestone M6 of 9). See [the implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Quick start

Requires **Node.js 24.15+** and **pnpm**.

```bash
git clone <this repo> primo
cd primo
pnpm install
pnpm dev          # http://localhost:3000
```

Primo runs entirely in your browser. Projects are autosaved to `localStorage`, and there is no backend.

## Saving and project files

- **Autosave:** the current project is saved in this browser half a second after each change, and when you leave
  the page. Reloading brings it back. Undo history isn't saved.
- **One project per browser.** If Primo is open in two tabs, each saves over the other: the last change made in either
  tab wins, and the other tab's unsaved work is lost on reload. Use one tab at a time.
- **Project files:** _Project → Export project_ downloads `<name>.primo.json`. _Import_ replaces the current project
  with a file (keeping its project id, so exported class names stay the same); _Import as copy_ gives it a new
  project id, so its exported CSS can sit next to the original's on one page.
- **If saved data can't be read** (for example after editing it by hand), Primo starts a new project and keeps the old
  data in `localStorage` under `primo:project:backup` (`:2`, `:3`, … if that's taken). If there's no room for the backup,
  Primo stops saving until you close the message, and offers the old data as a download.
- **If storage is full or disabled,** Primo shows a warning and keeps working; export the project to keep a copy.

## Scripts

| Command                         | What it does                                                        |
| ------------------------------- | ------------------------------------------------------------------- |
| `pnpm dev`                      | Start the dev server                                                |
| `pnpm build`                    | Build a static site into `out/` (host it on any static file server) |
| `pnpm test` / `pnpm test:watch` | Run the Vitest suite once, or in watch mode                         |
| `pnpm typecheck`                | Type-check with `tsc`                                               |
| `pnpm lint`                     | Lint with ESLint                                                    |
| `pnpm format`                   | Format with Prettier                                                |
| `pnpm check`                    | Typecheck, lint and test (run this before opening a PR)             |

## Project layout

```
src/
  app/          Next.js shell (a single static page)
  components/   React UI
  core/         Pure TypeScript: model, shapes, geometry, export, persistence
```

`src/core` must stay free of React, Next and DOM APIs. ESLint enforces this, so everything that decides
what gets exported can be unit-tested in Node.

## Docs

- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Data model and editor state diagrams](docs/MODEL_AND_STATE.md)

## License

[MIT](LICENSE)
