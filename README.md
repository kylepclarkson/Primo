# Primo

**Primitives in motion.** Draw primitive SVG shapes, animate them with CSS keyframes, and export
plain `.svg` + `.css` files you can drop into any web app. No runtime library is needed.

> Status: early development (milestone M1 of 9). See [the implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Quick start

Requires **Node.js 24.15+** and **pnpm**.

```bash
git clone <this repo> primo
cd primo
pnpm install
pnpm dev          # http://localhost:3000
```

Primo runs entirely in your browser. Projects are autosaved to `localStorage`, and there is no backend.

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
