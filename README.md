<p><img src="public/logo.svg" alt="" width="72" height="72"></p>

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

Primo runs entirely in your browser. Projects are autosaved in the browser (IndexedDB), and there is no backend.

## Starting out

An empty project shows a short welcome over the canvas, with four examples to start from (Volleyball, Fetch, Beach
and Reading), each playing as its exported SVG. Clicking one opens it as a new project; the same examples are under
_Project → New from example_ and _Help → Open an example_. The welcome goes away once the project has a layer, or while a drawing tool is picked.
The examples are project files in `src/core/examples/`, loaded only when shown.

Primo is made for a desktop browser. On a phone or a small tablet (narrower than 768 px, or a touch screen narrower
than 1024 px) it shows a page with the examples playing, a _Copy link_ button to take the address to a computer, and
_Open the editor anyway_, which holds until the tab is closed. The editor doesn't start behind that page, so nothing is
saved. Turning a tablet to landscape opens the editor; once open, it stays open.

## Drawing shapes

The toolbar has **Select (V)**, **Hand (H)**, **Shape**, **Line (L)**, **Text (T)** and **Pen (P)**. The closed shapes
(rectangle, rounded rectangle, ellipse, circle, triangle, polygon, star and cylinder) share the **Shape** button: its ▾
opens the list, and the button itself draws with the last shape you picked. Their shortcuts (R for the rectangle, O for
the ellipse) still work, and switch the button too. Drag on the artboard to draw; Shift makes it square or round.

Press **?** (or _Help → Keyboard shortcuts_) for every shortcut. The **Help** menu also opens the examples, links to this repository, opens a
new issue with your Primo version and browser filled in (nothing about your project), and shows the version under
_About Primo_.

## Moving around the canvas

- **Hand (H):** drag anywhere on the canvas to move the view. It never selects or changes shapes.
- **Space or middle mouse button:** hold Space and drag, or drag with the middle button, to move the view from any
  tool, without switching tools. A half-drawn pen path or a point edit carries on afterwards. A quick tap of Space
  still plays and pauses.
- **Ctrl/⌘ + mouse wheel** or a **trackpad pinch** over the canvas zooms the canvas (not the page) smoothly, keeping
  the point under the pointer where it is. A plain wheel scrolls, and Shift + wheel scrolls sideways.
- The artboard has empty space around it, so the view can move even when the artboard fits the window. The space
  stretches to take in layers placed outside the artboard, so you can always scroll to them. **Fit**
  (Ctrl/⌘+0) zooms to fit and re-centers the artboard; the zoom buttons (Ctrl/⌘ + and −) step through fixed levels
  and keep the middle of the view where it was. **Zoom to selection** (Shift+2, or the button beside Fit) fills the
  view with the selected layers.
  In a narrow window the zoom buttons fold into one menu, which shows the zoom (for example **54% ▾**).
  The view isn't part of the project: it isn't saved and isn't undone.

## Arranging the panels

- Drag the inner edge of the **Layers** panel or the **Inspector** to make it wider or narrower, or focus the edge and
  use ← and → (Shift for bigger steps, Home and End for the narrowest and widest). The canvas always keeps at least
  240 px; in a narrow window both panels give way.
- Collapse a panel to a thin strip with the arrow button in its header, by double-clicking its edge, or with Enter on
  the focused edge. The strip's button opens it again. A field you were editing keeps its change.
- The timeline works the same way from its top edge (see [Animating](#animating)).
- Panel sizes aren't saved: every load starts with the default sizes and all panels open.

## Text

- **Text (T):** click to place a line of text and type it straight away; drag instead to size it to the box. Enter, or
  a click anywhere else, finishes; Escape takes the typing back.
- **Double-click** selected text (or press **Enter**) to change it on the canvas. The Inspector edits the text too,
  along with its font size, font (sans serif, serif, monospace or the system UI font), weight and anchor.
- The **anchor** is the end that stays put: with Start, a longer text grows to the right. Resizing with the handles
  scales the font evenly.
- Text is one line. Typing it blank (on the canvas or in the Inspector) deletes it once you finish; Undo brings it
  back. It can't be drawn on or combined.

## Drawing custom shapes

- **Pen (P):** click to add corner points; they snap to the grid (hold Alt to place freely, Shift to keep a segment at
  a multiple of 45°). Press and **drag** to pull curve handles out of the new point: the outgoing handle follows the
  pointer and the incoming one mirrors it, so the curve runs smoothly through the point. Hold **Alt** while dragging
  to move the outgoing handle alone, for a sharp turn; **Shift** keeps the handle at a multiple of 45°. Handles don't
  snap, and dragging back onto the point drops them. Click the first point again or press **Enter** to close the
  shape; double-click to end an open line. **Backspace** removes the last point and **Esc** throws the shape away.
  The points aren't added to the document until the shape is finished, so the whole shape is one undo step.
- **Edit points:** double-click a custom shape (or select it and press **Enter**). Drag a point to move it, click an
  edge to add a point there, and press **Delete** to remove the selected point. **Double-click** a point (or
  **Alt+click** it) to turn a corner into a smooth point, with handles a third of the way to each neighbour, or a
  point with handles back into a corner with straight segments. Curve handles can be dragged too (they don't snap):
  dragging one handle of a smooth point turns the other with it, and **Alt**-drag moves it alone. **Alt**-drag an
  edge to bend it into a curve (an Alt-click on an edge adds no point). Drag one end of an open line onto its other
  end to close it (a ring shows when it will), or select a point and press **X** to cut the shape open there (cutting a line splits it in two).
  **Esc**, **Enter** or a click elsewhere finishes. Each change is one undo step, and editing works
  on rotated, scaled and grouped shapes.
- **Open or close** a custom shape with the Inspector's **Closed** box (one per piece). Closing joins the last point to
  the first (merging them if they're on the same spot) and needs at least 3 points; opening removes that segment. The fill isn't changed either way.
- Custom shapes can hold curves, several pieces and holes (even-odd fill). Curves come from the pen, from point
  editing, and from combining shapes.

## Gradients

- A shape's fill and stroke are solid colors by default. The Inspector's **Fill type** and **Stroke type** switch each
  to a **Linear** or **Radial** gradient (and back), keeping its colors: a solid color becomes a gradient from that
  color to a lighter one, and a gradient becomes its first stop's color. When both are gradients, each has its own
  editor, the stroke's under the fill's (screen readers hear its fields as "Stroke Angle" and so on).
- The bar shows the gradient's **stops**. Click the bar to add a stop there (and drag it straight away), drag a stop
  to move it, or focus one and use ← → (Shift for 10%) and **Delete**. The fields below edit the selected stop's color,
  opacity and position; a gradient has 2 to 16 stops. Two stops at the same position make a hard edge.
- **Linear:** the **Angle** runs clockwise from left → right (0°; 90° is top to bottom), with presets for the eight
  directions. The gradient always spans the shape at that true angle, whatever its proportions, corner to corner.
- **Radial:** **Center**, **Radius** and **Focus** (an off-center highlight) are percentages of the shape's box; the
  radius is a percentage of its longer side. **Spread** says what's past the last stop: _Pad_ keeps its color,
  _Reflect_ mirrors the gradient and _Repeat_ starts it again.
- A stroke's gradient spans the shape's box grown by half the stroke width on every side, so it covers the whole
  stroke, and a straight line still has a box to lay it across: on a horizontal line, 90° shades from its top edge to
  its bottom one. Draw-on works with a gradient stroke, and so does text.
- With several shapes selected, setting a color changes only those whose fill (or stroke) is solid, and a gradient
  edit only those with a gradient: one never replaces the other.
- Gradients turn and scale with the shape, and with its animation.
- Each change is one undo step.

## Copying and lining up

- **Copy** (Ctrl/⌘+C), **Cut** (Ctrl/⌘+X) and **Paste** (Ctrl/⌘+V) work on the selected layers, with everything
  inside them: geometry, style and animation. Paste goes just above the topmost selected layer, in its group, or at the
  top with nothing selected, and selects what it pasted. Each paste steps 10 units further from the original;
  **Ctrl/⌘+Shift+V** pastes in place. After a cut, the first paste goes back where the layers were.
- Copied layers keep their place on the artboard wherever they're pasted, even out of or into a rotated or scaled
  group, and their moves (translate keyframes) go the same way on the artboard. Rotate and scale keyframes are kept
  as they are. The animation of a group they were taken out of doesn't come with them, but its hidden or locked state
  does.
- Copied layers also go on the system clipboard, so they can be pasted into Primo in another tab. Once
  something else has been copied, Ctrl/⌘+V pastes no layers. In Safari, copying may stay within the tab.
- Locked layers can be copied but aren't cut.
- The Inspector's **Align** buttons line up the selected layers' left edges, centers, right edges, tops, middles or
  bottoms, by what you see (rotated shapes and groups by their outline on the artboard). One layer aligns to the
  artboard. With three or more, **Distribute** spaces them so the gaps between them are equal, keeping the outermost
  two in place. Locked layers don't move, though when aligning they still count towards the selection's edges.

## Combining shapes

- Select two or more shapes (or a group: its visible, unlocked shapes count) and open **Combine** in the Layers
  header:
  - **Union** merges them into one outline.
  - **Subtract** cuts all the others out of the bottom one.
  - **Intersect** keeps only where they all overlap.
  - **Exclude** keeps where an odd number of them overlap, so overlaps become holes.
- The result is one custom shape, with holes and separate pieces where needed, in the topmost shape's place and with
  the bottom shape's style. It can be moved, resized, restyled, animated (including draw-on) and point-edited like any
  custom shape. Curves stay curves: a circle's edge is still a few smooth segments.
- Combining is destructive: the shapes' own settings (corner radius, star points…) and their animations are gone,
  though **Undo** brings them back in one step. If any of them, or a group left empty, was animated, Primo asks first.
  It also asks when the shapes are in different groups and one is animated: the result goes into the topmost shape's
  group, so a piece can start or stop following that animation.
- Only areas count, and stroke width is ignored. Lines and text are left out, and so are unfilled custom shapes with no closed
  piece; a filled custom shape's open pieces count as the browser fills them, closed by a straight line. If nothing
  would be left (shapes that don't overlap, intersected), or the shapes can't be combined, they are left as they were
  and a notice says why.
- A custom shape that crosses itself, or whose pieces cross each other (a star drawn in one stroke, say), may combine
  slightly differently from how the browser fills it; plain shapes with holes are exact. A scaled shape's stroke keeps its width as a number, so it can look thinner or thicker
  afterwards.

## Animating

- Select a layer. The **timeline** shows a row per property it can animate (move, rotate, scale, opacity, and for
  shapes fill, stroke and draw-on). **Presets** fills in a ready-made animation you can then edit.
- With nothing selected, or several layers, the timeline shows **all layers**: a row per animated layer (and the groups
  holding one), with a bar from its delay to its end and its keyframes, so you can see when things happen relative to
  each other. Click a row, or a keyframe, to open that layer's tracks; **← All layers** goes back, keeping the
  selection. Collapsing a group, here or in the Layers panel, sums it up in one row.
- In that overview, drag a layer's bar to change when it starts (its delay), or drag the bar's end to change how long it
  lasts; the keyframes stretch with it. With a bar focused, the arrow keys move it and Alt+arrows change its length
  (Shift for 10×). A collapsed group's dashed bar stands for several layers, so it can't be dragged.
- **Stagger…** starts two or more selected animated layers one after another: a set time apart, or each when the one
  before it ends, top layer first or in the order you selected them. Only their delays change, in one undo step.
- Move the playhead by pressing or dragging on the ruler, then press ◆ on a row to add a keyframe there. It holds the
  value the property has at that moment; edit the value, position and easing in the Inspector. Drag a keyframe to move
  it; with it focused, arrow keys nudge it and Delete removes it.
- A scale keyframe has an X and a Y factor. With **Same X and Y** ticked (the default when they match) one field sets
  both; untick it to squash or stretch along one axis, or use a negative factor to flip. Scale is centered on the
  layer and follows the screen's axes, so a rotated shape squashes along the screen's vertical, not its own. The
  **Squash** preset flattens a layer to 30% of its height and back (two eyes in a group make a squint).
- A fill or stroke keyframe on a gradient holds a color and opacity for each stop, edited stop by stop; the stops'
  positions, angle and circle don't animate. Adding or removing a stop gives each keyframe a value for it or drops that
  stop's value. Switching a fill or stroke between solid and gradient removes its animation, after asking (linear ↔
  radial keeps it).
- The Inspector's **Animation timing** section sets duration, delay, iterations, direction, fill mode and easing
  (named, or a custom curve with two handles). These map one-to-one onto the exported CSS.
- **Auto-key** (the red ● button next to Loop) lets you animate by posing: move the playhead, then drag the selected
  layer where it should be. The canvas stays on that frame and the handles sit on the shape as it is drawn there.
  Moving keys the move track, the rotate knob keys rotate, and the resize handles key scale (about the layer's center,
  as the animation scales, so both sides move). Arrow keys key the move track too; a run of them at one moment is one
  undo step. With a shape selected, the Inspector's fill, stroke and opacity show that frame, and changing them keys
  fill, stroke and opacity. Opacity keys scale the resting opacity, so they can only lower it. Stroke width, size,
  position fields and gradients still change the resting pose. A property with no track yet gets one starting from
  the resting value at 0%, so the motion starts there. Each drag or field edit is one undo step, track included. Groups
  work the same for move, rotate and scale. Before the delay or after the end, it keys the first or last frame (the one
  the canvas shows), and right at the end of a cycle it keys 100%. Auto-key isn't saved, and the export is the same CSS
  as for keyframes added by hand. On a layer with a resting rotation, animated scale stretches along the screen's axes
  (see above), so the handles show an upright box.
- **Space** plays and pauses, when it comes back up (held down, it pans the canvas instead). The preview runs the same
  CSS that export writes, in your browser. With Auto-key off, editing (any press on the canvas, or picking a tool)
  shows the resting pose, so handles match what you see.
- **⏮** (or **Home**) goes back to 0 s. While paused it shows the first frame; while playing, the animation restarts
  from the beginning and keeps playing.
- Drag the timeline's top edge to make it taller or shorter (or focus the edge and use ↑ and ↓). Collapse it to its
  header row with its arrow button or by double-clicking the edge; go to start, play, pause and presets still work there.
- The timeline's length follows the longest animation; an infinite one counts one full loop (one cycle, or two when
  its direction alternates). Loop playback wraps the longest one cleanly, but shorter loops of other lengths may be cut
  part way through a cycle at the wrap. Type a length to override it.

## Exporting

Press **Export…** in the toolbar. Choose a format, a file name, and whether to include a `prefers-reduced-motion` block
(on by default: visitors who ask for less motion see the still, resting pose). The dialog previews each file; copy it or
download it.

**Animated SVG (single file)**, the default, is one `.svg` with its animation in a `<style>` inside it. It animates on
its own: open it in a browser, or use it wherever an image goes:

```html
<img src="my-logo.svg" alt="My logo" />
```

It works the same in `<object>` or pasted inline into HTML. A drawing with nothing animated is a plain SVG.

**SVG + CSS** writes the same SVG and its CSS as two files, for keeping the animation in your own stylesheet. Paste the
SVG markup **inline** where the drawing should appear and load the CSS on the same page:

```html
<link rel="stylesheet" href="my-logo.css" />
…
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" …>…</svg>
```

An external stylesheet can't reach an SVG loaded with `<img src>` or CSS `background-image`, so the drawing would show
its resting pose and never animate: use the single file there. In React, paste the markup into a component (renaming
attributes such as `class` to `className`, or using `dangerouslySetInnerHTML`) and import the CSS file.

Class and keyframe names start with `primo-<project id>-`, so exports from different projects can share a page. Use
_Open project file as a copy_ (below) to give a copy of a project its own names.

Text exports as a plain `<text>` element. Fonts aren't embedded: it uses one of the viewer's own generic fonts (sans
serif, serif, monospace or the system UI font), so letter shapes and widths can differ slightly between systems. The
anchor (Start, Middle or End in the Inspector) is the end that stays put if the text comes out wider or narrower.

Gradient fills and strokes go in a `<defs>` at the top of the SVG, with ids that start with `primo-<project id>-` too
(`…-fill` or `…-stroke`). Their colors
are attributes in the SVG, so a drawing with gradients still looks right without the CSS (in an `<img>`, say); the CSS
only animates their `stop-color` and `stop-opacity`. Gradient ids are shared by the whole page: pasting the same SVG
twice is fine, but if the first copy is inside an element with `display: none`, some browsers then draw the other
copies without their gradient.

## Saving and project files

- **Autosave:** the open project is saved in this browser half a second after each change, and when you leave the
  page. A copy of the last changes also goes to `localStorage` (`primo:unsaved`) as the page closes, in case the page
  goes before the save finishes; the next start puts it back. Reloading reopens the last project you worked on. Undo
  history isn't saved. Next to the project name, _Saving…_ turns into _Saved_ once a change is kept; _Not saved_ means
  saving is failing, and clicking it shows why.
- **Renaming:** click the project name in the toolbar and type. Enter (or clicking away) keeps it, Esc cancels, and an
  emptied name keeps the old one.
- **Several projects.** _Project → Projects…_ lists the projects saved in this browser, newest first, with a thumbnail:
  open, duplicate, rename or delete them, or start a new one. Deleting asks first, and can be undone until the dialog
  closes; the open project can't be deleted. If there's no last project to reopen, the dialog opens on start.
- **New and Open never replace anything.** _New project_ starts another project (saved once you change it), once
  the open one is saved; if it can't be saved (storage full), it stays open and a message says so. _Open project file…_ adds a file as a new project, keeping its project id, so exported class names
  stay the same; _Open project file as a copy…_ (and _Duplicate_) gives it a new project id, so its exported CSS can sit next to the
  original's on one page.
- **Project files:** _Project → Download project file_ downloads `<name>.primo.json`. Browser storage can be cleared, so
  download a project file for anything you want to keep. The toolbar's _Export…_ is only for the SVG.
- **Two tabs:** each tab saves the project it has open. If both have the same project open, the last change made in
  either tab wins. Reloading opens the project the last tab saved.
- **Projects from earlier versions** (kept in `localStorage` under `primo:project`) are moved into the database on
  first start, as they are, and the old key is removed once that worked. If an old-version tab saves it again later,
  the copy already moved in is kept as it is (it may have been edited since) and the key is just removed. If there's
  no room to move it in, it is opened anyway and moved in once it can be saved. Old `primo:project:backup` keys are
  left in place.
- **If a saved project can't be read** (for example, it was saved by a newer version), it is left as it is: opening
  it says why and offers its data as a download.
- **If storage is full or disabled,** Primo shows a warning and keeps working; download the project file (_Project → Download project file_) to keep a copy.
  Without any storage, projects are kept only until the page closes.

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
  app/          Next.js shell: the editor page and /examples (the export fixtures)
  components/   React UI
  core/         Pure TypeScript: model, shapes, geometry, export, persistence
```

`src/core` must stay free of React, Next and DOM APIs. ESLint enforces this, so everything that decides
what gets exported can be unit-tested in Node.

## Manual checklist

Automated tests cover the model, export and most of the UI, but drawing and animation also need checking by eye. Run
through this list in Chrome, Firefox and Safari (or WebKit) before a release, and for any change to the canvas, the
timeline or export. Start from a new project (_Project → New project_).

**Starting out**

- [ ] With site data cleared, the editor opens on the welcome, and the four example cards play. With the system's
      reduce-motion setting on, the cards are still and play while hovered or focused.
- [ ] Each example opens as a new project (from a card and from _Project → New from example_) and plays as its
      card did when you press Space. The project you were on is still in _Projects…_.
- [ ] In the device toolbar (iPhone SE, iPad Mini) and on a real phone, the small-screen page shows instead of the
      editor, its examples play (still with reduce-motion on), and _Copy link_ copies the address. _Open the editor
      anyway_ opens the editor, and still does after a reload. An iPad Mini turned to landscape opens the editor.

**Drawing and editing**

- [ ] Each shape in the toolbar's **Shape ▾** menu (rectangle, rounded rectangle, ellipse, circle, triangle, polygon,
      star, cylinder), and the line, draws by dragging, in any direction; Shift makes it square or round (a line snaps
      to 45°). Picking a shape from the menu, or by its shortcut, makes it the Shape button's; the menu works with ↓,
      the arrows, Enter and Esc.
- [ ] **Text** (T): a click places "Text" ready to type over, right on the canvas; a drag sizes it to the box. Double-
      clicking selected text (or Enter) edits it again: the field sits exactly over the text, rotated and zoomed with
      it. Enter or a click elsewhere keeps the typing, as one undo step; Escape takes it back. The selection box fits
      the letters (top of the tallest to bottom of the lowest) in Chrome, Firefox and Safari, and a click between
      letters selects it. The corner handles scale it evenly; the Inspector changes its text, font size, font, weight
      and anchor, and with Start (End) anchoring, a longer text grows to the right (left). It moves, rotates and
      animates like any shape, and exports looking the same.
- [ ] With **Snap** on in the artboard settings, drawing, moving and resizing snap to the grid; Alt (or turning Snap
      off) places freely.
- [ ] Click, Shift-click and a marquee drag select shapes. Arrow keys nudge them (Shift for a larger step).
- [ ] Drag to move; drag a handle to resize (Shift keeps the proportions); drag the rotate handle (Shift steps by 15°).
- [ ] The Inspector changes position, size, rotation, fill, stroke, stroke width and opacity, and a polygon's sides or a
      star's points.
- [ ] The Inspector switches a fill between solid, linear and radial. Stops can be added (click the bar), dragged,
      recolored, faded and removed. A linear gradient follows its angle on a wide shape and on a rotated one; a radial
      one follows its center, radius and focus, and _Reflect_ and _Repeat_ show rings. Each change undoes in one step.
- [ ] The same for a stroke, with the fill a gradient too: the two editors don't affect each other, and dragging a
      stop on one bar while a field of the other has focus undoes in one step. A horizontal line's stroke at 90°
      shades across the line. A drawn-on path with a gradient stroke draws on.
- [ ] **Combine** in the Layers header: Union, Subtract, Intersect and Exclude on overlapping shapes (including rotated
      ones and ones in groups) give one shape exactly where the originals were, with holes where expected. It undoes
      in one step, asks first if an animation would be lost, and says so if nothing would be left.
- [ ] The pen draws a closed shape and an open line; double-clicking a custom shape edits its points (see
      [Drawing custom shapes](#drawing-custom-shapes)).
- [ ] With **Auto-key** on and the playhead at 0.5 s of a 1 s animation, dragging a shape keys its move at 50%;
      playing passes through the dropped spot, and the exported SVG does the same. The knob and handles key rotate and
      scale, fill/stroke/opacity in the Inspector key those tracks, and one undo removes a key with the track it made.
      With Auto-key off, a press shows the resting pose as before.
- [ ] Dragging while placing 4 pen points and clicking the first draws a smooth closed blob, and the exported SVG
      looks the same. Double-clicking a point in point editing makes it smooth and then a corner again; Alt-dragging
      a handle breaks the link and Alt-dragging an edge bends it.
- [ ] Ctrl/⌘+C then Ctrl/⌘+V pastes an animated shape, and a group, 10 units off with the same look and animation;
      pasting again steps further, Ctrl/⌘+Shift+V pastes in place, and Ctrl/⌘+X then Ctrl/⌘+V puts it back. A shape
      copied out of a rotated group pastes where it was. Copying in one tab and pasting in another works. Ctrl/⌘+C in
      a text field, or with page text selected, still copies the text.
- [ ] **Align** lines up two shapes of different sizes on each edge and middle, rotated shapes by their outline; one
      shape aligns to the artboard. **Distribute** gives equal gaps. Locked layers stay put.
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
- [ ] Holding Space shows a grab hand over the canvas; dragging then pans from any tool, and letting go doesn't play. A
      Space tap plays and pauses, and Space in a text field types a space. Ctrl/⌘ + wheel and a trackpad pinch zoom
      the canvas around the pointer, never the page (also in Safari), within 10%–800%; a plain wheel scrolls.
      Shift+2 and the toolbar button zoom to the selection.

**Animating**

- [ ] Each preset plays on a shape: the preview matches what you expect.
- [ ] Keyframes for move, rotate, scale, opacity, fill, stroke and draw-on can be added with ◆, dragged, and edited in
      the Inspector, including a keyframe's easing.
- [ ] Duration, delay, iterations (including infinite), direction, fill mode and easing (named and a custom curve) all
      change the preview.
- [ ] Space plays and pauses. Dragging on the ruler scrubs, and the shapes follow exactly.
- [ ] Open an example with nothing selected: the timeline lists every animated layer, and the bars and keyframes line
      up with what plays. Clicking a row opens its tracks, **← All layers** comes back, and playback stays smooth.
- [ ] In the overview, dragging a bar moves when that layer starts, and dragging its end changes how long it lasts; each
      drag undoes in one step, and a click without moving still opens the layer. Dragging stays smooth on Toller fetch.
- [ ] Select several animated layers and **Stagger…** them: they play one after another, and the export matches.
- [ ] ⏮ (and Home) go back to 0 s: paused, the first frame shows and it stays paused; playing, the animation restarts
      from the start and keeps playing. Undo history is unchanged.
- [ ] An animated group animates its shapes together, on top of their own animations.
- [ ] A fill or stroke keyframe on a gradient changes its stops' colors and opacity in the preview; adding a stop keeps
      the animation. Switching an animated fill or stroke between solid and gradient asks first, then removes that
      animation.

**Exporting and saving**

- [ ] **Export…** previews one `.svg` by default, and both files for SVG + CSS. Turning reduced motion off removes the
      `prefers-reduced-motion` block. Changing the file name renames the files. Copy and both kinds of download work.
- [ ] The default single-file `.svg`, opened directly and in an `<img>`, plays the same animation as the preview in
      every browser, and shows the resting pose with the system's reduce-motion setting on.
- [ ] Pasting the exported SVG inline into a plain HTML page with the CSS linked plays the same animation as the
      preview, in every browser. With the system's reduce-motion setting on, it shows the resting pose.
- [ ] Gradients (linear, radial, animated) look the same in Chrome, Firefox and Safari: the `gradient-*` examples
      below, with and without CSS. An exported SVG with gradients also looks right in an `<img>`.
- [ ] The same files work in a fresh React app.
- [ ] Reloading the page brings the project back. _Download project file_, then _New project_, then _Open project file…_ restores it
      as a second project; the first is still in _Projects…_, with a thumbnail.
- [ ] With a project from the previous version in `localStorage['primo:project']`, the first start opens it, and
      the key is gone afterwards.
- [ ] `pnpm build`, then serving `out/` with any static file server, runs the same app.

The export fixtures are a quicker cross-browser check of the exported CSS alone: with `pnpm dev` running, open
http://localhost:3000/examples (also part of the built site), which links to a page without CSS and a page with each
fixture's single-file export in an `<img>`. [`examples/`](examples/) holds the same pages as plain files.

## Docs

- [Contributing](CONTRIBUTING.md): setup, the rules the code follows, tests and the pull request checklist
- [Adding a shape](docs/ADDING_A_SHAPE.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Data model and editor state diagrams](docs/MODEL_AND_STATE.md)

## License

[MIT](LICENSE)
