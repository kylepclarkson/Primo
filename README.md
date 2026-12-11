# Primo

**Primitives in motion.** Draw primitive SVG shapes, animate them with CSS keyframes, and export
plain `.svg` + `.css` files you can drop into any web app. No runtime library is needed.

> Status: early development (milestone M8 of 9). See [the implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Quick start

Requires **Node.js 24.15+** and **pnpm**.

```bash
git clone <this repo> primo
cd primo
pnpm install
pnpm dev          # http://localhost:3000
```

Primo runs entirely in your browser. Projects are autosaved to `localStorage`, and there is no backend.

## Drawing custom shapes

- **Pen (P):** click to add points; they snap to the grid (hold Alt to place freely, Shift to keep a segment at a
  multiple of 45°). Click the first point again or press **Enter** to close the shape; double-click to end an open
  line. **Backspace** removes the last point and **Esc** throws the shape away.
- **Edit points:** double-click a custom shape (or select it and press **Enter**). Drag a point to move it, click an
  edge to add a point there, and press **Delete** to remove the selected point. Curve handles, where a shape has them,
  can be dragged too (they don't snap). Drag one end of an open line onto its other end to close it (a ring shows
  when it will), or select a point and press **X** to cut the shape open there (cutting a line splits it in two).
  **Esc**, **Enter** or a click elsewhere finishes. Each change is one undo step, and editing works
  on rotated, scaled and grouped shapes.
- **Open or close** a custom shape with the Inspector's **Closed** box (one per piece). Closing joins the last point to
  the first (merging them if they're on the same spot) and needs at least 3 points; opening removes that segment. The fill isn't changed either way.
- Custom shapes can hold curves, several pieces and holes (even-odd fill). The pen draws straight segments for now;
  curves come from project files, and later from combining shapes.

## Animating

- Select a layer. The **timeline** shows a row per property it can animate (move, rotate, scale, opacity, and for
  shapes fill, stroke and draw-on). **Presets** fills in a ready-made animation you can then edit.
- Move the playhead by pressing or dragging on the ruler, then press ◆ on a row to add a keyframe there. It holds the
  value the property has at that moment; edit the value, position and easing in the Inspector. Drag a keyframe to move
  it; with it focused, arrow keys nudge it and Delete removes it.
- The Inspector's **Animation timing** section sets duration, delay, iterations, direction, fill mode and easing
  (named, or a custom curve with two handles). These map one-to-one onto the exported CSS.
- **Space** plays and pauses. The preview runs the same CSS that export writes, in your browser. While editing (any
  press on the canvas, or picking a tool) shapes show their resting pose, so handles match what you see.
- Drag the timeline's top edge to make it taller or shorter (or focus the edge and use ↑ and ↓). Collapse it to its
  header row with ▾ or by double-clicking the edge; play, pause and presets still work there.
- The timeline's length follows the longest animation (an infinite one counts as two cycles); type a length to
  override it.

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
