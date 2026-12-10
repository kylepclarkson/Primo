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
- Handles that follow a shape's animated pose; multi-project list.

### Non-goals for P0

Collaboration, SVG import, JS/SMIL animation, auth/cloud, geometry morphing, E2E tests.

---

## 2. Stack and dependencies

| Package                                                                                                                        | Purpose                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `next@16`, `react@19`, `react-dom@19`, `typescript`, `tailwindcss@4`                                                           | Fixed stack. App Router, `src/` dir, `output: 'export'`.                                |
| `zustand`                                                                                                                      | App state; selector subscriptions keep pointer-move re-renders narrow.                  |
| `zundo`                                                                                                                        | Undo/redo middleware for zustand (tracks only the document; gestures coalesced).        |
| `immer`                                                                                                                        | Ergonomic nested document updates, structural sharing.                                  |
| `nanoid`                                                                                                                       | IDs from a CSS-safe alphabet (`a-z0-9`), so they are valid in class and keyframe names. |
| `zod`                                                                                                                          | Validates imported/stored project JSON; shape geometry schemas live with each shape.    |
| dev: `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react`, `@testing-library/user-event` | Tests. Default env `node`; component tests opt into jsdom per file.                     |
| dev: `eslint` (`eslint-config-next`), `prettier`                                                                               | Hygiene; an ESLint `no-restricted-imports` rule keeps `src/core` free of React/DOM.     |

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
  core/
    model/
      types.ts        # Document, Node, ShapeNode, GroupNode, Style, Transform
      ids.ts          # newNodeId, newProjectId, isCssSafeId
      defaults.ts     # createDocument, defaultStyle, defaultTiming
      tree.ts         # pure doc ops: add, remove, reorder, group, ungroup, reparent, duplicate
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
    document-store.ts # zustand + immer + zundo: { doc } + actions
    ui-store.ts       # selection, tool, zoom, draft, mode (edit | preview) — not undoable
    playback-store.ts # time, playing, loop
    storage.ts        # StorageAdapter + localStorage impl
    autosave.ts       # subscribe -> debounce 500 ms -> storage
  editor/
    tools/ types.ts select.ts draw.ts pen.ts index.ts
    pointer.ts        # client -> artboard coordinates
    keymap.ts         # shortcut table
  components/
    BrowserOnlyEditor.tsx  Editor.tsx
    canvas/   Canvas.tsx SceneView.tsx SvgNodeView.tsx SelectionOverlay.tsx Handles.tsx GridOverlay.tsx PenOverlay.tsx
    panels/   Toolbar.tsx LayersPanel.tsx Inspector.tsx ArtboardSettings.tsx ProjectMenu.tsx ExportDialog.tsx
    timeline/ Timeline.tsx TrackRow.tsx KeyframeMarker.tsx TimingForm.tsx EasingEditor.tsx PresetMenu.tsx Transport.tsx
    preview/  useAnimationClock.ts
scripts/
  export-fixtures.ts  # writes examples/*.svg|.css|.html from test fixtures (manual browser check + repo examples)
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
  fill: string;
  stroke: string;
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
type KeyValue = number | string | { x: number; y: number }; // per-prop meaning below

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
- **Animated values are offsets from the static pose.** translate is `{x,y}` in px, rotate is in degrees, scale is a factor,
  opacity is a multiplier from 0 to 1, fill and stroke are colors, draw is the fraction of the stroke revealed from 0 to 1.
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
- Shortcuts: V (select), R, O, P (pen), Delete, Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, Ctrl/Cmd+G, Shift+Ctrl/Cmd+G, Ctrl/Cmd+D,
  arrow keys to nudge (Shift for ×10), `]` and `[` to move a layer up or down, Space to play or pause.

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
  <g transform="translate(120 80) rotate(15) scale(1 1)">          <!-- static pose, never animated -->
    <rect class="primo-k3x9qa-a1b2c3d4" x="-40" y="-25" width="80" height="50"
          fill="#4f46e5" stroke="#111827" stroke-width="2" pathLength="1"/>
  </g>
  <!-- group -->
  <g transform="translate(200 150) rotate(0) scale(1 1)">
    <g class="primo-k3x9qa-e5f6g7h8"> …children… </g>                <!-- animated group wrapper -->
  </g>
</svg>
```

- The static transform lives on the outer `<g>` and is only ever set as an attribute. The animation class sits on the
  shape element itself (or on the inner `<g>` for groups). CSS animations override presentation attributes, so animated fill and stroke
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

- File envelope: `{ "format": "primo-project", "version": 1, "document": { ... } }`.
- `parseProject(text)` runs JSON.parse, then `migrate` (a chain of pure `vN -> vN+1` functions), then zod validation, and returns
  `Result<Document, ProjectError>`. A newer version is rejected with "made with a newer version". Every id is checked with `isCssSafeId`, so imported ids
  cannot inject CSS or markup.
- Autosave goes to `localStorage['primo:project']`, debounced 500 ms, and is flushed on `visibilitychange`. Quota and private-mode errors are caught,
  and a non-blocking warning is shown. Unparseable data is moved to `primo:project:backup` and a fresh document is started.
- Import offers to replace the current project. "Import as copy" gives it a new `projectId`. Export downloads `<name>.primo.json`.
- Hydration: `BrowserOnlyEditor` calls `use(browser())` (React 19.3) inside the page's `<Suspense>`, so the editor never prerenders and can read localStorage on its first render. (`next/dynamic` with `ssr: false` is only needed for modules that touch `window` at import time.)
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
and Safari. These are the main remaining risks (see §10), and the examples also serve as samples in the repo.

Scripts: `dev`, `build`, `test`, `test:watch`, `typecheck`, `lint`, `export:fixtures`.

---

## 9. Milestones

Each milestone ends with a green `pnpm test && pnpm typecheck && pnpm lint` and a working app.

**M1: Scaffold**

- `create-next-app` (TS, Tailwind 4, ESLint, App Router, `src/`, pnpm) in `svg_tool_ws`, then `git init`.
- Vitest config, the core-purity ESLint rule, Prettier, `output: 'export'`, and the README quick start.
- ✅ Done when: `pnpm dev` shows an empty editor shell and `pnpm test` runs one test.

**M2: Core model and shapes**

- Types, ids, defaults, tree ops, selectors, geometry, and the shape registry with all 9 primitives plus `path`.
- ✅ Done when: registry contract tests and tree invariant tests pass.

**M3: Export engine (test-first)**

- `build-ir`, names, format, `css`, `serialize-svg`, the emitter registry, the `svg-css` emitter, and reduced motion.
- Easing serialization and a fixture-based set of presets.
- `export:fixtures` script; manual browser check of the examples. **This is the gate for the transform and draw-on strategy.**
- ✅ Done when: export snapshots pass and the examples animate correctly in Chrome, Firefox and Safari.

**M4: Editor shell**

- Stores (with zundo), Canvas and SceneView, the select and draw tools, the Inspector (style and shape params),
  ArtboardSettings, grid and snap, the keymap, undo and redo.
- ✅ Done when: you can draw every primitive, select, move, restyle, and undo and redo each step.

**M5: Transform handles, layers, groups**

- Resize and rotate handles, marquee, the LayersPanel (z-order, visibility, lock, rename, drag-and-drop), group, ungroup, duplicate.
- ✅ Done when: layer order is reflected on the canvas and in the export, and groups move, resize and rotate as one unit.

**M6: Persistence**

- Zod schema, migrations, autosave and hydration, ProjectMenu (new, import, import as copy, export JSON).
- ✅ Done when: a reload restores the work, and an exported project imports in a fresh browser profile.

**M7: Animation**

- Timeline (a track row per property, keyframe markers you can drag or delete, playhead), the keyframe value editor in the Inspector,
  TimingForm, EasingEditor (bezier curve with two handles plus named presets), PresetMenu, Transport (play, pause, loop),
  `useAnimationClock`, and switching between edit and preview modes.
- ✅ Done when: every preset can be applied, edited, scrubbed and played, and the preview frame equals the exported file in the browser.

**M8: Pen tool and vertex editing**

- ✅ Done when: you can create closed and open custom polygons, edit them, animate them (including draw-on), and export them.

**M9: Export UI and docs**

- ExportDialog (format from the registry, reduced-motion toggle, code preview, copy, download, a usage snippet
  for each method), `docs/ADDING_A_SHAPE.md`, CONTRIBUTING, LICENSE (MIT), and a GitHub Actions CI running test, typecheck, lint and build.
- ✅ Done when: the P0 feature list in §1 is complete and the manual checklist in the README passes.

---

## 10. Risks and mitigations

| Risk                                                                                                                              | Mitigation                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transform-box: fill-box` or the individual transform properties behave differently on SVG across browsers (Safari historically). | Gate on M3's manual browser check before any UI work. Fallback: a single composed `transform` animation per node, with tracks sampled in JS.               |
| Draw-on round-cap dot at full offset.                                                                                             | Epsilon offset; covered by an example fixture.                                                                                                             |
| An external `.css` doesn't apply to an SVG loaded via `<img src>` or `background-image`.                                          | Intended usage is inline SVG; the Export dialog and README say so. A single-file embedded-`<style>` emitter can be added later via the registry if needed. |
| Ungroup when the group has non-uniform scale and rotation.                                                                        | Approximate it and document it; a dialog warns when group animations would be dropped.                                                                     |
| Changing the CSS restarts animations mid-preview.                                                                                 | Re-sync the clock from `playback-store` after each change.                                                                                                 |
| Scope: the pen tool and bezier editor are the largest UI pieces.                                                                  | Scheduled late (M7 and M8), so a usable build exists without them.                                                                                         |

---

## 11. Decisions log

1. **License:** MIT.
2. **Name:** Primo. The class prefix is `primo-`, used for storage keys (`primo:project`), the file format (`primo-project`, `*.primo.json`) and exported class names.
3. **Export:** separate `.svg` + `.css` only. The SVG is meant to be inlined.

### Open

- Should the class prefix be a per-project setting (default `primo`)? It would let users keep stable, brand-specific class names. Small change: `names.ts` reads `doc.classPrefix`.
