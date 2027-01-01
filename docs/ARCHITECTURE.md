# How Primo works

This is a guide to the code for contributors: how the parts fit together, and why some less obvious choices were
made. [MODEL_AND_STATE.md](MODEL_AND_STATE.md) has diagrams of the data model and the editor state, and
[CONTRIBUTING.md](../CONTRIBUTING.md) has the rules the code follows.

## The big picture

Primo is a static Next.js site with no backend. Everything runs in the browser, and projects are kept in IndexedDB.

```
app (Next shell) ──► components (React UI) ──► store (zustand) ──► core (pure TypeScript)
                                  └──────────► editor (tools, commands) ──► core
```

- **`src/core`** decides what a project contains and what gets exported: the model, geometry, shapes, animation,
  export and the project file format. It imports nothing outside `core`, and uses no React or browser APIs, so all of
  it is unit-tested in Node. ESLint enforces this.
- **`src/editor`** holds the tools (select, draw, pen, hand), the shortcut table and the commands that shortcuts and
  buttons share. It is plain TypeScript the UI calls.
- **`src/store`** holds the zustand stores: the document (with undo), the UI state and playback, plus the project
  library and autosave.
- **`src/components`** is the React UI. **`src/app`** is the Next.js shell: the editor page and the `/examples` export
  test pages.

## The document

A project is one `PrimoDocument` (`core/model/types.ts`): an artboard, a grid, and a flat `nodes` record indexed by
id, with `root` and each group's `children` listing ids bottom to top (the last one paints on top). A node is a shape
or a group. Each node has:

- **a transform**: position, rotation and scale per axis. This is the resting pose, and animation never writes to it.
- **an animation**: shared timing (duration, delay, easing, iterations, direction, fill mode) and at most one track
  per property. The properties are translate, rotate, scale, opacity, fill, stroke and draw. Groups can animate only
  the transforms and opacity.
- for shapes, **a shape key, its geometry and a style.** Fill and stroke are each a `Paint`: a color or a linear or
  radial gradient.

Ids come from a CSS-safe alphabet (`a-z0-9`), so they can go straight into class and keyframe names. The types are
called `PrimoDocument` and `SceneNode` so they don't shadow the DOM's `Document` and `Node`.

**Shapes are plugins.** Each shape is one `ShapeDefinition` in `core/shapes/` (its zod schema, how a drag makes it,
its bounds, resize, outline and SVG element), registered in one line in `core/shapes/index.ts`. The toolbar, the
Inspector's fields, the file schema and export all read the registry. See [Adding a shape](ADDING_A_SHAPE.md).

**Tree operations are pure functions** (`core/model/tree.ts`: add, remove, reorder, group, ungroup, duplicate,
paste). Grouping and ungrouping keep every node's pose on screen. The one exception: a group that combines rotation
with non-uniform scale would need skew to pass its pose on exactly when ungrouped, and skew isn't in the model, so it
is dropped.

## Editor state

- **Stores are made per editor** by `createEditorStores()` and passed through React context, so every test gets its
  own. The document store takes pure recipes (`apply(doc => tree.op(doc, …))`) rather than an action per operation, so
  a new operation in `core` needs no store change.
- **Undo** records document changes only (via `zundo`). **Gestures** make a drag one undo step: `beginGesture` saves
  the starting document and pauses history; `endGesture` records that one step if anything changed; `cancelGesture`
  restores it. Inspector fields are gestures from focus to blur, so typing "120" is one step. Gestures don't nest, so
  pressing on the canvas or a drag handle first blurs a focused field.
- **UI state** (selection, tool, zoom, the selected keyframe, edit or preview mode, auto-key) isn't undoable and isn't
  saved. The selection drops ids that no longer exist, which covers undo, redo and delete alike.
- **Playback** is its own store, so the playhead can move every frame without re-rendering the panels.

## The canvas

- One `<svg>` draws the scene and, above it, editor-only overlays: grid, hit areas, selection, handles, pen guides.
  Overlays are sized in screen pixels and are never exported.
- **Hit testing uses the DOM.** Rendered nodes carry `data-node-id`; clicks resolve with `closest()`. Unfilled shapes
  and lines get a wide invisible stroke in the hit layer, and text is hit over its whole box.
- **Tools are plain objects** (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onKey`, `cancel`) given a
  `ToolContext`, so they are tested with scripted pointer events and no DOM.
- **Edit and preview modes.** While editing, an app-only rule turns animation off, so the handles match the resting
  pose you see. Playing or scrubbing switches to preview. With **auto-key** on, the canvas shows the frame at the
  playhead, and drags write keyframes instead (`editor/auto-key.ts`).

## Export: the preview is the export

The canvas and the exported files come from the same code, so what you see is what you get.

1. **`buildIR(doc)`** (`core/export/build-ir.ts`) is the only code that walks the document for output. It produces
   an export IR: a tree of SVG elements, plus the animations and gradients.
2. **Emitters** (`core/export/emitters/`) turn the IR into files: `svg-css` (an `.svg` plus a `.css`) and
   `svg-inline` (one animated `.svg` with the CSS in a `<style>`). A new format is one more emitter; the Export dialog
   lists whatever is registered.
3. **The canvas** renders the same IR through `SvgNodeView` and injects the same CSS. A test checks that its markup
   matches the serializer for every export fixture.

**Element structure.** Each node is an outer `<g transform="translate(x y)">` holding only its position. The resting
rotation and scale are a `transform` attribute on the inner element, next to the animation class. Animated elements
get `transform-box: view-box; transform-origin: 0 0`, and their local origin is the node's centre. CSS applies the
individual `translate`, `rotate` and `scale` properties after the element's own `transform`, so animated motion pivots
on the centre, moves in screen directions, and doesn't shear a stretched shape. Putting the whole pose on the outer
group would have animated rotation and scale inside the shape's unrotated frame.

**CSS.** There is one `@keyframes` per track, joined by comma-separated `animation-name`s that share the node's
timing. Tracks never need merging, and a keyframe's easing applies only to its own property. Also:

- Static style stays in presentation attributes, so the `.svg` still renders without its CSS.
- Draw-on uses `pathLength="1"`, `stroke-dasharray: 1 2` and `stroke-dashoffset`. The hidden state is offset 1.001,
  which hides the dot a round cap would leave.
- Animated opacity is the keyframe value times the node's resting opacity, so the resting state matches the style.
- Gradients go in `<defs>` in user space. A stroke gradient spans the shape's bounds grown by half the stroke width,
  so even a straight line has a box to lay it across. Animated stops get their own `stop-color`/`stop-opacity`
  keyframes.
- A `prefers-reduced-motion` block turns animation off by default, which leaves every element in its resting pose.
- Numbers are rounded to 3 decimals and output order is fixed, so exports diff cleanly and snapshots are stable.

**Safety.** Exported names are `primo-<projectId>-<nodeId>[-…]`, so two Primo exports on one page don't clash. Colors
must match a plain pattern (hex, rgb/hsl, a name) and are rejected, not escaped, when they don't. The CSS header names
only the project id, never the project name.

**Scrubbing** uses the browser's real CSS animations through the Web Animations API (`editor/animation-clock.ts`):
pause, then set `currentTime`. That is exact for delay, iterations, direction and fill mode. The sampler in
`core/animation/sample.ts` solves easings and blends colors the way browsers do, so a new keyframe holds the value
already on screen.

**Cross-browser checks.** The export fixtures (`core/export/fixtures.ts`) are snapshot-tested, and the `/examples`
pages show each one with its CSS, without it, and as a single-file `<img>`, for checking by eye in Chrome, Firefox and
Safari.

## Project files and storage

- **File format:** `{ "format": "primo-project", "version": 6, "document": … }`, saved as `.primo.json`.
  `parseProject` parses the JSON, upgrades it through a chain of pure `vN → vN+1` migrations, then validates it with
  zod. It returns a result, never throws. A file from a newer version is refused as "made with a newer version".
  Format changes that add features get an identity migration, so older builds refuse those files as newer rather than
  as damaged.
- **Validation is strict.** Unknown fields are rejected. Every id must be CSS-safe and every color must pass the
  export's check, so an imported file can't inject CSS or markup. Keyframe values must fit their property. The
  fixture for each file version (`core/persistence/fixtures/project.vN.json`) is kept forever and must still load.
- **Storage:** each project is a record in IndexedDB (`store/project-db.ts`), keyed by its own id rather than the
  project id, since an imported copy may share one. A summary with a thumbnail sits beside it. Autosave runs 500 ms
  after the last change and on `pagehide`, when a synchronous copy also goes to localStorage in case the IndexedDB
  write doesn't finish. A project that can't be parsed is never opened, so autosave never overwrites it; Primo offers
  its data as a download instead. Without IndexedDB, projects last for the visit. With two tabs open, the last write
  wins.

## Where to go next

- [Adding a shape](ADDING_A_SHAPE.md) walks through a complete new shape.
- [CONTRIBUTING.md](../CONTRIBUTING.md) covers setup, the layer rules, snapshots and the pull request checklist.
- [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) is the check by eye for the canvas, the timeline and export.
