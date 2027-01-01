# Adding a shape

Each kind of shape in Primo is one **shape definition**: a plain TypeScript object that says how the shape is stored,
drawn, resized and exported. Definitions live in `src/core/shapes/` and are collected in a registry. The toolbar, the
draw tools, the Inspector, project-file validation, the preview and export all read the registry, so a new shape needs
no changes anywhere else.

This guide adds an **arrow** as a worked example. It takes about 15 minutes from a fresh clone.

## Before you start

```bash
git clone <this repo> primo
cd primo
pnpm install
pnpm check     # typecheck, lint and tests should all pass before you change anything
```

## Rules every shape follows

- **Geometry is local and centered.** A shape's geometry describes it in its own frame, centered on (0, 0). Position,
  rotation and scale belong to the node's transform, never to the geometry. `bounds(g)` must be centered for any
  geometry the shape creates.
- **Geometry is plain JSON.** It is saved in project files, so keep it to numbers (and, if you must, arrays or
  objects of numbers, or strings from a fixed set, like a font). Every field gets a zod schema.
- **`src/core` is pure.** No React, Next or DOM APIs: ESLint rejects them. `toElement` returns a description of an SVG
  element (`{ tag, attrs }`), not a DOM node. Text is the one shape whose size needs a browser: `text.ts` measures
  through `setTextMeasurer`, which the editor points at a hidden SVG `<text>` (`src/editor/text-measure.ts`), and
  falls back to an estimate from the number of characters in tests and in Node. It measures only when the text is
  made or edited and stores the result in the geometry, so it's drawn the same everywhere.
- **Resizing changes geometry, not scale.** `resize(g, width, height)` returns geometry of that size, so strokes stay
  crisp.

## 1. Write the definition

Create `src/core/shapes/arrow.ts`:

```ts
import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { formatPoints } from "../geometry/num";
import type { Vec2 } from "../geometry/vec";
import { dragSize, length } from "./common";
import { defineShape } from "./types";

/** An arrow pointing right, filling its `width × height` box. */
export interface ArrowGeometry {
  width: number;
  height: number;
  /** Length of the head as a fraction of the width. */
  head: number;
}

/** The outline, starting at the tail's top corner and going clockwise. */
export function arrowPoints({ width: w, height: h, head }: ArrowGeometry): Vec2[] {
  const neck = w / 2 - w * head; // x where the head starts
  const shaft = h * 0.2; // half the shaft's thickness
  return [
    { x: -w / 2, y: -shaft },
    { x: neck, y: -shaft },
    { x: neck, y: -h / 2 },
    { x: w / 2, y: 0 },
    { x: neck, y: h / 2 },
    { x: neck, y: shaft },
    { x: -w / 2, y: shaft },
  ];
}

export const arrow = defineShape<ArrowGeometry>({
  type: "arrow",
  label: "Arrow",
  // Toolbar icon: SVG path data in a 24×24 box.
  icon: "M3 10h11V5l7 7-7 7v-5H3z",
  schema: z.strictObject({
    width: length(),
    height: length(),
    head: z.number().min(0.1).max(0.9),
  }),
  tools: [{ id: "arrow", label: "Arrow", group: "shape" }],
  fixedAspect: false,
  example: () => ({ width: 80, height: 40, head: 0.4 }),
  fromDrag: (dx, dy, { shift }) => ({ ...dragSize(dx, dy, shift), head: 0.4 }),
  bounds: (g) => centeredRect(g.width, g.height),
  resize: (g, width, height) => ({ ...g, width, height }),
  toElement: (g) => ({ tag: "polygon", attrs: { points: formatPoints(arrowPoints(g)) } }),
  supportsDraw: true,
  params: [{ key: "head", label: "Head", min: 0.1, max: 0.9, step: 0.05 }],
});
```

What each field does:

| Field              | Purpose                                                                                                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`             | Stored in project files and used in exported markup. Lowercase, unique, and never renamed once released (old project files would stop loading).                                                                                         |
| `label`, `icon`    | Shown in the toolbar and the Inspector.                                                                                                                                                                                                 |
| `schema`           | Validates geometry read from storage and imported files. Use `z.strictObject` so unknown keys are rejected, and `length()` from `common.ts` for sizes.                                                                                  |
| `tools`            | Toolbar entries that draw this shape. One is usual. A tool can set `shortcut` (a single unused key; `v`, `h`, `p`, `r`, `o`, `l` and `t` are taken), `defaults` merged over `fromDrag`'s result, and `group` (below).                   |
| `fixedAspect`      | `true` if the shape keeps its proportions (the circle; text). Resizing is then uniform and the Inspector shows one Size field.                                                                                                          |
| `example()`        | A typical, valid geometry. The contract tests and the Inspector tests use it.                                                                                                                                                           |
| `fromDrag`         | Geometry from a drag of `dx × dy` (signed). With `shift`, constrain it (`dragSize` squares it up).                                                                                                                                      |
| `bounds`, `resize` | Local bounding box, and geometry with a given size.                                                                                                                                                                                     |
| `toElement`        | One SVG element: `rect`, `circle`, `ellipse`, `line`, `polygon`, `polyline`, `path` or `text` (with its content in `text`). The helpers in `src/core/geometry/` format numbers (3 decimals) so exports diff cleanly.                    |
| `outline`          | Optional. The area as closed subpaths (curves allowed) in the same frame as `toElement`, for **Combine**; `filled` says whether the shape has a fill. Leave it out for shapes with no area. The contract tests check it fills `bounds`. |
| `supportsDraw`     | Whether the draw-on animation applies. It works on any element with a stroke; set `false` only if it would look wrong.                                                                                                                  |
| `defaultStyle`     | Optional style for new shapes. The line uses it to start with no fill.                                                                                                                                                                  |
| `params`           | Extra Inspector fields, each naming a geometry key: numbers by default (keep `min`, `max` and `step` in line with the schema), or `kind: "text"` and `kind: "choice"` for string fields.                                                |
| `sizeFields`       | Optional. `false` hides the Inspector's size fields, for a shape sized by one of its params (text, by its font size).                                                                                                                   |
| `refresh`          | Optional. Brings values derived from the others up to date after an Inspector edit (text measures itself again).                                                                                                                        |
| `hitBounds`        | Optional. `true` makes the shape clickable anywhere in its bounds, whatever its fill (text, between its letters).                                                                                                                       |
| `editShift`        | Optional. How far the center moves when an Inspector field changes the geometry, so the right part stays put (text keeps its anchored end).                                                                                             |
| `textParam`        | Optional. A `kind: "text"` param typed right on the canvas: when the shape is placed, on a double-click, or with Enter (text's content).                                                                                                |
| `vertices`         | Point-level editing. Only the pen's custom shape has it; leave it out.                                                                                                                                                                  |

A tool with `group: "shape"` is listed in the toolbar's **Shape ▾** menu rather than as a button of its own. Set it for
a closed primitive like the arrow; leave it out for a tool that works differently (the line and text have their own
buttons).

## 2. Register it

Add the definition to `BUILT_IN_SHAPES` in `src/core/shapes/index.ts`. The order is the toolbar order; keep `path`
(the pen's custom shape) last.

```ts
import { arrow } from "./arrow";

export const BUILT_IN_SHAPES: readonly AnyShapeDefinition[] = [
  rect,
  ellipse,
  circle,
  triangle,
  arrow,
  line,
  // …
  path,
];
```

That's all the wiring. Run `pnpm dev`: the arrow is in the toolbar's **Shape ▾** menu, draws by dragging, resizes with its handles, shows
a **Head** field in the Inspector, animates (including draw-on), and exports.

## 3. Test it

Run `pnpm test`. The **shape contract** in `src/core/shapes/registry.test.ts` runs against every registered shape, so
the arrow is already checked: a valid example, centered bounds, finite SVG attributes, a schema that rejects bad
values, `resize` and `fromDrag` filling the box in every drag direction, tool defaults, and params that point at
numeric fields. Other suites draw a shape with every toolbar tool and check every Inspector field.

Two existing tests will fail on purpose: `shape registry › lists every built-in shape and its tools` lists the shape
types in order, and `tool list and pointer mapping › groups the closed shapes into one Shape menu` lists the Shape
menu's tools. Add the arrow to both.

Then add a test of the shape's own output to `src/core/shapes/shapes.test.ts`, in the `path data snapshots` block:

```ts
import { arrow } from "./arrow";

it("arrow", () => {
  expect(arrow.toElement({ width: 100, height: 40, head: 0.3 })).toMatchSnapshot();
});
```

Run `pnpm test -u` to write the new snapshot, then **read it** in `src/core/shapes/__snapshots__/shapes.test.ts.snap`
and check the numbers make sense (for this one: the tip at `50,0`, the tail at `x = -50`). Commit the snapshot with
the shape. See [CONTRIBUTING](../CONTRIBUTING.md#snapshots) for when snapshots may change.

Finish with `pnpm check` and `pnpm format`.

## 4. Check it in a browser

With `pnpm dev` running:

1. Draw an arrow, with and without Shift. Drag it from right to left and bottom to top too.
2. Resize, rotate and group it. Change **Head** in the Inspector, then undo.
3. Give it the **Draw on** preset and play it. Export it and open the files in a page (see the Export dialog's how-to).
4. Use **Download project file**, start a new project, then **Open project file…**: the arrow comes back unchanged.

If your shape should appear in the cross-browser examples, add it to the `draw-every-shape` fixture in
`src/core/export/fixtures.ts`, run `pnpm test -u`, and review the changes to `src/core/export/__snapshots__/`. Then
check it at http://localhost:3000/examples in Chrome, Firefox and Safari.

## Changing a released shape

Saved projects contain the geometry, so a change must still accept what's already stored:

- **Adding a field:** make it optional in the schema (or give it a zod `.default()`), and treat a missing value as the
  old behavior.
- **Renaming or removing a field, or changing what it means:** this needs a new project-file version and a migration
  (`MIGRATIONS` in `src/core/persistence/project-file.ts`) that rewrites old files. Discuss it in an issue first.
