# Primo

**Primitives in motion.** Draw primitive SVG shapes, animate them with CSS keyframes, and export
plain `.svg` + `.css` files you can drop into any web app. No runtime library is needed.

> Status: early development (milestone M9 of 9). See [the implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Quick start

Requires **Node.js 24.15+** and **pnpm**.

```bash
git clone <this repo> primo
cd primo
pnpm install
pnpm dev          # http://localhost:3000
```

Primo runs entirely in your browser. Projects are autosaved to `localStorage`, and there is no backend.

## Moving around the canvas

- **Hand (H):** drag anywhere on the canvas to move the view. It never selects or changes shapes.
- **Middle mouse button:** drag with it to move the view from any tool, without switching tools. A half-drawn pen path
  or a point edit carries on afterwards.
- The artboard has empty space around it, so the view can move even when the artboard fits the window. **Fit**
  (Ctrl/⌘+0) zooms to fit and re-centers the artboard; zooming in and out keeps the middle of the view where it was.
  The view isn't part of the project: it isn't saved and isn't undone.

## Arranging the panels

- Drag the inner edge of the **Layers** panel or the **Inspector** to make it wider or narrower, or focus the edge and
  use ← and → (Shift for bigger steps, Home and End for the narrowest and widest). The canvas always keeps at least
  240 px; in a narrow window both panels give way.
- Collapse a panel to a thin strip with the arrow button in its header, by double-clicking its edge, or with Enter on
  the focused edge. The strip's button opens it again. A field you were editing keeps its change.
- The timeline works the same way from its top edge (see [Animating](#animating)).
- Panel sizes aren't saved: every load starts with the default sizes and all panels open.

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
- **⏮** (or **Home**) goes back to 0 s. While paused it shows the first frame; while playing, the animation restarts
  from the beginning and keeps playing.
- Drag the timeline's top edge to make it taller or shorter (or focus the edge and use ↑ and ↓). Collapse it to its
  header row with its arrow button or by double-clicking the edge; go to start, play, pause and presets still work there.
- The timeline's length follows the longest animation (an infinite one counts as two cycles); type a length to
  override it.

## Exporting

Press **Export…** in the toolbar. Choose a format (P0 has one: SVG + CSS), a file name, and whether to include a
`prefers-reduced-motion` block (on by default: visitors who ask for less motion see the still, resting pose). The
dialog previews each file; copy it or download it, or download both at once.

To use the files, paste the SVG markup **inline** where the drawing should appear and load the CSS on the same page:

```html
<link rel="stylesheet" href="my-logo.css" />
…
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" …>…</svg>
```

An external stylesheet can't reach an SVG loaded with `<img src>` or CSS `background-image`, so the drawing would show
its resting pose and never animate. In React, paste the markup into a component (renaming attributes such as `class` to
`className`, or using `dangerouslySetInnerHTML`) and import the CSS file.

Class and keyframe names start with `primo-<project id>-`, so exports from different projects can share a page. Use
_Import as copy_ (below) to give a copy of a project its own names.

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

| Command                         | What it does                                                             |
| ------------------------------- | ------------------------------------------------------------------------ |
| `pnpm dev`                      | Start the dev server                                                     |
| `pnpm build`                    | Build a static site into `out/` (host it on any static file server)      |
| `pnpm test` / `pnpm test:watch` | Run the Vitest suite once, or in watch mode                              |
| `pnpm typecheck`                | Generate Next's route types (`next typegen`), then type-check with `tsc` |
| `pnpm lint`                     | Lint with ESLint                                                         |
| `pnpm format`                   | Format with Prettier                                                     |
| `pnpm check`                    | Typecheck, lint and test (run this before opening a PR)                  |
| `pnpm export:fixtures`          | Write the export test fixtures to `examples/` as plain files             |

## Project layout

```
src/
  app/          Next.js shell (a single static page)
  components/   React UI
  core/         Pure TypeScript: model, shapes, geometry, export, persistence
```

`src/core` must stay free of React, Next and DOM APIs. ESLint enforces this, so everything that decides
what gets exported can be unit-tested in Node.

## Manual checklist

Automated tests cover the model, export and most of the UI, but drawing and animation also need checking by eye. Run
through this list in Chrome, Firefox and Safari (or WebKit) before a release, and for any change to the canvas, the
timeline or export. Start from a new project (_Project → New project_).

**Drawing and editing**

- [ ] Each toolbar shape (rectangle, rounded rectangle, ellipse, circle, triangle, line, polygon, star, cylinder) draws
      by dragging, in any direction; Shift makes it square or round (a line snaps to 45°).
- [ ] With **Snap** on in the artboard settings, drawing, moving and resizing snap to the grid; Alt (or turning Snap
      off) places freely.
- [ ] Click, Shift-click and a marquee drag select shapes. Arrow keys nudge them (Shift for a larger step).
- [ ] Drag to move; drag a handle to resize (Shift keeps the proportions); drag the rotate handle (Shift steps by 15°).
- [ ] The Inspector changes position, size, rotation, fill, stroke, stroke width and opacity, and a polygon's sides or a
      star's points.
- [ ] The pen draws a closed shape and an open line; double-clicking a custom shape edits its points (see
      [Drawing custom shapes](#drawing-custom-shapes)).
- [ ] Ctrl/⌘+G groups and Ctrl/⌘+Shift+G ungroups. A group moves, scales and rotates as one, and its shapes keep their
      look after ungrouping.
- [ ] The layers panel reorders layers (drag, or **[** and **]**): a higher layer paints over a lower one. Hide and lock
      work.
- [ ] Undo and redo (Ctrl/⌘+Z, Ctrl/⌘+Shift+Z) step back and forward through every change above, one step per drag.
- [ ] Changing the artboard's size and background changes the canvas and the exported `viewBox`.
- [ ] The Layers panel and the Inspector resize by dragging their inner edge and from the keyboard (← →, Home, End),
      and collapse and expand with the header button, a double-click on the edge, Enter, and the strip's button. The
      canvas keeps at least 240 px, also after narrowing the window, and Fit follows. Collapsing the Inspector while
      typing in a field keeps the change. Undo history is unchanged.
- [ ] The Hand tool (**H**) and a middle-button drag from any tool pan the view, zoomed in and with the artboard fitted.
      Panning in the middle of a pen path leaves the path as it was. The cursor shows a grab hand, the browser's
      autoscroll never starts, and undo history is unchanged. **Fit** re-centers the artboard, and zooming keeps the
      view's center.

**Animating**

- [ ] Each preset plays on a shape: the preview matches what you expect.
- [ ] Keyframes for move, rotate, scale, opacity, fill, stroke and draw-on can be added with ◆, dragged, and edited in
      the Inspector, including a keyframe's easing.
- [ ] Duration, delay, iterations (including infinite), direction, fill mode and easing (named and a custom curve) all
      change the preview.
- [ ] Space plays and pauses. Dragging on the ruler scrubs, and the shapes follow exactly.
- [ ] ⏮ (and Home) go back to 0 s: paused, the first frame shows and it stays paused; playing, the animation restarts
      from the start and keeps playing. Undo history is unchanged.
- [ ] An animated group animates its shapes together, on top of their own animations.

**Exporting and saving**

- [ ] **Export…** previews both files. Turning reduced motion off removes the `prefers-reduced-motion` block. Changing
      the file name renames both files. Copy and both kinds of download work.
- [ ] Pasting the exported SVG inline into a plain HTML page with the CSS linked plays the same animation as the
      preview, in every browser. With the system's reduce-motion setting on, it shows the resting pose.
- [ ] The same files work in a fresh React app.
- [ ] Reloading the page brings the project back. _Export project_, then _New project_, then _Import_ restores it.
- [ ] `pnpm build`, then serving `out/` with any static file server, runs the same app.

The export fixtures in [`examples/`](examples/) are a quicker cross-browser check of the exported CSS alone: run
`pnpm examples` and open http://localhost:4000.

## Docs

- [Contributing](CONTRIBUTING.md): setup, the rules the code follows, tests and the pull request checklist
- [Adding a shape](docs/ADDING_A_SHAPE.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Data model and editor state diagrams](docs/MODEL_AND_STATE.md)

## License

[MIT](LICENSE)
