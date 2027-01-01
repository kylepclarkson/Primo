# SVG Animation Editor — P0 Implementation Plan

> Diagrams of §4–§5: [MODEL_AND_STATE.md](./MODEL_AND_STATE.md)
>
> Status: **approved 2026-12-09** · M1 done · Name: **Primo** (primitives in motion) · CSS class prefix `primo-` · 2026-12-09

A browser-only editor for drawing primitive SVG shapes, animating them with CSS keyframes, and exporting
`.svg` + `.css` for use in any web app. Open-source; users clone and run locally (`pnpm dev`).

---

## 1. Scope

### P0 (this plan)

- Primitives: rectangle, rounded rectangle, circle, ellipse, triangle, line, regular polygon, star, cylinder (2D).
- Pen tool for custom polygons (click to place points, close the shape, edit vertices afterwards).
- Editing: draw by dragging; select (click, shift-click, marquee); move, resize, rotate; fill, stroke, stroke width and opacity;
  undo/redo; group/ungroup; layer z-order (higher layers paint over lower); snap to grid; configurable artboard (= export `viewBox`).
- Animation: per-node keyframe tracks plus presets that insert keyframes. Animatable properties: translate, rotate, scale, opacity, fill,
  stroke and draw-on. Per-node timing: duration, delay, easing (named presets plus a cubic-bezier editor), iterations, direction, fill-mode.
  Global play, pause and scrub.
- Export: separate `.svg` and `.css` files (users inline the SVG markup and include the CSS in their app), class names prefixed
  with the projectId, `prefers-reduced-motion` block on by default.
- Persistence: localStorage autosave; JSON project import/export with a versioned schema.

### P1 (planned for, not built)

- "Copy as React component" emitter (plugs into the emitter registry; see §6.4).
- Deployment (Next `output: 'export'` is set from day one, so the app is static-hostable).
- Multi-project list (done: decision 19). Handles that follow the animated pose came with Auto-key (decision 20).

### Non-goals for P0

Collaboration, SVG import, JS/SMIL animation, auth/cloud, geometry morphing, E2E tests.

---

## 2. Stack and dependencies

| Package                                                                                                                        | Purpose                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `next@16`, `react@19`, `react-dom@19`, `typescript`, `tailwindcss@4`                                                           | Fixed stack. App Router, `src/` dir, `output: 'export'`.                                                                                        |
| `zustand`                                                                                                                      | App state; selector subscriptions keep pointer-move re-renders narrow.                                                                          |
| `zundo`                                                                                                                        | Undo/redo middleware for zustand (tracks only the document; gestures coalesced).                                                                |
| `immer`                                                                                                                        | Ergonomic nested document updates, structural sharing.                                                                                          |
| `nanoid`                                                                                                                       | IDs from a CSS-safe alphabet (`a-z0-9`), so they are valid in class and keyframe names.                                                         |
| `zod`                                                                                                                          | Validates imported/stored project JSON; shape geometry schemas live with each shape.                                                            |
| `@velipso/polybool`                                                                                                            | Polygon clipping for Combine (issue #5), on straight lines only (its curve mode is unreliable); `core/geometry/boolean.ts` restores the curves. |
| dev: `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react`, `@testing-library/user-event` | Tests. Default env `node`; component tests opt into jsdom per file.                                                                             |
| dev: `eslint` (`eslint-config-next`), `prettier`                                                                               | Hygiene; an ESLint `no-restricted-imports` rule keeps `src/core` free of React/DOM.                                                             |

Not used: Radix/UI kits (native inputs for P0), canvas/SVG libraries, animation libraries, hotkey or DnD libraries.

---

## 3. Architecture

```
app (Next shell) ──► components (React UI) ──► store (zustand) ──► core (pure TS)
                                    └──────────► editor/tools (pure-ish state machines) ──► core
```

**Rule: `src/core/**` imports nothing outside `core`.** No React, DOM, `window` or `localStorage`. Everything that
matters for correctness (model, geometry, export, persistence, presets) is unit-testable in Node.

### 3.1 Directory layout

```
src/
  app/
    layout.tsx  page.tsx  globals.css         # page renders <BrowserOnlyEditor/> in <Suspense> (client-only)
    examples/   page.tsx  no-css/page.tsx  single-file/page.tsx  # the export fixture pages, each in an iframe (issues #3, #24)
  core/
    model/
      types.ts        # Document, Node, ShapeNode, GroupNode, Style, Transform
      ids.ts          # newNodeId, newProjectId, isCssSafeId
      defaults.ts     # createDocument, defaultStyle, defaultTiming
      tree.ts         # pure doc ops: add, remove, reorder, group, ungroup, reparent, duplicate, copy, paste
      align.ts        # align and distribute by visual bounds
      selectors.ts    # children, ancestors, world matrix, flatten
      validate.ts     # assertDocument invariants (used in tests)
    geometry/
      vec.ts  matrix.ts  bbox.ts  snap.ts  handles.ts   # resize/rotate math
    shapes/
      types.ts        # ShapeDefinition interface
      registry.ts     # getShape, allShapes, toolEntries
      index.ts        # THE list of built-in shapes (one line each)
      rect.ts circle.ts ellipse.ts triangle.ts line.ts polygon.ts star.ts cylinder.ts path.ts
    animation/
      types.ts        # AnimProp, Track, Keyframe, AnimationTiming, Easing
      easing.ts       # named easings, cubic-bezier (de)serialization
      tracks.ts       # add/move/remove keyframe, sort, clamp, value-at-time (inspector only)
      presets/
        index.ts  spin.ts pulse.ts bounce.ts fade.ts slide.ts drawOn.ts shake.ts
    export/
      ir.ts           # SvgNode, ExportIR types
      build-ir.ts     # Document -> ExportIR (the single lowering step)
      css.ts          # ExportIR -> CSS string
      serialize-svg.ts# ExportIR -> SVG string
      fixtures.ts     # named example documents (snapshots, examples)
      fixture-pages.ts# the examples pages, for export:fixtures and /examples
      names.ts        # primo-<projectId>-<nodeId>[-<prop>]
      format.ts       # number rounding (3 dp), escaping, indentation
      emitters/
        types.ts      # Emitter, ExportFile, ExportOptions
        svg-css.ts    # P0
        index.ts      # registry (P1: react.ts registers here)
    persistence/
      schema.ts       # zod schemas (geometry schemas pulled from the shape registry)
      migrate.ts      # version chain v1 -> vN
      project-file.ts # serializeProject / parseProject -> Result<Document>
  store/
    document-store.ts # zustand + zundo: { doc }, apply(recipe), gestures, undo/redo
    ui-store.ts       # selection, tool, zoom, draft, mode (edit | preview), grid display, clipboard — not undoable
    playback-store.ts # time, playing, loop
    editor-stores.ts  # createEditorStores(): one set of stores per editor (tests make their own)
    react.tsx         # EditorStoresProvider + useDocument / useUi / usePlayback hooks
    storage.ts        # localStorage adapter, read once to move the old single project in
    project-db.ts     # ProjectBackend: IndexedDB (projects + index + meta stores) and in-memory
    project-library.ts # startLibrary (migrate, reopen last), open/new/duplicate/rename/delete, thumbnails
    autosave.ts       # subscribe -> debounce 500 ms -> save
  editor/
    tools/ types.ts context.ts select.ts draw.ts pen.ts index.ts
    pointer.ts        # client -> artboard coordinates
    keymap.ts         # shortcut table
    commands.ts       # runAction: shortcuts and toolbar buttons share one implementation
    clipboard.ts      # copy / cut / paste through the browser's clipboard events
  components/
    BrowserOnlyEditor.tsx  Editor.tsx
    canvas/   Canvas.tsx SceneView.tsx SvgNodeView.tsx overlays.tsx (grid, hit, selection, draft, handles) PathOverlays.tsx (pen, point editing)
    panels/   Toolbar.tsx LayersPanel.tsx Inspector.tsx AlignSection.tsx ArtboardSettings.tsx fields.tsx ProjectMenu.tsx ExportDialog.tsx
    timeline/ Timeline.tsx TrackRow.tsx KeyframeMarker.tsx TimingForm.tsx EasingEditor.tsx PresetMenu.tsx Transport.tsx
    preview/  useAnimationClock.ts
scripts/
  export-fixtures.ts  # writes examples/*.svg|.css|.html and examples/single-file/*.svg from test fixtures (repo samples; /examples shows the same pages)
docs/
  IMPLEMENTATION_PLAN.md  ADDING_A_SHAPE.md (M9)
```

---

## 4. Data model (`core/model/types.ts`, `core/animation/types.ts`)

```ts
type NodeId = string; // nanoid(8), [a-z0-9]

interface Document {
  version: 1;
  projectId: string; // nanoid(6), stable across exports
  name: string;
  artboard: { width: number; height: number; background: string | null };
  grid: { size: number; snap: boolean };
  root: NodeId[]; // bottom -> top (last paints on top)
  nodes: Record<NodeId, Node>;
}

type Node = ShapeNode | GroupNode;

interface NodeBase {
  id: NodeId;
  name: string;
  parent: NodeId | null;
  visible: boolean;
  locked: boolean;
  transform: Transform; // STATIC pose, never animated
  animation: Animation; // tracks: [] => not animated
}
interface Transform {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

interface ShapeNode extends NodeBase {
  kind: "shape";
  shape: string; // registry key: 'rect' | 'star' | 'path' ...
  geometry: unknown; // validated by the shape's zod schema
  style: Style;
}
interface GroupNode extends NodeBase {
  kind: "group";
  children: NodeId[];
} // bottom -> top

interface Style {
  fill: Paint; // a color or a gradient
  stroke: Paint; // likewise (decision 22)
  strokeWidth: number;
  opacity: number;
} // 'none' allowed

type AnimProp = "translate" | "rotate" | "scale" | "opacity" | "fill" | "stroke" | "draw";
interface Animation {
  timing: AnimationTiming;
  tracks: Track[];
} // max one track per prop
interface Track {
  prop: AnimProp;
  keyframes: Keyframe[];
} // sorted by offset
interface Keyframe {
  id: string;
  offset: number /*0..1*/;
  value: KeyValue;
  easing?: Easing;
}
type KeyValue = number | string | { x: number; y: number } | { color: string; opacity: number }[]; // per-prop meaning below

interface AnimationTiming {
  duration: number;
  delay: number; // ms
  easing: Easing; // default for segments without their own
  iterations: number | "infinite";
  direction: "normal" | "reverse" | "alternate" | "alternate-reverse";
  fillMode: "none" | "forwards" | "backwards" | "both";
}
type Easing =
  | { kind: "named"; name: "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out" }
  | { kind: "bezier"; p: [number, number, number, number] };
```

Key conventions:

- **Geometry is local and centered on (0,0).** `transform.x/y` is the node's center in parent space. Rotation and scale therefore
  pivot on the center with no extra origin bookkeeping. Pen paths are re-centered when they are created or edited.
- **Animated values are offsets from the static pose.** translate is `{x,y}` in px, rotate is in degrees, scale is `{x,y}` factors,
  opacity is a multiplier from 0 to 1, fill and stroke are colors (or, for a gradient, one `{color, opacity}` per stop, in stop
  order), draw is the fraction of the stroke revealed from 0 to 1.
- **Keyframe offsets are normalized,** so changing the duration rescales the animation automatically.
- Rounded rectangle is the `rect` shape with `rx > 0`. The registry exposes it as its own tool entry.
- Groups can animate translate, rotate, scale and opacity. Fill, stroke and draw are hidden in the UI for groups.

### 4.1 Shape definition (`core/shapes/types.ts`)

```ts
interface ShapeDefinition<G> {
  type: string;
  label: string;
  icon: string; // icon = inline SVG path for the toolbar
  schema: ZodType<G>;
  tools?: { id: string; label: string; defaults?: Partial<G> }[]; // e.g. rect -> Rectangle, Rounded rectangle
  fromDrag(w: number, h: number, mods: { shift: boolean }): G; // size from the drag box (centered)
  bounds(g: G): Rect; // local, centered
  resize(g: G, w: number, h: number): G; // geometry resize keeps strokes crisp
  toElement(g: G): { tag: string; attrs: Record<string, string | number> };
  supportsDraw: boolean;
  params?: ParamField[]; // inspector fields (sides, innerRatio, rx, capHeight...)
  vertices?: { get(g: G): Vec2[]; set(g: G, i: number, p: Vec2): G; insert?; remove? }; // path only
}
```

Adding a shape means one new file in `core/shapes/` and one line in `core/shapes/index.ts`. The toolbar, drawing,
resizing, inspector, export and persistence all read from the registry. A table-driven test runs every registered
shape through the same contract checks.

---

## 5. Editor behavior

### 5.1 State

- `document-store`: `{ doc }` plus actions that call pure `core/model/tree.ts` functions inside immer.
  `zundo` with `partialize: s => ({ doc: s.doc })` and `limit: 100`.
- **Gesture coalescing:** `beginGesture()` pauses history at pointerdown and `endGesture()` resumes it and commits
  one entry at pointerup. A drag is one undo step. Slider and color inputs work the same way, on focus and blur or pointerdown and pointerup.
- `ui-store` (not undoable): selection, active tool, zoom, pan, draft shape or pen points, `mode: 'edit' | 'preview'`,
  and the selected keyframe. After undo or redo, any selected ids that no longer exist are removed from the selection.
- `playback-store`: `time` (ms), `playing`, `loop`. It is a separate store, so the playhead can tick at frame rate without re-rendering panels.

### 5.2 Canvas and tools

- One `<svg viewBox="0 0 W H">` holds **SceneView**, which renders the export tree, plus sibling overlay layers for the grid, selection,
  handles and pen guides. Overlays are drawn in screen-constant units and are never part of the export.
- Pointer coordinates are converted with `getScreenCTM().inverse()`. `setPointerCapture` is used for drags.
  Snap applies when it is on; Alt disables it temporarily.
- Tools are plain objects (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onKey`, `cancel`) that receive a `ToolContext`.
  They can be tested with synthetic events and no DOM.
  - **select:** click to select. A click inside a group selects the group; double-click enters it.
    Shift-click adds to the selection, dragging on empty canvas draws a marquee, and dragging a shape moves it.
    The 8 resize handles plus a rotate knob work on single selections; Shift keeps the aspect ratio and rotation snaps to 15°.
    Multi-selection supports moving only.
  - **draw (generic):** drag a box, then `def.fromDrag`, then add the shape. Shift draws a square or circle. The tool then returns to select.
  - **pen:** click adds a point. Clicking the first point or pressing Enter closes the path; double-click finishes it open.
    Esc cancels. Double-clicking a path with the select tool enters vertex mode: drag to move a vertex, click an edge to add one,
    Delete to remove one.
- **Hit testing uses the DOM.** The preview renderer adds `data-node-id` and resolves clicks with `target.closest(...)`.
  Lines get an invisible wide hit stroke. The marquee uses pure bounding-box math from `core/geometry`.
- **Edit mode vs. preview mode.** In edit mode an app-only rule (`[data-mode=edit] * { animation: none !important }`)
  shows the static pose, so handles always match what you see. Play or scrub switches to preview mode, which hides the handles.
  Any pointer down on the canvas, or switching tools, returns to edit mode.
- Shortcuts: V (select), R, O, L, P (pen), Delete or Backspace, Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z or Ctrl/Cmd+Y,
  Ctrl/Cmd+A (select all), Esc, Ctrl/Cmd+= / − / 0 (zoom in, out, fit), Ctrl/Cmd+G, Shift+Ctrl/Cmd+G, Ctrl/Cmd+D,
  arrow keys to nudge (Shift for ×10), `]` and `[` to move a layer up or down, Space to play or pause (on key-up;
  held, Space pans), Shift+2 to zoom to the selection, Ctrl/Cmd + wheel or pinch to zoom around the pointer.
  Shortcuts are ignored while typing in a text or number field.

### 5.3 Layers

- The Layers panel shows the tree top-down, with the topmost layer listed first. It has visibility, lock, rename (double-click),
  up/down buttons, and HTML5 drag-and-drop for reordering and reparenting.
- **Group:** the new group is centered on the union of the selection's bounding boxes. Children keep their world pose; their transforms
  are re-expressed relative to the group. The group takes the z-position of the topmost selected node.
- **Ungroup:** each child's transform is composed with the group's. Non-uniform scale combined with rotation cannot be represented
  without skew, so it is approximated and documented. Group animations are dropped on ungroup after a confirm prompt.

---

## 6. Export pipeline (preview = export)

### 6.1 Lowering

`buildIR(doc, opts)` is the **only** code that walks the document for output. It produces:

```ts
interface ExportIR {
  projectId: string;
  width: number;
  height: number;
  background: string | null;
  root: SvgNode[];
  animations: IRAnimation[];
}
interface SvgNode {
  tag: string;
  attrs: Record<string, string | number>;
  children: SvgNode[];
  nodeId?: string;
}
interface IRAnimation {
  className: string;
  timing: AnimationTiming;
  tracks: { prop: AnimProp; name: string; stops: IRStop[] }[];
}
```

### 6.2 Element structure

Every node uses the same predictable structure:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" class="primo-k3x9qa">
  <!-- shape -->
  <g transform="translate(120 80)">                               <!-- position, never animated -->
    <rect class="primo-k3x9qa-a1b2c3d4" transform="rotate(15)"     <!-- resting rotation/scale -->
          x="-40" y="-25" width="80" height="50"
          fill="#4f46e5" stroke="#111827" stroke-width="2" pathLength="1"/>
  </g>
  <!-- group -->
  <g transform="translate(200 150)">
    <g class="primo-k3x9qa-e5f6g7h8"> …children… </g>                <!-- animated group wrapper -->
  </g>
</svg>
```

- The outer `<g>` holds only the position. The resting rotation and scale are a `transform` attribute on the inner
  element (identity parts omitted), next to the animation class: the shape element itself, or an inner `<g>` for groups.
  CSS applies the individual `translate`/`rotate`/`scale` properties after an element's own `transform`, about
  `transform-box: view-box; transform-origin: 0 0` (the local origin, which is the node's center). So animated motion
  is in screen orientation, pivots on the center, and doesn't shear a stretched shape (decision 9). CSS animations override presentation attributes, so animated fill and stroke
  work directly on the shape. Classes are only emitted for animated nodes. `pathLength="1"` is only emitted when the node has a draw track.
- Static style stays in presentation attributes, so the `.svg` renders correctly even without the CSS.

### 6.3 CSS

```css
.primo-k3x9qa-a1b2c3d4 {
  transform-box: fill-box;
  transform-origin: center;
  stroke-dasharray: 1; /* only with a draw track */
  animation-name: primo-k3x9qa-a1b2c3d4-rotate, primo-k3x9qa-a1b2c3d4-opacity;
  animation-duration: 1200ms;
  animation-delay: 0ms;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
  animation-direction: normal;
  animation-fill-mode: both;
}
@keyframes primo-k3x9qa-a1b2c3d4-rotate {
  0% {
    rotate: 0deg;
  }
  100% {
    rotate: 360deg;
  }
}
@keyframes primo-k3x9qa-a1b2c3d4-opacity {
  0% {
    opacity: 0;
    animation-timing-function: ease-out;
  }
  100% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .primo-k3x9qa-a1b2c3d4,
  .primo-k3x9qa-e5f6g7h8 {
    animation: none;
  }
}
```

- **One `@keyframes` per track** (property), combined with comma-separated `animation-name` values that all share the node's timing.
  Tracks never need merging, and a keyframe's easing applies exactly to its own property's segment.
- Transforms use the **individual properties** `translate`, `rotate` and `scale`, which are supported in all current evergreen browsers.
  They compose with each other in a fixed order without conflicting.
- Draw maps to `stroke-dashoffset: 1 - value`. The resting state (no animation, or reduced motion) is offset 0, which is fully drawn.
  An epsilon is used for the hidden state to avoid a round-cap dot.
- Opacity keyframes are multiplied by the node's static opacity, so the resting state equals the static style.
- Numbers are rounded to 3 decimal places and output order is deterministic, which gives stable diffs and stable snapshots.
- **Reduced motion:** with `animation: none`, every element shows its static pose, which is a sensible still frame.

### 6.4 Emitters

```ts
interface ExportOptions {
  reducedMotion: boolean;
  fileBase: string;
}
interface ExportFile {
  name: string;
  mime: string;
  content: string;
}
interface Emitter {
  id: string;
  label: string;
  emit(ir: ExportIR, opts: ExportOptions): ExportFile[];
}
```

- **`svg-css` (P0):** returns `[name.svg, name.css]`.
- **`react` (P1):** one new file, `emitters/react.ts`, registered in `emitters/index.ts`. It walks the same `SvgNode` tree,
  maps attributes (`class` to `className`, `stroke-width` to `strokeWidth`, and so on), and imports or inlines the same CSS from `css.ts`.
  The model, IR and CSS generator need no changes, and the Export dialog lists it automatically.

### 6.5 Preview and scrubbing

- `SceneView` renders `buildIR(doc)` through `SvgNodeView`, a small IR-to-React renderer that adds `data-node-id`,
  and injects `<style>{css(ir, { reducedMotion: false })}</style>`. This is the same IR and the same CSS that get exported.
  A test checks that `SvgNodeView`'s rendered markup equals `serializeSvg` for every fixture.
- `useAnimationClock` uses the Web Animations API: `svgEl.getAnimations({ subtree: true })`.
  - Scrub: `anim.pause()` and then `anim.currentTime = t`. This is exact, including delay, iterations, direction and fill-mode.
  - Play: `anim.play()`, with the playhead read back from an animation's `currentTime` in a rAF loop.
  - When the CSS string changes, the browser restarts its animations, so the clock re-syncs to the stored `time`.
  - Fallback if WAAPI misbehaves: a paused play-state plus a negative `animation-delay` override, which is app-only.
- Timeline length is computed automatically as the maximum of `delay + duration × iterations`, counting infinite as two cycles.
  The user can override it, and a loop toggle is available.

---

## 7. Persistence

- File envelope: `{ "format": "primo-project", "version": 6, "document": { ... } }` (version 2 since M8, see decision 14; 3 with
  gradients; 4 with scale per axis, see decision 18; 5 with text, see decision 21; 6 with gradient strokes, see decision 22).
- `parseProject(text)` runs JSON.parse, then `migrate` (a chain of pure `vN -> vN+1` functions), then zod validation, and returns
  `Result<Document, ProjectError>`. A newer version is rejected with "made with a newer version". Every id is checked with `isCssSafeId`, so imported ids
  cannot inject CSS or markup.
- Projects live in IndexedDB (database `primo`): one record per project (its project file text) and a summary (name, modified, thumbnail) in an
  index store, written in one transaction, keyed by a record id that is not the `projectId` (an import may share one). A `meta` store names the last
  project. Autosave is debounced 500 ms and flushed on `visibilitychange` and `pagehide` (with a synchronous `localStorage['primo:unsaved']` copy)
  and before switching projects, which waits for the save and doesn't switch if it fails. Quota and private-mode errors are caught, and a
  non-blocking warning is shown; without IndexedDB, projects are kept in memory for the visit (only if opening the database fails: a failure
  reading it starts a new project in it, with the warning). A project that can't be parsed is never opened,
  so it is never overwritten. The single project of earlier versions (`localStorage['primo:project']`) is moved in on first start (decision 19).
- New and Import add a project; nothing replaces another. "Import as copy" and Duplicate give a new `projectId`. Export downloads `<name>.primo.json`.
- Hydration: `BrowserOnlyEditor` calls `use(browser())` (React 19.3) inside the page's `<Suspense>`, so the editor never prerenders, then waits for the project library before its first render. (`next/dynamic` with `ssr: false` is only needed for modules that touch `window` at import time.)
- Undo history is not persisted.

---

## 8. Testing strategy (Vitest)

| Area                      | What is tested                                                                                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/shapes`             | Table-driven over the registry: `fromDrag`, `bounds`, `resize`, `toElement`, schema round-trip. Snapshots of star, polygon and cylinder path data.                                                                                                                                             |
| `core/model/tree`         | add, remove (cascading), reorder, group and ungroup preserve world pose and z-order, duplicate gives new ids. `assertDocument` invariants after random op sequences.                                                                                                                           |
| `core/geometry`           | Matrix compose and invert, resize handle math (with Shift), rotation snapping, grid snap.                                                                                                                                                                                                      |
| `core/animation`          | Keyframe sort and clamp, presets produce valid sorted tracks, easing serialization.                                                                                                                                                                                                            |
| `core/export`             | **File snapshots** (`toMatchFileSnapshot`) of `.svg` and `.css` for fixtures: static shape, every preset, group animation, draw-on, reduced motion. Also checks that all names are prefixed, keyframe names are unique, output is deterministic, hostile ids are rejected, and escaping works. |
| `core/persistence`        | Round-trip, the migration chain with v1 fixtures kept forever, rejection of garbage and future versions.                                                                                                                                                                                       |
| `store`                   | Gesture produces one undo entry, undo and redo work, the selection is pruned. Autosave with a fake StorageAdapter, including the quota error.                                                                                                                                                  |
| `editor/tools`            | Scripted pointer sequences with a fake ToolContext: draw a rectangle (with Shift), pen close on the first point, select-move-resize.                                                                                                                                                           |
| components (jsdom, a few) | SvgNodeView markup equals the serializer, LayersPanel reorder, ExportDialog lists emitters and toggles reduced motion.                                                                                                                                                                         |

`pnpm export:fixtures` writes `examples/*.svg|css|html` from the fixtures for **manual cross-browser checks** in Chrome, Firefox
and Safari; the app shows the same pages at `/examples`. These are the main remaining risks (see §10), and the examples also serve as samples in the repo.

Scripts: `dev`, `build`, `test`, `test:watch`, `typecheck` (runs `next typegen` first), `lint`, `export:fixtures`.

---

## 9. Milestones

Each milestone is tracked as a GitHub milestone at
[kylepclarkson/Primo/milestones](https://github.com/kylepclarkson/Primo/milestones). The text below is the source of
truth, and the GitHub milestone descriptions are generated from it.

### Definition of done (applies to every milestone)

- `pnpm check` (typecheck, lint, tests), `pnpm build` and `pnpm format:check` all pass.
- New `src/core` code has unit tests. Any snapshot change has been reviewed and is intentional, not just regenerated.
- `pnpm dev` loads with no errors in the browser console.
- Any change from this plan is written into the relevant section, plus the decisions log (§11).
- The work reaches `main` via a pull request linked to the milestone.

### M1: Scaffold

**Scope:** Next.js 16 app in `svg_tool_ws` (TypeScript, Tailwind v4, App Router, `src/`, pnpm) with static export;
Vitest and Testing Library; the ESLint rule that keeps `src/core` pure; Prettier; README; MIT license; the editor layout shell.

**Completion criteria**

- [x] `pnpm build` produces a static site in `out/` (`output: 'export'`, with `cacheComponents` and `partialPrefetching` off).
- [x] Vitest runs in Node by default, and component tests opt into jsdom per file.
- [x] ESLint rejects React/Next imports, DOM globals and outer-layer imports inside `src/core`.
- [x] Prettier, `.nvmrc` (Node 24), README quick start and LICENSE are in place.
- [x] The editor shell has been checked by eye in a browser.

**Automated tests**

- `src/core/brand.test.ts`: the class prefix is a valid CSS identifier start, and the storage key and file format are derived from it.
- `src/components/Editor.test.tsx` (jsdom): all five regions render (toolbar, layers, canvas, inspector, timeline).
- Purity rule probe: a throwaway file in `src/core` that imports React and uses `window` and `localStorage` must fail lint.

**Manual testing**

- `pnpm dev`: the shell shows all five regions in both light and dark OS themes, with no console errors.
- `pnpm build`, then serve `out/` with any static server (for example `python3 -m http.server -d out`): the same shell loads.

### M2: Core model and shapes

**Scope:** `core/model` (types, ids, defaults, tree ops, selectors, `validate.ts`), `core/geometry` (vec, matrix,
bbox, snap, handle math), and the shape registry with `rect` (plus a rounded-rectangle tool), `circle`, `ellipse`,
`triangle`, `line`, `polygon`, `star`, `cylinder` and `path`, each with a zod geometry schema. Dependencies added:
`zod`, `nanoid`, `immer` (used by the pure tree operations), `@vitest/coverage-v8`.

**Completion criteria**

- [x] Every built-in shape is registered by one line in `core/shapes/index.ts`. The registry exposes tool entries,
      including "Rounded rectangle" as `rect` with `rx > 0`.
- [x] Shape geometry is centered on (0,0), so `bounds()` of an `fromDrag(w, h)` result is a `w × h` box centered on the
      origin. Fixed-aspect shapes (the circle) fit inside the box instead: `min(w, h)` on both sides. Drawing tools
      should place new shapes using `bounds()`, not the drag box.
- [x] Tree operations (add, remove with cascade, reorder, group, ungroup, reparent, duplicate) are pure and never mutate their input.
- [x] Group and ungroup preserve each node's world pose (to within 1e-6) and z-order. The new group takes the topmost selected node's z-position.
- [x] Node and project ids use only `[a-z0-9]`, and `isCssSafeId` rejects everything else.
- [x] `src/core` has no React, Next or DOM usage, and lint passes.

**Automated tests**

- **Registry contract, run for every registered shape:** `fromDrag` gives the right bounds; `resize` gives the requested
  bounds; `toElement` returns a known SVG tag with finite numeric attributes; the zod schema round-trips valid geometry
  and rejects invalid geometry; `supportsDraw` is declared. A newly added shape gets these tests automatically.
- **Path-data snapshots:** triangle, polygon (3, 5 and 8 sides), star (5 and 7 points, several inner ratios), cylinder.
- **Tree operations:** a unit test per operation. A seeded random sequence of 200 operations is applied, and `assertDocument`
  must hold after each step, against deep-frozen inputs so any mutation throws.
- **Geometry:** matrix composition and inverse return the identity; bounding box of a rotated, scaled shape; grid snap; resize
  handle math for each handle, with and without Shift (keep aspect ratio); rotation snapping to 15°.
- **Coverage:** at least 90% of lines in `core/model`, `core/geometry` and `core/shapes`.

**Manual testing:** none, since there is no UI yet. Shapes are checked by eye in M3's browser examples.

### M3: Export engine (test-first)

**Scope:** `core/export` (`build-ir`, `names`, `format`, `css`, `serialize-svg`, emitter registry, `svg-css`
emitter), `core/animation` (types, easing serialization, track helpers, presets: spin, pulse, bounce, fade, slide,
draw-on, shake, and later squash), and a `pnpm export:fixtures` script that writes `examples/` (`.svg` + `.css` files plus an `index.html`
that inlines each SVG and links its CSS).

**Completion criteria**

- [x] `buildIR` is the only code that walks the document for output. Emitters see only the IR.
- [x] Output structure matches §6.2: the position is on the outer `<g transform>`, the resting rotation/scale on the inner element; classes are added only to animated nodes
      (on the shape element itself, or on an inner `<g>` for groups); `pathLength="1"` only with a draw track.
- [x] Every class and `@keyframes` name starts with `primo-<projectId>-`. Each track has its own `@keyframes`, and
      transforms use the individual `translate`, `rotate` and `scale` properties.
- [x] Draw-on is fully drawn at rest, with no leftover round-cap dot when hidden.
- [x] The `prefers-reduced-motion` block is on by default and can be switched off with an emitter option.
- [x] Output is deterministic, with numbers rounded to 3 decimal places.
- [x] Presets are pure functions that return valid, sorted tracks and timing.
- [x] **Cross-browser gate passed (see Manual testing),** or a fallback has been adopted and recorded in §11.
      Passed in Chrome, Firefox and Safari with no fallback (decision 9).

**Automated tests**

- **File snapshots** (`toMatchFileSnapshot`) of `.svg` and `.css` for these fixtures: a static shape of every kind; every
  preset; several tracks with per-keyframe easings; a group animation; nested animated groups; draw-on on every shape kind;
  reduced motion on and off; hidden nodes left out; z-order.
- **Invariants:** every class and keyframe name has the project prefix; keyframe names are unique; emitting twice gives
  identical output; two projects never share a class name.
- **Security:** node names such as `</svg><script>` are escaped; ids that aren't CSS-safe are rejected.
- **Validity (jsdom):** every fixture SVG parses as XML with no `parsererror`, and every CSS file parses into the expected number of rules.
- **Easing:** named and bezier easings round-trip, and bezier x values are clamped to [0, 1].

**Manual testing (the gate for the rendering strategy)**

Open `examples/index.html` (or, with `pnpm dev` running, http://localhost:3000/examples) in current Chrome, Firefox and Safari (or WebKit through GNOME Web or Playwright's WebKit if
no Mac is available). Record the results as a browser matrix in the pull request. Check:

- Every example animates.
- Rotation and scaling pivot on the shape's center, including for shapes that are moved, rotated or scaled at rest.
- Draw-on reveals the full stroke and leaves no dot when hidden.
- With the CSS file removed, each SVG still shows its correct resting frame.
- With the OS "reduce motion" setting on, every animation stops at its resting pose.
- Two exported projects on one page don't affect each other.

### M4: Editor shell

**Scope:** stores (`zustand` + `zundo` + `immer`): the document store with gesture coalescing, the UI store, and a
playback store stub; Canvas, SceneView and SvgNodeView; select (click, Shift-click, move) and draw tools; a Toolbar built
from the registry; Inspector (style and shape parameters); ArtboardSettings (size, background, grid size, snap); grid
overlay; zoom (fit, in, out); keymap; undo and redo; the edit-mode rule that turns animations off.

**Completion criteria**

- [x] Every primitive tool draws its shape. Shift constrains to square or circle, snap works, and Alt temporarily disables snap.
- [x] Click, Shift-click and drag-to-move work for single and multiple selections.
- [x] Fill, stroke, stroke width, opacity and each shape's own parameters can be edited in the Inspector.
- [x] Each drag or slider gesture is exactly one undo step. Undo and redo work from the buttons and from the keyboard, and
      selection, tool and zoom changes never enter the history.
- [x] After undo, the selection no longer contains deleted nodes.
- [x] Resizing the artboard changes the exported `viewBox`.
- [x] Pointer positions stay accurate at every zoom level and window size.
- [x] SceneView's markup is identical to `serializeSvg` output.

**Automated tests**

- **Store:** one gesture produces exactly one history entry; undo and redo; UI state is not in the history; selection pruning.
- **Tools, with a fake ToolContext:** drag to draw a rectangle; Shift for a square; snapped and unsnapped points; click to select;
  Shift-click to add to the selection; click on empty canvas to deselect; drag to move.
- **Parity (jsdom):** SvgNodeView markup equals `serializeSvg` for every M3 fixture.
- **Components:** Inspector edits dispatch the right actions; Toolbar lists every registry tool.
- **Keymap:** each shortcut maps to the expected action.

**Manual testing**

- Draw every shape, restyle each one, then undo back to an empty artboard and redo everything.
- At 50%, 100% and 200% zoom, shapes land exactly where you click, both with and without snap.
- Resize the browser window mid-drag; the drag still behaves correctly.

### M5: Transform handles, layers, groups

**Scope:** resize and rotate handles, marquee selection, LayersPanel (layers listed top first, rename, visibility,
lock, up and down buttons, drag-and-drop to reorder and reparent), group, ungroup and duplicate, and the matching shortcuts.

**Completion criteria**

- [x] A single selection shows 8 resize handles and a rotate knob, the same size on screen at every zoom.
      Shift keeps the aspect ratio when resizing and snaps rotation to 15°.
- [x] Resizing a shape changes its geometry, not its scale, so stroke width stays the same. Groups resize by scale and paths by moving their points.
- [x] Resizing a rotated shape keeps the opposite edge or corner anchored.
- [x] Marquee selection selects every node whose bounds intersect the box.
- [x] Layer order is identical on the canvas, in the LayersPanel and in the export.
- [x] Locked nodes can't be selected on the canvas, and hidden nodes are left out of the export.
- [x] Group (Ctrl/Cmd+G) and ungroup (Shift+Ctrl/Cmd+G) keep every node's world pose. Ungrouping a group that has
      animations asks for confirmation before dropping them.
- [x] Duplicate (Ctrl/Cmd+D) creates new ids with a small offset.

**Automated tests**

- **Handle math:** resizing from every handle on a rotated shape; resizing groups and paths.
- **World pose:** group and ungroup on rotated and scaled groups nested three levels deep.
- **Components:** LayersPanel reorder and reparent dispatch the right actions; rename; the visibility and lock toggles.
- **Tools:** a locked node can't be selected; the marquee selects the right nodes.
- **Export:** a snapshot reflects a reorder; hidden nodes are left out.

**Manual testing**

- Resize a rotated rectangle from all 8 handles; rotate with and without Shift.
- Build a three-level nested group, then move, rotate and resize it as one unit.
- Drag layers into and out of groups; overlapping shapes repaint in the new order.
- Ungroup a rotated group; its children don't move.

### M6: Persistence

**Scope:** zod project schema (geometry schemas come from the shape registry), file envelope, migration chain,
`parseProject` returning a `Result`, StorageAdapter, autosave and hydration, ProjectMenu (New, Import, Import as copy,
Export JSON).

**Completion criteria**

- [x] Autosave debounces at 500 ms and flushes on `visibilitychange`. A reload restores the project.
- [x] Unreadable stored data is kept as it is, a fresh project starts, and the user is told (since #28: per project, in IndexedDB).
- [x] A full storage quota shows a warning without blocking editing.
- [x] Imports from a newer version, imports with ids that aren't CSS-safe, and invalid geometry are rejected with a readable message.
- [x] New and Import ask before replacing the current project. Import as copy assigns a new `projectId`.
- [x] Export downloads a `<name>.primo.json` file.

**Automated tests**

- **Round-trip:** fixture documents covering every shape, nested groups and every animated property.
- **Migrations:** `fixtures/project.v1.json` is kept permanently and must always load.
- **Rejection cases:** invalid JSON, wrong `format`, a future version, an unknown shape type, an unsafe id, bad geometry.
- **Autosave with a fake StorageAdapter:** debounce, flush, the quota error, corrupt-data backup.
- **Component (jsdom):** the ProjectMenu import flow with a `File`; Import as copy changes the `projectId`.

**Manual testing**

- Draw something, then reload; it's restored.
- Export the JSON and import it in a private window; the result is identical, and exported CSS class names are unchanged.
- Import as copy; exported class names now use the new project id.
- Corrupt `primo:project` by hand in DevTools and reload; the app recovers and the backup key exists.
- Two open tabs: last write wins. Note this behaviour in the README.

### M7: Animation

**Scope:** Timeline (a track row per property, keyframe markers, playhead), keyframe value editor, TimingForm,
EasingEditor (named easings and a cubic-bezier curve with two handles; per-keyframe override), PresetMenu, Transport
(play, pause, loop, scrub; timeline length automatic with an override), `useAnimationClock` (Web Animations API), and
switching between edit and preview mode.

**Completion criteria**

- [x] A keyframe can be added at the playhead with the property's current value, and edited, dragged (one undo step) and deleted.
- [x] Every timing field (duration, delay, iterations, direction, fill-mode, easing) is reflected in the export.
- [x] Every preset can be applied to shapes. For groups, only transform and opacity presets and tracks are offered.
- [x] Play, pause, loop and scrub use the browser's real CSS animations: pause, then set `currentTime`.
- [x] Changing the animation while it's playing restarts the browser's animations; the clock re-syncs to the stored playhead time without jumping.
- [x] Edit mode shows the resting pose (a fade-in shape is visible while you edit), and Preview mode hides the handles.
      Space toggles play.

**Automated tests**

- **Track operations:** add, move and delete keyframes; offsets are clamped and kept sorted.
- **Commands:** `applyPreset` and undo; one undo entry per keyframe drag.
- **`useAnimationClock`, with fake `Animation` objects:** scrubbing pauses every animation and sets its `currentTime`;
  play resumes them; it re-syncs after the CSS changes.
- **Mode switching:** scrubbing enters preview mode; a pointer down on the canvas returns to edit mode.
- **Components:** TimingForm validation; EasingEditor clamps bezier x values to [0, 1]; PresetMenu filters options for groups.
- **Export:** snapshots of edited animations.

**Manual testing**

- For each preset: apply it, play it, and scrub to 25%, 50% and 75%. Compare against the exported example paused at the
  same time with DevTools' Animations panel; the frames must look identical.
- Try combinations of delay, finite iterations, `alternate` direction and each fill-mode.
- Change the duration while playing.
- Sanity check: 50 animated shapes play smoothly. There is no hard performance target in P0.

### M8: Pen tool and vertex editing

**Scope:** the pen tool and vertex editing for `path` shapes.

Design the `path` geometry to support cubic Bézier segments, several subpaths (separate pieces and holes) and a fill
rule from the start, even if the pen tool draws one straight-edged subpath at first. Combining shapes (issue #5, built
after M9) needs all three, and settling the format here means it changes once.

**Completion criteria**

- [x] Click to add points, with snap. Clicking the first point or pressing Enter closes the shape; double-click finishes
      it open; Esc cancels without changing the document or the history.
- [x] A closed shape needs at least 3 points and an open one at least 2.
- [x] Paths are re-centered on creation and edit without moving on screen.
- [x] Double-click a path to enter vertex mode: drag a vertex (one undo step), click an edge to insert a vertex, press Delete to
      remove one (minimum point counts are kept). This works on rotated and scaled paths and inside groups.
- [x] Custom shapes support every animated property, including draw-on, and export correctly.

**Automated tests**

- **Pen tool, scripted:** close on the first point, close with Enter, finish open, Esc cancels, too few points.
- **Path vertices:** insert, remove and set; re-centering keeps world positions.
- **Vertex editing:** on rotated, scaled and grouped paths, points map through the inverse matrix.
- **Export:** snapshots of open and closed paths with draw-on.

**Manual testing**

- Draw a custom polygon, rotate it, edit its vertices, and undo each edit.
- Animate it with draw-on, export it, and check the result in the M3 browsers.

### M9: Export UI and docs

**Scope:** ExportDialog; `docs/ADDING_A_SHAPE.md`; CONTRIBUTING; GitHub Actions CI; README P0 checklist.

**Completion criteria**

- [x] The ExportDialog lists the export formats from the registry, and has a reduced-motion toggle, a file-name field,
      a code preview of each file with a copy button, and a download for both files.
- [x] The dialog shows how to use the files: inline the SVG and link the CSS. It also explains that external CSS doesn't
      apply to an SVG loaded with `<img>` or `background-image`.
- [x] `docs/ADDING_A_SHAPE.md` is checked by following it from a clean clone to add a sample shape.
- [x] CONTRIBUTING covers setup, scripts, the `src/core` purity rule, the snapshot update policy and the PR checklist.
- [x] CI runs `pnpm install --frozen-lockfile`, `pnpm check` and `pnpm build` on pull requests and pushes to `main`. It is
      green on this SHA-256 repository, or any incompatibility is documented with a workaround.
- [ ] Every P0 feature in §1 works, and the README's manual checklist passes.

**Automated tests**

- **ExportDialog (jsdom):** lists the registered formats; the reduced-motion toggle changes the CSS; copy calls the clipboard API.
- **Extension point:** registering a fake second emitter makes it appear in the dialog with no other code changes. This proves the P1 React export can plug in.
- **CI:** green on a real pull request.

**Manual testing**

- The full P0 regression checklist from the README, in Chrome, Firefox and Safari (or WebKit).
- Paste the exported files into a plain HTML page and into a fresh React app; the animations work in both.
- Fresh clone with Node 24, `pnpm install`, `pnpm dev`: everything works.

---

## 10. Risks and mitigations

| Risk                                                                                                                              | Mitigation                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transform-box: fill-box` or the individual transform properties behave differently on SVG across browsers (Safari historically). | Gate on M3's manual browser check before any UI work. Fallback: a single composed `transform` animation per node, with tracks sampled in JS.               |
| Draw-on round-cap dot at full offset.                                                                                             | Epsilon offset; covered by an example fixture.                                                                                                             |
| An external `.css` doesn't apply to an SVG loaded via `<img src>` or `background-image`.                                          | The default format, Animated SVG (single file, issue #24), puts the CSS in a `<style>` inside the SVG. The dialog and README say SVG + CSS must be inline. |
| Ungroup when the group has non-uniform scale and rotation.                                                                        | Approximate it and document it; a dialog warns when group animations would be dropped.                                                                     |
| Changing the CSS restarts animations mid-preview.                                                                                 | Re-sync the clock from `playback-store` after each change.                                                                                                 |
| Scope: the pen tool and bezier editor are the largest UI pieces.                                                                  | Scheduled late (M7 and M8), so a usable build exists without them.                                                                                         |

---

## 11. Decisions log

1. **License:** MIT.
2. **Name:** Primo. The class prefix is `primo-`, used for storage keys (`primo:project`), the file format (`primo-project`, `*.primo.json`) and exported class names.
3. **Export:** separate `.svg` + `.css` only. The SVG is meant to be inlined.
4. **Client-only rendering (M1):** `use(browser())` inside `<Suspense>` instead of `next/dynamic` with `ssr: false`,
   following the Next.js 16.5 docs. `cacheComponents` and `partialPrefetching` are off because static export doesn't support them.
5. **Type names (M2):** `PrimoDocument` and `SceneNode` instead of `Document` and `Node`, to avoid shadowing the DOM types
   of the same name in UI code.
6. **Shape definitions (M2), refining §4.1:**
   - `fromDrag(dx, dy, mods)` takes the _signed_ drag vector, so a line keeps its direction. It is optional: the pen
     `path` has none and no toolbar tools.
   - Each definition also has `example()` (used by contract tests and previews) and `fixedAspect` (circle only).
   - Polygon and star store `width`/`height` and stretch their vertices to fill that box, so their bounds always match
     the drag box and the rotation pivot is the box center. Line stores `{dx, dy}`. Cylinder caps scale with its height.
7. **Tree operations (M2):** pure functions built on immer (`addNode`, `removeNodes`, `updateNode`, `moveNode`,
   `reorder`, `shiftZ`, `group`, `ungroup`, `duplicate`). They keep world poses exactly unless a group combines
   rotation with non-uniform scale, in which case the skew is dropped. Bounds of rotated curves use the corners of the
   local box, so they are conservative rather than tight.
8. **Review fixes on PR #1 (M2):**
   - Ungrouping a hidden or locked group passes `visible: false` / `locked: true` on to its children.
   - Groups can only animate translate, rotate, scale and opacity. `updateNode` and `validateDocument` enforce this.
   - `updateNode` ignores keys whose value is `undefined`.
   - Placing nodes in a group scaled to zero throws `TreeError`.
   - `defaultStyle` is now a function of the geometry, so an open path has no fill.
   - Vertex edits return `{ geometry, shift }` and keep path points centered. Callers apply the shift with
     `shiftOrigin(transform, shift)` so the shape doesn't move. M6's importer should re-center paths whose points
     aren't centered.

9. **Export structure (M3):** the outer `<g>` holds only `translate(x y)`; the inner element carries
   `rotate(r) scale(sx sy)` as an attribute plus the animation class. Plan §6.2 originally put the whole pose on the
   outer `<g>`, but then animated `rotate`/`scale` would act in the shape's unrotated frame before the resting pose,
   which shears stretched shapes and tilts animated translation. Other export details:
   - Every animated element gets `transform-box: view-box; transform-origin: 0 0`. Its local origin is the node's
     center, so this works the same for shapes and groups.
   - Draw-on uses `pathLength="1"`, `stroke-dasharray: 1 2`, and `stroke-dashoffset: (1 - progress) × 1.001`. The
     extra 0.001 hides the round-cap dot at progress 0. With no CSS the stroke is fully drawn.
   - Animated opacity is the keyframe value × the node's static opacity.
   - Colors must match a safe pattern (hex, rgb/hsl, named, `none`, `currentcolor`). Anything else is rejected, not
     escaped. The CSS header comment names only the project id, never the document name.
   - Cross-browser gate: pre-checked in headless Chromium 153 (`static-pose-plus-animation`, `preset-draw-on`), then
     passed in the manual check in Chrome, Firefox and Safari after PR #2 merged. No fallback was needed. (Had one failed,
     the fallback was a third wrapper `<g>` per animated node, which replaced the plan's original idea of one composed
     `transform` per node.)

10. **Editor shell (M4):**
    - **Stores** are made by `createEditorStores()` and passed through React context, not module singletons, so every test
      gets fresh ones. The document store takes pure recipes (`apply(doc => tree.op(doc, …))`) rather than one action per
      operation, so new `core` operations need no store changes.
    - **Gestures:** `beginGesture` saves the starting document and pauses history; `endGesture` resumes it and records that
      one starting state, if the document changed. `cancelGesture` restores it. Undo or redo mid-gesture commits it first.
      Inspector fields are gestures from focus to blur, and sliders from pointer down to up, so typing "120" is one step.
      A pointer down on the canvas blurs the focused field first, closing its step before the canvas starts its own.
    - **Selection pruning** lives in the UI store: it watches the document and drops ids that no longer exist, which covers
      undo, redo and delete alike.
    - **Draw tools:** a click without a drag adds a default-size shape (the shape's `example()`, plus the tool's defaults)
      centered on the click. Shift-click on a node toggles it in the selection. Esc cancels a drag in progress; otherwise
      it leaves a draw tool, then clears the selection.
    - **Locked or hidden nodes can't be selected on the canvas** (listed in M5's criteria; it fell out of M4's hit testing).
    - **Hit area for unfilled shapes:** an editor-only overlay above the scene gives each unfilled shape a 12px invisible
      stroke with the same `data-node-id`. Trade-off: within that band a line wins over a shape painted above it. Revisit if it
      gets in the way.
    - **Inspector extras:** X, Y and rotation for any single node, and width and height (one size field for fixed-aspect
      shapes) through the shape's `resize`, so stroke width is unaffected. Colors accept anything export accepts; invalid
      text is never applied. Artboard and grid settings go through `core/model/settings.ts` (`setArtboard`, `setGrid`).
    - **Grid** display is a UI setting (`showGrid`), separate from the document's snap setting, and the grid hides itself when
      its lines would be under 6px apart on screen.
    - **Parity test** compares element trees (tags, attributes, text) rather than raw strings, because React writes
      `<rect></rect>` where the serializer writes `<rect/>`. It includes values that need rounding.

11. **Transform handles, layers, groups (M5):**
    - **Resize and rotate** live in `core/model/transform-node.ts` (`resizeNode`, `rotateNode`). Both work about the center
      of the node's bounds, so groups whose children sit off the group's origin behave like shapes. Shapes resize through
      `ShapeDefinition.resize` (paths move their points); groups change their scale, so a rotated child inside a
      non-uniformly resized group is sheared, as in the export. Fixed-aspect shapes (circle) always keep their ratio.
    - **Modifiers while dragging a handle:** Shift keeps the aspect ratio (or snaps rotation to 15°), and Alt turns off
      snapping, as it does everywhere else. Resizing from the center (Alt in some editors) isn't offered, so that Alt means
      the same thing everywhere. The resize pointer snaps to the grid; rotation doesn't.
    - **Handles** are 8px squares and a knob 24px beyond the top edge, sized in screen pixels at every zoom. They carry
      `data-handle`, which the canvas passes to the select tool. They show only for a single, visible, unlocked selection
      in edit mode. The canvas `<svg>` no longer clips to the artboard, so handles and outlines stay usable when a shape
      reaches past it. The scene is still clipped by its own nested `<svg>`, and the line hit areas are clipped to match.
    - **Marquee** selects top-level nodes only (like a click), adds to the selection with Shift, and updates live while
      dragging. A press without a drag still clears the selection.
    - **Groups on the canvas:** double-click goes one level in (the node under the first press is used, because pointer
      capture retargets the double-click itself). A nested node selected that way, or in the Layers panel, stays selected
      when clicked, so it can be dragged on its own.
    - **Layers panel:** rows are top layer first. Click selects, and Shift, Ctrl or Cmd toggles. Locked nodes can be selected
      here (not on the canvas) so they can be unlocked or edited. Drop zones: a shape row's upper half places the dragged
      layer above, its lower half below. A group row's top quarter is above, its middle is inside (on top of its
      children), and its bottom quarter is below. For an expanded group the lower part is inside too, because the rows
      right under it are its children. Drops onto a node's own descendants, and drops that change nothing, are ignored.
      Header buttons run the same actions as the shortcuts. They don't take focus, so Delete and the arrows keep working.
    - **Shortcuts:** Ctrl/Cmd+G and Shift+Ctrl/Cmd+G (group, ungroup), Ctrl/Cmd+D (duplicate, +10/+10 in the parent's
      space), `]` and `[` (one layer up or down; selected neighbours move together, via `shiftZMany`). Ungrouping a group
      that has animation asks first (`window.confirm`, injectable through `runAction`'s `env` for tests).

12. **Persistence (M6):**
    - **Modules:** `core/persistence/schema.ts` (zod, with geometry checked by each shape's schema) and `project-file.ts`
      (`serializeProject`, `parseProject`, `migrate`, `withNewProjectId`, `projectFileName`), pure and tested in Node;
      `store/storage.ts` (`StorageAdapter`, `loadProject`) and `store/autosave.ts`.
    - **Validation is strict.** Unknown fields are rejected, every id (project, node, keyframe) must be CSS-safe, colors must
      pass the export's color check (keyframe values too: each must fit its property, e.g. `{x, y}` for translate and a
      number from 0 to 1 for opacity and draw), numbers must be finite and in range, and the structural checks of
      `validateDocument` run last. The one leniency: names longer than 200 characters are cut short, not rejected, and the
      editor never makes longer ones (duplicate's " copy" suffix is capped). Error messages give one readable line plus up to five `path: reason` details.
    - **Versions:** the envelope's `version` drives the migration chain (`MIGRATIONS[n]` upgrades n to n + 1; none yet).
      `fixtures/project.v1.json` was generated once and must never be regenerated; it covers every shape, nested groups,
      every animated property, a bezier easing, hidden and locked nodes and an empty group.
    - **Recovery:** unreadable stored data is copied to `primo:project:backup` (or `:2`, `:3`, … up to `:10`, so an earlier,
      different backup is never overwritten; the same data reuses its own slot), and only once that worked is a fresh
      project saved in its place, so the next reload is clean. If the backup can't be written, the old data is left in
      place and autosave is paused: the notice offers it as a download, and closing the notice resumes saving. The notice
      names the backup key in one line, without the validation details.
    - **Autosave** runs only when the document object changes, 500 ms after the last change, and flushes on
      `visibilitychange` (hidden) and `pagehide`. Failures are classified as "quota" or "unavailable" and reported only on
      change, so the warning appears once and clears when saving works again. Dismissing it hides it until the problem
      comes back.
    - **Replacing the project** (New, Import, Import as copy) asks first unless the current project is exactly a new, blank
      one (any layer, rename or setting change counts). A file is parsed before asking, so a bad file never prompts.
      Replacing resets undo history, the selection and the zoom, and closes notices about the old project.
    - **Project name** is edited in the toolbar (one undo step); a blank name becomes "Untitled". It names the exported
      files.
    - **Two tabs:** last write wins, documented in the README. Syncing tabs is out of scope.

13. **Animation editing (M7):**
    - **Where things live.** Pure sampling in `core/animation/sample.ts` (easing curves solved like the browser,
      `offsetAtTime` for delay, iterations and direction, `valueAt` with CSS's implicit 0% and 100% stops, and
      `timelineLength`). Commands in `editor/animation.ts`. The clock is plain code in `editor/animation-clock.ts`
      (tested with fake `Animation` objects); `useAnimationClock` only wires it to the canvas.
    - **The clock** drives the canvas's real CSS animations. Paused: `pause()`, then `currentTime = playhead`. Playing:
      `play()`, then the seek (in that order, so a finished animation isn't rewound to 0), and the playhead follows the
      wall clock (`performance.now()`), not one animation's `currentTime`, which stops when that animation ends. Any
      document change re-syncs after React commits, so editing while playing doesn't jump. At the end it loops or stops.
    - **A new keyframe holds the current value** at the playhead (computed with the same math as the browser, colors
      blended in sRGB with premultiplied alpha; `none` and `currentcolor` switch half-way, as CSS's discrete animation
      does), so adding one never changes the picture. On an existing keyframe it only selects it (of two at one spot,
      an instant jump, the later one), so a jump is never flattened. The playhead maps to an offset within the node's
      current iteration, following its delay and direction.
    - **Markers show the first iteration**, in its direction (mirrored for `reverse` and `alternate-reverse`), over a
      shaded span from delay to delay + duration; dragging maps the pointer to that iteration (clamped to 0–100%). Each
      drag is one undo step. The Inspector only takes delays of 0 or more: a negative delay would put keyframes before
      the timeline's start. (Files with one still load and export.)
    - **Timing and the selected keyframe are edited in the Inspector**, which has room for the easing curve; the
      timeline stays a compact row per property. Presets and timing are shared by all of a node's tracks, as in the
      export (one `animation` per node).
    - **Timeline length** is not saved in the document: an override lives in the playback store for the session, and is
      cleared (with the playhead and playback) when the project is replaced. The playhead is pulled back inside when the
      timeline gets shorter.
    - **Only the playhead, its slider and the time readout follow playback** frame by frame; the ruler's ticks and the
      rows don't re-render. Undo steps opened by drags (keyframes, curve handles) close on pointer up, lost capture or
      unmount.
    - **Space** plays and pauses everywhere except text fields and focused controls that use it (buttons, checkboxes),
      but a focused keyframe marker passes it on, since one is usually focused after a drag.
    - **Preview mode** hides the handles and the selection outline: both follow the resting pose.
    - **The timeline panel resizes and collapses.** Its height (96 px up to the window's height minus 160 px for the
      canvas) and collapsed state live in the UI store, so they last for the session but aren't saved. The top edge is a
      focusable separator: drag, ↑/↓ (Shift for larger steps), Home/End, Enter or double-click to collapse. Collapsed,
      the header row (transport, presets) stays usable.
    - **Custom curves** keep y within −0.5 to 1.5, so the handles stay on the graph; x is clamped to 0–1 as CSS
      requires.

14. **Custom paths (M8):**
    - **One format for every path, settled once.** `path` geometry is `{ subpaths: [{ nodes, closed }], fillRule }`.
      Each node is an anchor with optional `in` and `out` curve handles, stored as absolute positions in the node's
      local frame; a segment is a cubic Bézier if either end has a handle on that side, else straight. It is written as
      one `<path d>` (with `fill-rule="evenodd"` when set), so draw-on and every animation work unchanged. Combining
      shapes (issue #5) needs curves, several pieces and holes, so it adds no format change.
    - **Project file version 2.** `MIGRATIONS[1]` turns v1's `{ points, closed }` into one straight subpath with the
      `nonzero` rule; the outline is identical. `fixtures/project.v2.json` (kept forever) has a curved path of two
      pieces with `evenodd`.
    - **Bounds include curve extrema** (not handles), so selection boxes fit curves; resizing maps anchors and handles
      linearly. Every edit re-centers the bounds on (0,0) and moves the node's origin by the shift, as before.
    - **Point editing is generic over `ShapeDefinition.vertices`**, addressed by `{ subpath, index }`: `move` (an
      anchor carries its handles), `nearest` and `split` (de Casteljau, so adding a point never changes the outline),
      `canRemove` and `remove`. A closed piece keeps 3 anchors and an open one 2, curved or not.
    - **Opening and closing (after M8).** `vertices` also has `setClosed` (add or remove the last-to-first segment,
      merging the ends if they coincide, so cut then close is a round trip; the Inspector's "Closed" box per piece), `cut` (a closed piece opens at a point, starting and ending on it; an
      open one splits in two there; X while editing points) and `join` (an open piece's last point merges into its
      first and it closes; used when a drag drops one end on the other, shown by a ring). An open piece never keeps a
      handle on its outer ends, since no segment uses it. The fill is left alone when a piece opens or closes: the
      user chose it, and an open filled path still fills as if closed.
    - **Tools.** The pen keeps its points in the UI store (`pen`) until it finishes, so an abandoned path never touches
      the document or history; a second click within the click slop of the last point is ignored, which is what makes
      double-click finish cleanly. Point editing is its own tool (`path-edit`, not in the toolbar) with `ui.pathEdit`;
      it ends when the selection changes, the path goes away, or another tool is picked. Tools can take hover moves
      (`onHover`) and plain keys (`onKey`, before the editor's shortcuts), so Delete removes a point while editing,
      never the whole shape. A drag only moves a point once it leaves the click slop, so a click never snaps it.
    - **Curves (#29).** Pressing and dragging with the pen pulls handles out of the new point (out follows the
      pointer, in mirrors it; Alt leaves `in` alone). The pen draft holds `PathNode`s, so handles ride along to
      `pathFromPoints`, which drops an open path's end handles. In point editing, double-click or Alt+click toggles a
      point (`VertexAccess.setSmooth`); a handle of a smooth point (`isSmooth`: handles opposite to within about 1°,
      checked when the drag starts) drags its partner round with it (`move(..., linked)`) unless Alt is held; Alt-drag
      on a segment calls `bend`, which moves both handles so the grabbed spot follows the pointer. Handles never snap.

15. **Export UI, docs and CI (M9):**
    - **The Export dialog is a plain modal, not `<dialog>`.** jsdom has no `showModal`, and the dialog only needs a
      backdrop, Esc, a focus trap and focus returned to the opener. While it is open, a keydown listener on the window
      (capture phase, so it runs before the editor's) stops every key from reaching the editor, wherever focus is;
      Esc closes the dialog and Tab from outside it comes back in. The panel is focusable (`tabIndex={-1}`), so a click
      on its text keeps focus inside. It opens from an **Export…** button at the right of the toolbar.
    - **Formats come from `EMITTERS`.** `exportProject` takes an `emitters` list (default `EMITTERS`), and so does the
      dialog, which is how its test proves a second emitter appears with no other change. The "Using the files" how-to
      shows only when the output is an `.svg` plus a `.css`.
    - **The file name is made safe with `fileBaseFor`** as you type (the files are renamed live) and written back to
      the field on blur; an empty name falls back to `primo-<project id>`. If another project replaces this one while the dialog is open,
      the name starts again from the new project's. The dialog's settings aren't saved.
    - **"Download both files"** starts the files 300 ms apart, since some browsers drop downloads started together, and
      says the browser may ask before saving more than one file. Each file also has its own Download button.
    - **`pnpm typecheck` runs `next typegen` first.** `src/app/layout.tsx` uses Next's generated `LayoutProps`, which
      exists only after `next dev` or `next build`, so `tsc` failed on a fresh clone (found by following
      ADDING_A_SHAPE from a clean clone). Generating the types first makes it pass anywhere, including CI.
    - **CI** (`.github/workflows/ci.yml`) also runs `pnpm format:check`, since the definition of done includes it.
      `actions/checkout@v7` reads the repository's object format and runs `git init --object-format=sha256`, so the
      SHA-256 repository needs no workaround (first run green on the push of `ba19e58`); Node comes from `.nvmrc` and pnpm from `packageManager`.
    - **Issue #3** (serve the examples from the app instead of `pnpm examples`) is left for after M9; see decision 17.

16. **Combining shapes (issue #5, after M9):**
    - **Destructive.** Union, subtract, intersect and exclude replace the shapes with one `path` (fill rule `evenodd`),
      so no format change was needed. The shapes' parameters and animations are dropped; the command asks first when
      an animation (or an animated group left empty) would be lost, like ungroup, and when a piece would move into or
      out of an animated group (shapes from different groups). Non-destructive compound shapes are left for later.
    - **Placement and style.** The result goes in the topmost shape's place (its group, at its slot), centered with
      `centeredPath`, and takes the bottom shape's style for every operation (for subtract it is the shape that
      remains). Subtract is the bottom shape minus all the others. A selected group adds its visible, unlocked shapes
      (a shape selected directly always counts); groups left empty are removed, except the one receiving the result.
    - **Only areas.** Shapes give their area through an optional `outline(geometry, filled)` in the shape definition
      (closed subpaths, curves allowed). Lines have none. A path's closed pieces count, and with a fill so do its
      open ones, closed by a straight line as the browser fills them. Stroke width is ignored. An empty result (e.g.
      intersecting shapes that don't overlap), or an error from the clipping library, changes nothing and shows a
      notice.
    - **Engine (`core/geometry/boolean.ts`).** `@velipso/polybool` clips straight lines only: its curve mode got about
      3% of random overlaps silently wrong in testing. Curves are flattened (0.01 unit tolerance), every flat edge
      remembers its source curve and parameter, and runs of result edges along one curve become one cubic again, cut
      exactly from the source. Only crossing points are approximate. A `nonzero` outline's rings are kept or dropped
      by winding, judged at a point of each ring that isn't on another ring, which is exact unless rings cross each
      other or themselves.
    - **Space.** Outlines are mapped into the receiving group's space with each shape's world matrix, which keeps
      Bézier curves exact under any affine transform. A receiving group scaled to 0 can't be mapped back, so the
      command shows an error notice instead.

17. **Examples in the app (issue #3, after M9):**
    - **One server.** `/examples` and `/examples/no-css` show the export fixture pages, so `pnpm dev` serves them and
      `pnpm examples` with its own server on port 4000 is gone. Nothing is copied into `public/`.
    - **One page builder.** `core/export/fixture-pages.ts` builds both pages through `exportProject`. The route inlines
      each stylesheet in a `<style>`; `pnpm export:fixtures` links the `.css` files instead and writes them to
      `examples/`, which stays committed as the plain-file samples. A test fails when `examples/` is out of date.
    - **No editor CSS.** Each page is shown in a full-window `iframe` (`srcdoc`), so the app's Tailwind styles can't
      reach the exported SVG and CSS. Separate root layouts would also do it, but need the experimental
      `global-not-found` for a 404 page. The iframe's links use `target="_top"`.
    - **Shipped.** The routes are prerendered into the static build as a public gallery of what Primo exports. They
      are about 190 KB of HTML and add nothing to the editor's bundle.

18. **Scale per axis (after M9):**
    - **One track, `{x, y}` values.** A scale keyframe holds `{x, y}` like Move, so a layer can squash, stretch or
      flip along one axis. Separate Scale X and Scale Y tracks were rejected: CSS has one `scale` property, so two
      tracks with keyframes at different offsets or easings would have to be resampled into one `@keyframes`, and
      the export would only approximate the timeline.
    - **Project file version 4.** `MIGRATIONS[3]` turns each scale keyframe's factor `n` into `{x: n, y: n}`.
      `fixtures/project.v4.json` has a squash and a uniform scale.
    - **Export.** `scale: n` when both axes match, `scale: x y` when they differ, so every uniform export is unchanged
      byte for byte. Like the other animated transforms, it's centered on the node and applied in the parent's axes,
      so a rotated shape squashes along the screen's axes (the `scale-per-axis` fixture shows this).
    - **Editor only.** The keyframe editor's **Same X and Y** box is an editing aid, never saved or exported; it starts
      ticked when the axes match. The **Squash** preset scales Y to 0.3 and back.
    - **Later:** a movable scale center (e.g. eyes closing towards the lower lid) would need `transform-origin` per node.
19. **Several projects in IndexedDB (issue #28):**
    - **IndexedDB, not localStorage.** localStorage holds a few MB per site and is synchronous; a handful of projects
      with thumbnails would outgrow it. `ProjectBackend` hides the database, so tests use an in-memory backend, and the
      IndexedDB one is tested with `fake-indexeddb`.
    - **Record ids, not project ids.** Import keeps the file's `projectId` (so exported class names stay put), so two
      saved projects may share one. Records use their own random key instead.
    - **Nothing replaces anything.** New and Import switch to another project after saving the open one, so the old
      "Replace this project?" dialog is gone. Switching waits for that save; if it fails, the open project stays and a
      notice says why. A new project is saved only once it changes, so blank ones don't pile up.
    - **Closing the page.** An IndexedDB write started on `pagehide` may not commit before the page goes, so the
      open project is also copied, synchronously, to `localStorage['primo:unsaved']` (by record id, with the time).
      A save that started after the copy drops it; a copy left over is put into the database on the next start.
    - **Unreadable records are left alone** rather than backed up: a project that can't be parsed is never opened, so
      autosave never writes over it. The dialog and the start-up notice offer its data as a download.
    - **Migration** copies the old `primo:project` text as it is (parsed and upgraded when opened), under
      `legacy-<projectId>` (unreadable text: `legacy-unreadable-<hash>`). If that record exists, it was moved before
      and may have been edited since: it is left alone, the last project isn't changed, and the key is just removed.
      The old key is removed only after the write worked, and never when storage is in memory only. If the write
      fails, the old project opens under that record id with the warning, and is moved in by its first save.
    - **Thumbnails** are the export IR's static SVG (no animation CSS), skipped above 32 KB.
    - **Two tabs:** last write wins; no cross-tab warning yet.

20. **Auto-key (issue #30):**
    - **Editor state only.** `ui.autoKey` is never saved or exported; turning it on shows the frame at the playhead
      (preview). With it on, a press with the select tool keeps that frame (pausing playback) instead of going back to
      the resting pose, and the selection outline, handles, hit areas and marquee follow the pose (`usePoseTime`).
      Turning it off goes back to the resting pose. Nudges and Inspector edits pause playback before keying, like a
      press on the canvas, so a key never lands on a passing frame.
    - **Cycle boundaries:** a node's own values are read where keys are written (`authoringOffsetAtTime`), so at the
      end of a cycle a drag adds to the 100% value rather than to the next cycle's 0% that is drawn there.
      Shift-rotate snaps the angle drawn (resting plus animated).
    - **Pure key writers** (`editor/auto-key.ts`): `keyAt` keys a property at `authoringOffsetAtTime` (so the end of a
      cycle is 100%, and before the delay or after the end it keys the frame shown), giving a new track a 0% key at the
      resting value. Drags recompute from the document they started with, so a drag is one undo step, track included.
    - **Moves** key translate in the posed parent's space (the posed origin snaps to the grid). **Rotation** keys the
      turn about the origin, unwrapped through the drag, so 270° stays 270° rather than -90°. **Resize** keys scale
      about the origin, as CSS scales: the handles sit on the box the scale stretches (the local bounds through the
      resting rotation and scale), so on a rotated shape they show an upright box (decision 18).
    - **Inspector:** fill, stroke and opacity show and key the frame at the playhead. Opacity keys are a share of the
      resting opacity, capped at 1; a resting opacity of 0 is set instead. Gradients, stroke width, size and the
      position fields still edit the resting pose.
    - **Nudges** key translate through `applyMerged`, which joins a run of changes with the same key (time and
      selection) into one undo step, as long as nothing else changed the document in between.

21. **Text (issue #31):**
    - **One line, centered like any shape.** Geometry is `{ content, fontSize, fontFamily, fontWeight, anchor, width,
ascent, descent }`, with generic font families only (sans serif, serif, monospace, system UI), since exports
      don't embed fonts. The bounds are the line's advance width by the font's ascent plus descent; `toElement`
      places the baseline and the anchor (`x` at the start, middle or end of that box) so the box is centered on
      (0, 0). Content must hold something besides spaces and tabs, be one line, and contain only characters XML
      allows.
    - **Stored size (review fix):** `width`, `ascent` and `descent` are measured when the text is made or edited
      (`measureText`, through the shape's `refresh` after Inspector edits, and in `resize` and `fromDrag`) and saved,
      not measured on each render. Fonts measure differently in each browser and in Node, so a measured-on-render
      size would move a start- or end-anchored line between them. Stored, the anchored end and the baseline stay
      where they were put everywhere; only the selection box can be slightly off where the fonts differ, until the
      next edit measures again. Rendering never depends on the measurer, so web fonts loading late can't leave the
      canvas stale.
    - **Measuring:** `core/shapes/text.ts` asks a pluggable measurer (`setTextMeasurer`) for the size at the text's
      font size (browsers round the ascent and descent at each size, so scaling one measurement drifts by up to half a
      unit). The editor installs `browserTextMeasurer` (`getBBox` on a hidden SVG `<text>`, cached by font, size and
      content, cleared when web fonts load) before it opens a project. Without a browser (tests, Node exports) an
      estimate from the character count stands in, so snapshots don't depend on the machine's fonts.
    - **Placing:** a click places "Text" at 32; a drag fits it to the box, a flat drag (one grid row) sizes it by its
      width, and a drag too small for 8 units places the default.
    - **Clicking:** text is hit over its whole box (`hitBounds`: a transparent rect in the hit layer), so a click
      between letters selects it. The hit layer is above the scene, so that box also wins over shapes drawn above
      the text, as the wide stroke of an unfilled shape already does.
    - **Sizing:** `fixedAspect` (resizing scales the font evenly), and the Inspector has a Font size field instead of
      Size (`sizeFields: false`). Inspector edits keep the anchored end and the baseline still (`editShift`).
    - **Params** can now be text and choice fields as well as numbers (`ParamField.kind`), so the Inspector stays
      driven by the registry. Escape in the Inspector's text field takes back the edit.
    - **Editing on the canvas:** a shape's `textParam` (text's content) is typed right on the canvas: on placing
      it, on a double-click once it's selected, or with Enter. `ui.textEdit` names the shape; `TextEditOverlay` lays
      an `<input>` in a `<foreignObject>` over it with the node's world matrix, font, size, alignment and colour, and
      hides the scene's text while it shows. Each keystroke goes through `setShapeParam` (the Inspector's path:
      validate, measure, keep the anchored end still); text that isn't valid (empty) isn't applied. The edit is one
      gesture: Enter, a blur or a press on the canvas ends it, Escape cancels it. It ends synchronously when
      `textEdit` changes (selection, tool, the shape going away), so a press that ends it starts its own change
      after the edit's undo step has closed. It always edits the resting pose (`mode: "edit"`).
    - **Blank text** can't be stored (it would show nothing), so typing it blank, on the canvas or in the
      Inspector's Text field, deletes the shape when the typing ends (`removeIfBlank`), in the same undo step;
      Escape still restores it. Meanwhile `ui.textDraft` carries what's typed: the Inspector shows the canvas's
      draft, and the canvas hides text whose draft is blank, so the two never disagree.
    - **Not supported:** draw-on (`supportsDraw: false`) and Combine (no `outline`). Multi-line text (`<tspan>`) is
      left for later.
    - **File version 5:** a no-op migration from 4, so older builds refuse files with text as newer rather than
      damaged. `project.v5.json` is its fixture.
22. **Gradient strokes (backlog #46, second half):**
    - **One paint, two places.** `Style.stroke` is a `Paint` like `fill`. `PaintProp = "fill" | "stroke"` names both
      the style property and its animation track, so export (`gradientElement`, `stopAnimations`), sampling, the
      schema's keyframe check and the editor's paint commands (`editor/paint.ts`, formerly `editor/fill.ts`) take it
      as a parameter instead of having a stroke copy of each.
    - **The box:** a stroke's gradient spans the shape's bounds grown by half the stroke width (`inflate`). It covers
      the whole stroke, so a linear gradient still reaches the outer corners (Spread stays radial-only, as for fills),
      and a straight line, whose bounds have no height or width, still has a box to lay a gradient across. Miter tips
      can reach past it; Pad carries the end colors there.
    - **Names:** `primo-<project>-<node>-stroke` for the gradient and `…-stroke-<i>` for its animated stops, beside the
      unchanged `…-fill` ones, so existing exports are byte for byte the same. A solid stroke's `@keyframes` share the
      gradient's name, but ids and keyframe names don't clash, and a gradient stroke has no node-level stroke track.
    - **Inspector:** one `PaintField` (type, then a color or a `GradientEditor`) for each paint. The stroke's editor
      sits in a `FieldPrefix` context, so its fields are heard as "Stroke Angle" and so on while the visible labels
      stay short.
    - **Mixed selections (review fix):** setting a color skips shapes whose paint is a gradient (`setPaintColor`), and
      a stop moved on one gradient no longer writes an empty value into another, shorter one's keyframes
      (`remapStopValues`). Before, either could leave a file that wouldn't load. Pressing on a stop bar first blurs a
      field elsewhere, so its blur can't end the drag's undo step.
    - **File version 6:** an identity migration, so older builds refuse a gradient stroke as "made with a newer
      version" rather than as damaged. `project.v6.json` is its fixture.

### Open

- Should the class prefix be a per-project setting (default `primo`)? It would let users keep stable, brand-specific class names. Small change: `names.ts` reads `doc.classPrefix`.
