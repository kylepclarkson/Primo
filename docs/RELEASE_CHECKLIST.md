# Release checklist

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
fixture's single-file export in an `<img>`. `pnpm export:fixtures` writes the same pages to `examples/` as
plain files.
