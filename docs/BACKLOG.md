# Primo backlog: items 14–49

References like **#24** are GitHub issues. "Item N" means another entry in this file.

Each item below is written so it can be pasted into a GitHub issue:

- **The heading** is the issue title.
- **Label** is the suggested label.
- **Priority** gives the rank out of 49.

Finished items stay listed, marked **Done** in the index, so the ranks don't shift. A partly finished item says what's left under **Current.**

The project rule applies to everything here: **everything must export, but only in its final form.** Editor-only aids are never saved into the export.

**Effort:** S (≤1 day), M (a few days), L (a week or more).

## Index

| Rank | Item                                                                                                               | Tier | Effort |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ---- | ------ |
| 14   | [Keyboard shortcut sheet and help](#14-keyboard-shortcut-sheet-and-help)                                           | P2   | S      |
| 15   | [Fix cut-off Inspector label and wrapped Layers button](#15-fix-cut-off-inspector-label-and-wrapped-layers-button) | Done | S      |
| 16   | [Colour swatch shows black for `none` and `rgba()`](#16-colour-swatch-shows-black-for-none-and-rgba)               | Done | S      |
| 17   | [Say when coordinates are relative to a group](#17-say-when-coordinates-are-relative-to-a-group)                   | P2   | S      |
| 18   | [Apply presets and timing to several layers at once](#18-apply-presets-and-timing-to-several-layers-at-once)       | P2   | S      |
| 19   | [Flip horizontal and vertical](#19-flip-horizontal-and-vertical)                                                   | P2   | S      |
| 20   | [Drawing conveniences](#20-drawing-conveniences-keep-tool-active-alt-from-centre-nudge-undo-selection-on-undo)     | P2   | S      |
| 21   | [Layers panel polish](#21-layers-panel-polish)                                                                     | P2   | S      |
| 22   | [Copy and paste style; new shapes use the last style](#22-copy-and-paste-style-new-shapes-use-the-last-style)      | P2   | S      |
| 23   | [Timeline overview of all layers, and stagger](#23-timeline-overview-of-all-layers-and-stagger)                    | P2   | M/L    |
| 24   | [Transform several shapes at once; W/H for groups](#24-transform-several-shapes-at-once-wh-for-groups)             | P2   | M      |
| 25   | [Line caps, joins and arrowheads](#25-line-caps-joins-and-arrowheads)                                              | P2   | M      |
| 26   | [Movable pivot point](#26-movable-pivot-point-for-rotate-and-scale)                                                | P2   | M      |
| 27   | [Show content outside the artboard](#27-show-content-outside-the-artboard)                                         | P2   | S/M    |
| 28   | [Edge snapping and smart guides](#28-edge-snapping-and-smart-guides)                                               | P2   | M      |
| 29   | [Timeline zoom, snapping and times in seconds](#29-timeline-zoom-snapping-and-times-in-seconds)                    | P2   | M      |
| 30   | [Select, move, copy and paste several keyframes](#30-select-move-copy-and-paste-several-keyframes)                 | P2   | M      |
| 31   | [Better colour picker](#31-better-colour-picker)                                                                   | P2   | M      |
| 32   | [Dashed strokes and marching ants](#32-dashed-strokes-and-marching-ants)                                           | P2   | M      |
| 33   | [Animate stroke width](#33-animate-stroke-width)                                                                   | P2   | S/M    |
| 34   | [Start from an example; first-run hint](#34-start-from-an-example-first-run-hint)                                  | Done | S      |
| 35   | [Easier artboard settings](#35-easier-artboard-settings)                                                           | P3   | S      |
| 36   | [More presets, with options](#36-more-presets-with-options)                                                        | P3   | S/M    |
| 37   | [Say when grouping changes the stacking](#37-say-when-grouping-changes-the-stacking)                               | P3   | S      |
| 38   | [Convert a shape to a custom path](#38-convert-a-shape-to-a-custom-path)                                           | P3   | S/M    |
| 39   | [More export options](#39-more-export-options)                                                                     | P3   | S/M    |
| 40   | [Drag and drop project files](#40-drag-and-drop-project-files)                                                     | P3   | S      |
| 41   | [Static opacity on groups](#41-static-opacity-on-groups)                                                           | P3   | S      |
| 42   | [Easing presets and `steps()`](#42-easing-presets-and-steps)                                                       | P3   | M      |
| 43   | [Playback speed, frame step and onion skin](#43-playback-speed-frame-step-and-onion-skin)                          | P3   | M      |
| 44   | [Drop shadow and blur](#44-drop-shadow-and-blur)                                                                   | P3   | M      |
| 45   | [Freehand pencil](#45-freehand-pencil)                                                                             | P3   | M      |
| 46   | [Gradient handles on the canvas](#46-gradient-handles-on-the-canvas)                                               | P3   | M      |
| 47   | [PNG, GIF and video export](#47-png-gif-and-video-export)                                                          | P3   | L      |
| 48   | [Basic SVG import](#48-basic-svg-import)                                                                           | P3   | L      |
| 49   | [Motion along a path](#49-motion-along-a-path)                                                                     | P3   | L      |

---

## P2

### 14. Keyboard shortcut sheet and help

**Label:** enhancement, documentation · **Priority:** P2, rank 14 · **Effort:** S · **Related:** #8 (onboarding guide, which also asks for a shortcut reference)

**Problem.** Many shortcuts can only be found in the README: group and ungroup, duplicate, `[` and `]`, Space, Home, the pen keys (Enter, Backspace, Alt, Shift) and the point-editing keys (Enter, X). The Layers header tooltips don't show shortcuts. Six shape tools have no key at all.

**Current.** Mostly done (#43): **Help ▾** in the toolbar opens a **Keyboard shortcuts** dialog (also `?`) generated from the keymap (`src/components/help/ShortcutsDialog.tsx`), and the Layers header tooltips show their keys. Still open: the shape tools behind the Shape button other than Rectangle and Ellipse (Rounded rectangle, Circle, Triangle, Polygon, Star and Cylinder) have no key.

**Proposed.**

- A **Shortcuts** dialog opened by `?` (Shift+/) and a Help button in the toolbar. It is generated from a description table exported by `src/editor/keymap.ts` together with `toolList()`, so it can't drift out of date. Group the entries: Tools, Edit, Arrange, View, Timeline, Pen and points.
- Add shortcuts to the Layers header tooltips, for example "Group (Ctrl+G)".
- Give keys to the remaining tools, avoiding clashes: for example Circle (C), Triangle (Y), Polygon (G), Star (S), Rounded rect (U). Plain G is free, because only Ctrl+G is taken.

**Acceptance.**

- `?` opens the dialog, Esc closes it, and focus is trapped.
- Every keymap action appears in it.
- A test checks that every keymap action has a description.

**Files.** `src/editor/keymap.ts`, `src/components/ui/ShortcutsDialog.tsx` (new), `src/components/panels/Toolbar.tsx`, `src/components/panels/LayersPanel.tsx`, shape `shortcut` fields in `src/core/shapes/*.ts`.

### 15. Fix cut-off Inspector label and wrapped Layers button

**Label:** bug · **Priority:** P2, rank 15 · **Effort:** S

**Current.** Done (#37): the checkbox label wraps, and the Layers collapse button sits on the title row.

**Problem.** Seen at 1400×900 with default panel widths:

- The keyframe Inspector label "Same X and Y" is cut off to "Same X an…".
- The Layers panel's collapse "<" button wraps onto its own line under the header.

**Proposed.**

- Let checkbox labels wrap, or put the checkbox before its label in `CheckboxField`.
- Keep the Layers header buttons on one row (`flex-nowrap` with overflow), or move collapse into the resizer.

**Acceptance.** No truncation or wrapping at the default panel widths. Check visually at the minimum panel width.

**Files.** `src/components/timeline/KeyframeEditor.tsx`, `src/components/panels/fields.tsx`, `src/components/panels/LayersPanel.tsx`.

### 16. Colour swatch shows black for `none` and `rgba()`

**Label:** bug · **Priority:** P2, rank 16 · **Effort:** S (or as part of item 31)

**Current.** Done: the swatch paints any colour the editor can resolve over a small checkerboard, so alpha shows, and crosses out `none` (`swatchValue`, `src/components/panels/fields.tsx`). The system picker still opens on the opaque hex, so picking from it drops the alpha.

**Problem.** When the fill or stroke is `none`, or a colour with alpha, the swatch shows **black**, which is misleading.

**Cause.** `swatchValue` (`src/components/panels/fields.tsx:317`) accepts only `#rgb` and `#rrggbb`, and the field falls back to black.

**Proposed.**

- For `none`, show a crossed-out or checkerboard swatch.
- For other valid CSS colours, draw a preview square behind the native input using the real colour (`background: <color>` over a checkerboard), so alpha shows.
- The native `<input type=color>` still opens with the nearest hex value.

**Acceptance.** `none`, `rgba(255,0,0,.5)`, `hsl()` and named colours all preview correctly. Unit test for the swatch helper.

**Files.** `src/components/panels/fields.tsx`.

### 17. Say when coordinates are relative to a group

**Label:** enhancement · **Priority:** P2, rank 17 · **Effort:** S

**Problem.** After grouping, a child's X/Y quietly changes. For example, a circle at (200,150) reads (0,0). Nothing says the values are now relative to the group.

**Proposed.**

- Under the Position heading for a nested node, show a muted note: "Relative to group _Face_".
- Optional: a toggle to show and edit absolute (artboard) coordinates, converting through the parent's world matrix.

**Acceptance.** The note appears only for nested nodes. If the toggle is added, editing an absolute value keeps the world position consistent. Inspector test.

**Files.** `src/components/panels/Inspector.tsx`, `src/core/model/tree.ts` (world matrix helpers already exist).

### 18. Apply presets and timing to several layers at once

**Label:** enhancement · **Priority:** P2, rank 18 · **Effort:** S

**Problem.** Fading in five shapes means applying the preset five times. The preset menu and timing form work only with exactly one layer selected.

**Current.** `PresetMenu` is disabled unless one node is selected. `TimingForm` renders only for a single node (`src/components/timeline/Timeline.tsx`).

**Proposed.**

- With several nodes selected, **Presets ▾** applies to each node that supports the preset's properties (groups don't support fill, stroke or draw), as **one undo step**.
- The timing form shows the shared values, or "mixed", and writes to all of them.
- Pairs with the stagger action in item 23.

**Acceptance.**

- Applying Fade in to 3 shapes gives each a fade, and one undo removes all three.
- Nodes that don't support the preset are skipped with a notice.
- Tests.

**Files.** `src/components/timeline/PresetMenu.tsx`, `src/components/timeline/Timeline.tsx`, `src/components/timeline/TimingForm.tsx`, `src/editor/animation.ts`, `src/core/animation/presets/index.ts`.

### 19. Flip horizontal and vertical

**Label:** enhancement · **Priority:** P2, rank 19 · **Effort:** S

**Problem.** Mirroring an arm, an arrow or a half-drawn shape is a basic need, and it's impossible as a static change today.

**Current.** Resize handles are clamped so a shape can't flip (`src/core/geometry/handles.ts:51`). A negative scale only comes from animation keyframes.

**Proposed.**

- **Flip H** and **Flip V** buttons in the Inspector, plus Shift+H and Shift+V.
- They negate `scaleX` or `scaleY` of the static transform around the node's centre (the IR already writes the transform). For a multi-selection, mirror the positions across the selection centre too.
- Optional: let a handle dragged past the opposite edge flip.
- Check that hit-testing, bounds and gradient direction still work with a negative scale.

**Acceptance.**

- Flipping twice restores the node exactly.
- The flipped export matches the canvas.
- Each flip is one undo step.
- Tests in `transform-node`.

**Files.** `src/core/model/transform-node.ts`, `src/editor/commands.ts`, `src/editor/keymap.ts`, `src/components/panels/Inspector.tsx`.

### 20. Drawing conveniences: keep tool active, Alt from centre, nudge undo, selection on undo

**Label:** enhancement · **Priority:** P2, rank 20 · **Effort:** S

**Problem.** Small frictions that add up on every shape:

1. After each shape the tool goes back to Select (`src/editor/tools/draw.ts:94`), so drawing two eyes means choosing the tool twice.
2. You can't draw or resize from the centre with Alt. `resizeFromHandle` supports `fromCenter` (`src/core/geometry/handles.ts:34`), but nothing passes it.
3. Every arrow-key nudge is its own undo step.
4. Undo doesn't bring back the selection.

**Proposed.**

1. Double-click a tool button, or hold Shift when choosing it, to **lock** it until Esc or V. Show the locked state on the button.
2. Alt while drawing or resizing draws from the centre. Snapping moves to the Ctrl key, or Alt+Shift. Pick one and document it, because Alt currently turns snapping off.
3. Merge consecutive nudges of the same selection within about 1 s into one undo step.
4. Store the selection with each history entry and restore it on undo and redo.

**Acceptance.** Each behaviour is covered by a tool or store test, and the README shortcut list is updated.

**Files.** `src/editor/tools/draw.ts`, `src/editor/tools/select.ts`, `src/editor/tools/context.ts`, `src/store/document-store.ts`, `src/store/ui-store.ts`, `src/components/panels/Toolbar.tsx`.

### 21. Layers panel polish

**Label:** enhancement · **Priority:** P2, rank 21 · **Effort:** S

**Problem.** The panel gets hard to use past about 10 layers. Names repeat ("Ellipse", "Ellipse"), rows have no type icons, Shift doesn't select a range, the list doesn't scroll to a selection made on the canvas, and there's no keyboard navigation.

**Proposed.**

- Number new names per kind: "Ellipse", "Ellipse 2", and so on (`src/editor/tools/draw.ts:88`, duplicate).
- A small type icon on each row, from the tool icon (or a fill swatch).
- Shift-click selects a range between the anchor and the clicked row (in visible row order). Ctrl or Cmd toggles.
- `scrollIntoView({block: "nearest"})` on the selected row when the selection changes elsewhere.
- Keyboard: ↑/↓ moves the selection, ←/→ collapses or expands, F2 renames.
- **Bring to front** and **Send to back** (Ctrl+Shift+] and Ctrl+Shift+[).
- A Combine shortcut, for example Ctrl+Alt+U for union.
- A tooltip on the eye button: "Hidden layers aren't exported".

**Acceptance.** Each item tested in `LayersPanel.test.tsx` or `layers.test.ts`.

**Files.** `src/components/panels/LayersPanel.tsx`, `src/editor/layers.ts`, `src/editor/tools/draw.ts`, `src/core/model/tree.ts`, `src/editor/keymap.ts`, `src/editor/commands.ts`.

### 22. Copy and paste style; new shapes use the last style

**Label:** enhancement · **Priority:** P2, rank 22 · **Effort:** S

**Problem.** Matching colours across shapes is constant work. Every new shape gets the fixed indigo default (`src/core/model/defaults.ts:13`).

**Proposed.**

- **Copy style** (Ctrl+Alt+C) and **Paste style** (Ctrl+Alt+V). These copy fill (including gradients), stroke, stroke width and opacity between shapes, as one undo step.
- A UI preference, **"New shapes use the last style"**, on by default. The last style edited in the Inspector becomes the default for new shapes. It lives in the UI store and is editor-only.
- When several shapes with different values are selected, the Inspector shows "Mixed" instead of the first shape's value (`src/components/panels/Inspector.tsx:177`).

**Acceptance.**

- Pasting a style onto a group applies it to each shape inside.
- New shapes pick up the last style when the preference is on.
- Tests.

**Files.** `src/editor/keymap.ts`, `src/editor/commands.ts`, `src/store/ui-store.ts`, `src/editor/tools/draw.ts`, `src/core/model/defaults.ts`, `src/components/panels/Inspector.tsx`.

### 23. Timeline overview of all layers, and stagger

**Label:** enhancement · **Priority:** P2, rank 23 · **Effort:** M/L

**Problem.** Coordinating several shapes means clicking each one to see its timing. "Each item pops in 100 ms after the last" is the most common intermediate effect, and today it means typing delays one at a time.

**Current.** The overview is done (#44): with no single layer selected, or after **All layers**, the timeline lists every animated layer with its span and keyframes (`src/components/timeline/Overview.tsx`). Dragging a bar or its end changes the delay or duration, and **Stagger…** in the timeline header spaces the selected layers out (#64). Still open: expanding a row's tracks inline, and snapping drags to the ruler (with item 29).

**Proposed.**

- **Overview:** one summary row per animated layer, in layer order, showing a bar from delay to delay + duration plus its key markers.
  - Drag a bar to change the **delay**. Drag its end to change the **duration**, stretching the keys.
  - Click a row to select the layer. Expand a row to show its property tracks inline.
- **Stagger:** with several layers selected, **Stagger…** sets delays to `base + i × step` in layer or selection order (choose which). Optionally "start after previous ends".
- Export is unchanged except for the `animation-delay` values.

**Acceptance.**

- The overview lists every animated node, and dragging a bar changes the delay as one undo step.
- Stagger over 4 layers with a 100 ms step gives delays of 0, 100, 200 and 300 ms.
- Tests for the lane maths and the stagger function.

**Files.** `src/components/timeline/Timeline.tsx`, `TrackRow.tsx`, `lane.ts`, `TimingForm.tsx`, `src/editor/animation.ts`.

### 24. Transform several shapes at once; W/H for groups

**Label:** enhancement · **Priority:** P2, rank 24 · **Effort:** M

**Problem.** Scaling or rotating several shapes together means grouping them first. Groups have no W/H fields, and resizing a group quietly changes a scale that is never shown.

**Current.** Handles appear only for a single selection (`handleTarget`, `src/editor/tools/select.ts:108`). Group resize writes `scaleX` and `scaleY` (`src/core/model/transform-node.ts:89-92`), and the Inspector never shows them.

**Proposed.**

- A multi-selection gets one bounding box with resize and rotate handles. Each node is transformed about the shared pivot in its own parent space, as one undo step.
- The Inspector shows X/Y/W/H for groups and multi-selections.
- Groups show Scale X/Y, with an "Apply scale to children" action that bakes the scale into the children's geometry where possible.

**Acceptance.**

- Resizing two shapes together scales the gap between them as well.
- Rotating a multi-selection rotates the shapes around the combined centre.
- Tests in `transform-node`.

**Files.** `src/editor/tools/select.ts`, `src/core/model/transform-node.ts`, `src/components/canvas/overlays.tsx`, `src/components/panels/Inspector.tsx`.

### 25. Line caps, joins and arrowheads

**Label:** enhancement · **Priority:** P2, rank 25 · **Effort:** M

**Problem.** Diagrams need arrows and round line ends. Every line is flat-ended today.

**Current.** `Style` has fill, stroke, strokeWidth and opacity (`src/core/model/types.ts:13-18`). There are no linecaps, linejoins or markers in the model or the export.

**Proposed.**

- Add `strokeLinecap` (butt, round, square) and `strokeLinejoin` (miter, round, bevel) to Style, as segmented fields.
- Add `markerStart` and `markerEnd` (none, arrow, open arrow, dot, bar) on lines and open paths.
  - Export them as `<marker>` elements in `<defs>`, with namespaced ids like gradients, and `orient="auto-start-reverse"`.
  - The marker colour follows the stroke (`context-stroke` isn't reliable across browsers, so write one marker per colour).
- Persistence: schema plus a file version bump, a migration that fills in defaults, and a fixture.

**Acceptance.**

- The export matches the canvas in Chromium and Firefox.
- The draw-on animation still works with markers (markers can pop in; document it).
- Snapshot and persistence tests.

**Files.** `src/core/model/types.ts`, `src/core/model/defaults.ts`, `src/components/panels/Inspector.tsx`, `src/core/export/build-ir.ts`, `src/core/persistence/schema.ts`, `src/core/persistence/project-file.ts`, `src/core/shapes/line.ts`, `src/core/shapes/path.ts`.

### 26. Movable pivot point for rotate and scale

**Label:** enhancement · **Priority:** P2, rank 26 · **Effort:** M

**Problem.** Doors, clock hands, pendulums and waving arms rotate about an edge or a corner. Decision 18 in the implementation plan notes this for later.

**Current.** The pivot is always the node's local origin, which is its centre: `transform-box: view-box; transform-origin: 0 0` on a local frame centred on the node (`src/core/export/css.ts:37-41`, `src/core/export/build-ir.ts:11-14`).

**Proposed.**

- A per-node `pivot: {x, y}` in the node's local coordinates, defaulting to (0,0).
- The Inspector gets a 9-point picker plus X/Y fields. On the canvas, a draggable crosshair is shown while the node is selected (editor-only).
- Export: offset the animated inner frame so `transform-origin` lands on the pivot. Keep `transform-box: view-box` and verify in Chromium, Firefox and Safari. The static transform keeps rotating about the centre, so only the animated part uses the pivot. Document this.
- Persistence: schema plus a file version bump and a fixture.

**Acceptance.**

- A rect with its pivot on its left edge and a rotate animation swings like a door, in the preview and in exported files.
- Snapshot tests.
- The `/examples` page gets a pivot fixture.

**Files.** `src/core/model/types.ts`, `src/core/export/css.ts`, `src/core/export/build-ir.ts`, `src/core/model/transform-node.ts`, `src/components/panels/Inspector.tsx`, `src/components/canvas/overlays.tsx`, schema and migrations.

### 27. Show content outside the artboard

**Label:** enhancement · **Priority:** P2, rank 27 · **Effort:** S/M

**Problem.** Animators stage elements off-screen, such as the start of a slide-in. Today anything outside the artboard is invisible and can't be clicked on the canvas.

**Current.** Both the scene and its hit areas are clipped to the artboard (`src/components/canvas/overlays.tsx:99-107`). Clicking the empty area around the artboard doesn't deselect, because the pointer handlers are on the artboard `<svg>`.

**Proposed.**

- Draw content outside the artboard at reduced opacity (a second, unclipped copy of the scene behind the artboard, or a mask) and keep it clickable.
- The export is unchanged: the `viewBox` already clips it.
- Pressing the empty area outside the artboard deselects and starts a marquee.

**Acceptance.**

- A shape at x = −100 is visible (dimmed) and can be selected and dragged.
- The export doesn't change.
- Tests in `Canvas.test.tsx`.

**Files.** `src/components/canvas/SceneView.tsx`, `src/components/canvas/overlays.tsx`, `src/components/canvas/Canvas.tsx`.

### 28. Edge snapping and smart guides

**Label:** enhancement · **Priority:** P2, rank 28 · **Effort:** M

**Problem.** Grid snapping moves the node's **centre**, so a 25-unit-wide rect can't sit with its edges on grid lines. There is no snapping to other shapes. The grid settings are hidden while anything is selected.

**Current.** `src/editor/tools/select.ts:259-264` snaps the origin. `src/core/geometry/snap.ts` holds the grid helpers.

**Proposed.**

- While moving, snap the bounding box's left, centre and right (and top, middle, bottom) to the grid and to other visible nodes' edges and centres, and to the artboard's edges and centre. Use a threshold of about 6 screen pixels.
- Draw temporary guide lines (editor-only).
- Apply the same rules when resizing.
- A **Snap** toggle and grid controls in the toolbar, so they're always reachable.

**Acceptance.**

- A rect dragged near another's left edge snaps to it and shows a guide.
- Alt turns snapping off temporarily.
- Unit tests for the snapping maths.

**Files.** `src/editor/tools/select.ts`, `src/core/geometry/snap.ts`, `src/components/canvas/overlays.tsx`, `src/components/panels/Toolbar.tsx`, `src/components/panels/ArtboardSettings.tsx`.

### 29. Timeline zoom, snapping and times in seconds

**Label:** enhancement · **Priority:** P2, rank 29 · **Effort:** M · **Includes:** the "awkward new keyframe values" bug (B3 in the review)

**Problem.**

- The ruler always fits the whole length, so keys close together overlap on long timelines.
- The playhead and keys don't snap. A new key at an arbitrary time takes sampled values such as 0.109 at 83.607%.
- Keyframe positions are shown in % of the duration, not seconds.
- Changing the duration always stretches every key.

**Proposed.**

- Ctrl+wheel over the lanes zooms around the pointer, and the lanes scroll sideways.
- The playhead and keys snap to ruler ticks, to other keys, and to cycle boundaries (see #20). Hold Alt to turn snapping off.
- The keyframe Inspector shows the time in seconds next to %, and either can be edited.
- In the timing form, a **"Keep key times"** option recomputes offsets when the duration changes.
- When a key is added in the middle of a segment, round the stored value sensibly (for example 3 decimals for scale).

**Acceptance.**

- Zoom is kept per session.
- A key dragged near the playhead snaps to it.
- Changing the duration from 1 s to 2 s with "Keep key times" on moves a key from 50% to 25%.
- Tests in `lane.test.ts` and `tracks`.

**Files.** `src/components/timeline/Timeline.tsx`, `lane.ts`, `TrackRow.tsx`, `Playhead.tsx`, `KeyframeEditor.tsx`, `TimingForm.tsx`, `src/core/animation/tracks.ts`.

### 30. Select, move, copy and paste several keyframes

**Label:** enhancement · **Priority:** P2, rank 30 · **Effort:** M

**Problem.** Reusing a pose, or shifting a group of keys in time, means editing keys one by one.

**Current.** The selection holds one `KeyframeRef` (`src/store/ui-store.ts:116`). There is no clipboard for keys.

**Proposed.**

- Shift-click, or drag a marquee over the lanes, to select several keys, across tracks and, with item 23, across layers.
- Drag them together, keeping their spacing, as one undo step. Delete removes them all.
- Ctrl+C and Ctrl+V on keys: paste at the playhead, keeping their relative times, onto the same property of the selected node(s). Skip properties the target can't animate.
- Arrow keys nudge all selected keys.

**Acceptance.** Tests for multi-key move, delete and paste, plus a timeline component test.

**Files.** `src/store/ui-store.ts`, `src/components/timeline/TrackRow.tsx`, `src/components/timeline/KeyframeEditor.tsx`, `src/core/animation/tracks.ts`, `src/editor/keymap.ts`, `src/editor/commands.ts`.

### 31. Better colour picker

**Label:** enhancement · **Priority:** P2, rank 31 · **Effort:** M · **Includes:** item 16

**Problem.** The native colour input has no alpha, no "none" and no document palette, and how it looks depends on the OS. Typing `none` or `rgba()` works but is hard to discover.

**Current.** `ColorField` is a native swatch plus a text box (`src/components/panels/fields.tsx:341-424`), with a preview behind the swatch for alpha and `none` (item 16).

**Proposed.**

- A popover with a saturation/value area, a hue slider, an alpha slider and a hex/rgba field.
- A **None** button (hidden for gradient stops, which already set `allowNone`).
- **Document colours:** every colour used in styles and keyframes, collected by a pure function.
- **Recent colours:** the UI store, editor-only.
- An **Eyedropper** button where the browser has `window.EyeDropper` (Chromium), hidden elsewhere.
- Keyboard accessible, with focus returned on close.

**Acceptance.**

- Setting alpha writes `rgba()` (or 8-digit hex), which the persistence and export validators accept.
- The document palette updates live.
- Component tests.

**Files.** `src/components/panels/fields.tsx`, `src/components/panels/ColorPopover.tsx` (new), `src/core/model/palette.ts` (new), `src/store/ui-store.ts`.

### 32. Dashed strokes and marching ants

**Label:** enhancement · **Priority:** P2, rank 32 · **Effort:** M

**Problem.** Dashed and dotted lines are common in figures, and "marching ants" is a classic simple animation.

**Current.** There is no dash setting. The draw-on animation already uses `stroke-dasharray` with `pathLength=1` (`src/core/export/build-ir.ts:58-61`).

**Proposed.**

- A Style `strokeDash` setting: solid, dashed, dotted, or custom (a dash list in stroke-width units). Export it as `stroke-dasharray`.
- Optional new track: **dash offset**, exported as `stroke-dashoffset` keyframes, with a "Marching ants" preset.
- Conflict with draw-on: when a draw track exists, turn off the dash field and show a note, because both use the dash properties.
- Persistence: schema plus a version bump.

**Acceptance.**

- A dashed stroke exports and renders the same.
- Marching ants loop smoothly.
- The draw-on conflict is handled in the UI.
- Snapshot tests.

**Files.** `src/core/model/types.ts`, `src/components/panels/Inspector.tsx`, `src/core/export/build-ir.ts`, `src/core/animation/types.ts`, `src/core/animation/sample.ts`, `src/core/animation/presets/index.ts`, schema and migrations.

### 33. Animate stroke width

**Label:** enhancement · **Priority:** P2, rank 33 · **Effort:** S/M

**Problem.** A pulsing outline, or a line that thickens, is a simple and common effect. Scaling the shape distorts the whole shape instead.

**Current.** Stroke width can't be animated (`src/core/animation/types.ts:14`).

**Proposed.**

- A `strokeWidth` track with numeric keyframes, blended linearly, exported as CSS `stroke-width` in `@keyframes` (animatable in every engine).
- Its rest value is the static stroke width.
- Hidden for groups.
- Persistence: schema plus a version bump and a fixture.

**Acceptance.** The preview matches the export. Sample, export and persistence tests.

**Files.** `src/core/animation/types.ts`, `src/core/animation/sample.ts`, `src/core/export/build-ir.ts` (`stopFor`), `src/components/timeline/KeyframeEditor.tsx`, `src/components/timeline/labels.ts`, `src/core/persistence/schema.ts`, `src/core/persistence/project-file.ts`.

---

## P3

### 34. Start from an example; first-run hint

**Label:** enhancement · **Priority:** P3, rank 34 · **Effort:** S · **Related:** #8

**Current.** Done: an empty project shows a welcome panel with examples to open (#39, `src/components/project/Welcome.tsx`), and **Project ▾ → New from example** and **Help ▾ → Open an example** open one as a new project. Help lists the example projects rather than linking `/examples`, which is now the export test page.

**Problem.** A blank canvas gives no hint of how animating works. The example documents exist (`src/core/export/fixtures.ts`) but can only be viewed on `/examples`.

**Proposed.**

- **Project ▾ → New from example ▸** lists a few curated fixtures and loads them as a new project. Open it as a copy, so the project gets a new id.
- On first launch, show a one-line, dismissible hint on the empty canvas: "Draw a shape, then pick a preset in the timeline".
- Link `/examples` from the Help button.

**Files.** `src/components/project/ProjectMenu.tsx`, `src/core/export/fixtures.ts`, `src/components/canvas/Canvas.tsx`.

### 35. Easier artboard settings

**Label:** enhancement · **Priority:** P3, rank 35 · **Effort:** S

**Problem.** Artboard and grid settings only appear in the Inspector when nothing is selected. There are no size presets, and resizing the artboard doesn't help fit the content.

**Proposed.**

- **Project ▾ → Document settings…**, always reachable.
- Size presets: 400×300, square 512, 16:9 1280×720, and icon sizes 24 and 48.
- **Fit artboard to content** (with padding), which moves the content so it starts at the margin.
- Optional: an anchor for resizing.

**Files.** `src/components/panels/ArtboardSettings.tsx`, `src/core/model/settings.ts`, `src/components/project/ProjectMenu.tsx`, `src/editor/commands.ts`.

### 36. More presets, with options

**Label:** enhancement · **Priority:** P3, rank 36 · **Effort:** S/M

**Problem.** The presets are Spin, Pulse, Squash, Bounce, Fade in, Slide in, Shake and Draw on. There's no way out (fade out, slide out), no pop-in, and no options: Slide in always comes from x −60. There's no description or preview either.

**Proposed.**

- Add Fade out, Slide out, Pop in (scale 0 → 1.1 → 1), Float (a gentle y bob) and Wobble (rotate ±).
- Optional parameters per preset: direction, distance, amount. Apply them from a small form after choosing.
- A one-line description on each menu item.

**Files.** `src/core/animation/presets/index.ts`, `src/components/timeline/PresetMenu.tsx`, plus a fixture and snapshot for each new preset.

### 37. Say when grouping changes the stacking

**Label:** enhancement · **Priority:** P3, rank 37 · **Effort:** S

**Problem.** Grouping layers that aren't next to each other moves the group to the top member's position. So a lower member can jump above layers in between and hide them. This happened in the usability test: the eyes vanished behind the head. Other editors behave the same way, but there's no feedback.

**Proposed.** When grouping changes the relative order of non-members, show a status notice: "Grouped layers moved up to _Mouth_'s position. Undo to revert." Alternatively, offer "Group in place", which keeps the bottom member's position.

**Files.** `src/editor/commands.ts`, `src/core/model/tree.ts` (`group`), `src/components/project/Notices.tsx`.

### 38. Convert a shape to a custom path

**Label:** enhancement · **Priority:** P3, rank 38 · **Effort:** S/M

**Problem.** You can't reshape a star or rectangle point by point. Primitives become editable paths only through Combine, which needs two shapes or more (`src/editor/commands.ts:459`).

**Proposed.** **Convert to custom shape**, in the Inspector and the Layers header, turns a shape into a `path` using the shape's outline (the same code Combine uses). It keeps the style, transform and animation. Draw-on still works.

**Files.** `src/core/model/combine.ts`, `src/editor/commands.ts`, `src/components/panels/Inspector.tsx`, `src/components/panels/LayersPanel.tsx`.

### 39. More export options

**Label:** enhancement · **Priority:** P3, rank 39 · **Effort:** S/M

**Problem.** The export always has a fixed `width` and `height`, is always pretty-printed, and always includes the background rect when there is one.

**Proposed.** Options in the Export dialog, remembered per project:

- **Responsive**: leave out `width`/`height` and keep the `viewBox`.
- **Minify**.
- **Leave out background**.
- **Download a preview HTML page**, reusing `src/core/export/fixture-pages.ts`.

**Files.** `src/core/export/emitters/types.ts` (`ExportOptions`), `src/core/export/build-ir.ts:71,119-130`, `src/core/export/serialize-svg.ts`, `src/core/export/css.ts`, `src/components/project/ExportDialog.tsx`.

### 40. Drag and drop project files

**Label:** enhancement · **Priority:** P3, rank 40 · **Effort:** S

**Problem.** Opening a `.primo.json` file always goes through Project ▾ → Open project file….

**Proposed.**

- A window-level `dragover` and `drop` handler that shows an overlay ("Drop to open") and reuses the Open project file path, including its confirm and validation.
- Ignore drops on the Layers panel, which already handles its own drag and drop.

**Files.** `src/components/project/ProjectMenu.tsx` (pull out the open-file function), `src/components/Editor.tsx`.

### 41. Static opacity on groups

**Label:** enhancement · **Priority:** P3, rank 41 · **Effort:** S

**Problem.** A group's opacity can be animated, but not set statically, so fading a whole group means editing every child.

**Proposed.**

- An `opacity` on groups, shown in the Inspector and exported as `opacity` on the outer `<g>`.
- The animated opacity multiplies with it, as for shapes.
- Persistence: a version bump.

**Files.** `src/core/model/types.ts`, `src/components/panels/Inspector.tsx`, `src/core/export/build-ir.ts`, schema and migrations.

### 42. Easing presets and `steps()`

**Label:** enhancement · **Priority:** P3, rank 42 · **Effort:** M

**Problem.** There are only the 5 named CSS easings plus a custom curve. Common curves like back and cubic aren't one click away, and you can't make flip-book or ticking motion with `steps()`.

**Proposed.**

- Named bezier presets in the easing editor (easeOutBack, easeInOutCubic, easeOutQuint, …). They are stored as bezier values, so no schema change is needed.
- A `steps` easing (`{kind: "steps", n, position}`) exported as `steps(n, jump-…)`, with a matching branch in the sampler (`src/core/animation/sample.ts`) so the preview stays exact.
- Persistence: a version bump for `steps`.

**Files.** `src/core/animation/types.ts`, `src/core/animation/easing.ts`, `src/core/animation/sample.ts`, `src/components/timeline/EasingEditor.tsx`, schema and migrations.

### 43. Playback speed, frame step and onion skin

**Label:** enhancement · **Priority:** P3, rank 43 · **Effort:** M

**Problem.** Fast motion is hard to judge at full speed, and there's no way to see neighbouring poses while editing.

**Proposed.** All editor-only, never exported:

- A **Speed** menu (0.25×, 0.5×, 1×, 2×) that scales the clock.
- **Frame step** with `,` and `.` (1/60 s, or 1% with Shift).
- **Onion skin**: faint copies of the selected node at the previous and next keyframe times, sampled with `nodeValueAt`. They're kept out of the export IR.

**Files.** `src/store/playback-store.ts`, `src/editor/animation-clock.ts`, `src/components/timeline/Transport.tsx`, `src/components/canvas/SceneView.tsx`, `src/editor/keymap.ts`.

### 44. Drop shadow and blur

**Label:** enhancement · **Priority:** P3, rank 44 · **Effort:** M

**Problem.** Adding depth to rough figures, or a blur-in entrance, isn't possible today.

**Proposed.**

- `effects: {shadow?: {dx, dy, blur, color}, blur?: number}` on Style.
- Export it as a `<filter>` in `<defs>` (`feDropShadow`, `feGaussianBlur`) with namespaced ids.
- Later: animate the blur with CSS `filter: blur()` on the element.
- Persistence: a version bump.

**Files.** `src/core/model/types.ts`, `src/components/panels/Inspector.tsx`, `src/core/export/build-ir.ts`, `src/core/export/ir.ts`, schema and migrations.

### 45. Freehand pencil

**Label:** enhancement · **Priority:** P3, rank 45 · **Effort:** M · **Depends on:** #29 (pen curves) for smooth-point editing afterwards

**Problem.** Quick sketchy shapes and scribbles.

**Proposed.**

- A Pencil tool that records pointer samples, simplifies them (Ramer–Douglas–Peucker) and fits cubic Béziers to make a `path`.
- A smoothing setting.
- Closes the path if it ends near its start.

**Files.** `src/editor/tools/pencil.ts` (new), `src/editor/tools/index.ts`, `src/core/geometry/bezier.ts`.

### 46. Gradient handles on the canvas

**Label:** enhancement · **Priority:** P3, rank 46 · **Effort:** M

**Problem.** A gradient's angle, centre and radius can only be set by typing numbers. (Gradient strokes, the other half of this item, are done: decision 22 in the implementation plan.)

**Proposed.**

- When the fill or stroke is a gradient, show handles on the canvas: the linear start and end points, or the radial centre, radius and focus. Dragging them updates the model. A stroke's gradient spans the bounds grown by half the stroke width, so its handles sit on that box.

**Files.** `src/components/canvas/overlays.tsx`, `src/core/model/paint.ts`, `src/editor/paint.ts`.

### 47. PNG, GIF and video export

**Label:** enhancement · **Priority:** P3, rank 47 · **Effort:** L · **Depends on:** #24 (single-file SVG)

**Problem.** Chat apps, slides and social sites can't play SVG and CSS animations.

**Proposed.**

- **PNG** of the current frame at 1×, 2× or 4×: load the single-file SVG into an `<img>`, draw it on a canvas, then `toBlob`.
- **GIF or WebM** of one loop:
  - Step the clock frame by frame and render each frame the same way.
  - Encode WebM with `MediaRecorder` on `canvas.captureStream()`, or GIF with a small encoder.
- The export dialog needs a binary file type, because `ExportFile.content` is a string today.

**Files.** `src/core/export/emitters/types.ts`, new code in `src/components/project/`, `src/components/project/ExportDialog.tsx`, `src/editor/animation-clock.ts`.

### 48. Basic SVG import

**Label:** enhancement · **Priority:** P3, rank 48 · **Effort:** L

**Problem.** You can't trace over, or reuse, existing SVG art. This is currently a stated non-goal (`docs/IMPLEMENTATION_PLAN.md:35`). Revisit before starting.

**Proposed.**

- Import `.svg` using `DOMParser`.
- Map `rect`, `circle`, `ellipse`, `line`, `polygon`, `polyline` and `path` (through `src/core/geometry/path-data.ts`) into registry shapes, with fill, stroke and transform. Turn `<g>` into groups.
- Skip anything unsupported and report what was skipped.
- Never run scripts. Sanitise the input.

**Files.** `src/core/persistence/svg-import.ts` (new), `src/components/project/ProjectMenu.tsx`, tests with sample files.

### 49. Motion along a path

**Label:** enhancement · **Priority:** P3, rank 49 · **Effort:** L

**Problem.** Moving something along a curve (a ball on an arc, a car on a road) needs many translate keys today.

**Proposed.**

- A motion-path track: choose a path node, then keyframe the **distance** along it (0–100%).
- Export it as CSS `offset-path: path("…")` and `offset-distance` keyframes, optionally with `offset-rotate: auto`.
- **Check browser support first.** `offset-path` on SVG elements, and how it combines with the existing `translate` property and `transform-box`, differ between engines. If export can't be exact, this item goes against the export rule and should be dropped.

**Files.** `src/core/animation/types.ts`, `src/core/animation/sample.ts`, `src/core/export/build-ir.ts`, `src/core/export/css.ts`, `src/components/timeline/*`, schema and migrations.
