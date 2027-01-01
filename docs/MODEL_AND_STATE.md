# Primo's data model and editor state

Diagrams of the document model and of how the editor's state flows, with the reason for each relationship. They go
with [How Primo works](ARCHITECTURE.md). The diagrams render on GitHub and in VS Code's Markdown preview.

---

## Document model

```mermaid
classDiagram
  direction LR

  class Document {
    version: 1
    projectId: string
    name: string
    artboard: width, height, background
    grid: size, snap
    root: NodeId[]
    nodes: Record~NodeId, Node~
  }

  class NodeBase {
    <<abstract>>
    id: NodeId
    name: string
    parent: NodeId or null
    visible: boolean
    locked: boolean
  }

  class ShapeNode {
    kind: shape
    shape: string
    geometry: unknown
  }

  class GroupNode {
    kind: group
    children: NodeId[]
  }

  class Transform {
    x: number
    y: number
    rotation: number
    scaleX: number
    scaleY: number
  }

  class Style {
    fill: color or Gradient
    stroke: color or Gradient
    strokeWidth: number
    opacity: number
  }

  class Gradient {
    <<union>>
    linear: angle
    radial: center, radius, focus?
    stops: offset, color, opacity
    spread: pad, reflect or repeat
  }

  class Animation {
    timing: AnimationTiming
    tracks: Track[]
  }

  class AnimationTiming {
    duration: ms
    delay: ms
    iterations: number or infinite
    direction
    fillMode
  }

  class Track {
    prop: AnimProp
    keyframes: Keyframe[]
  }

  class Keyframe {
    id: string
    offset: 0..1
    value: number, color, x-y, or one color per gradient stop
  }

  class Easing {
    <<union>>
    named: linear, ease, ease-in, ease-out, ease-in-out
    bezier: p1, p2, p3, p4
  }

  class ShapeDefinition {
    <<registry entry>>
    type: string
    schema: ZodType
    fromDrag()
    bounds()
    resize()
    toElement()
    supportsDraw: boolean
    vertices()
  }

  Document "1" *-- "0..*" NodeBase : owns, via nodes map
  Document "1" o-- "0..*" NodeBase : root, ordered top-level ids
  NodeBase <|-- ShapeNode
  NodeBase <|-- GroupNode
  GroupNode "1" o-- "0..*" NodeBase : children, ordered ids
  NodeBase "0..*" --> "0..1" GroupNode : parent
  NodeBase *-- "1" Transform : static pose
  NodeBase *-- "1" Animation
  ShapeNode *-- "1" Style
  Style *-- "0..2" Gradient : fill, stroke
  ShapeNode ..> ShapeDefinition : looked up by shape key
  Animation *-- "1" AnimationTiming
  Animation *-- "0..7" Track : at most one per property
  Track *-- "0..*" Keyframe : sorted by offset
  AnimationTiming --> "1" Easing : default easing
  Keyframe --> "0..1" Easing : per-segment override
```

### Why each relationship exists

| Relationship                                                             | Why it's needed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Document owns every node through a flat `nodes` map**                  | Every node can be found by id in one step, from anywhere: the selection, the layers panel, keyframe edits, undo patches. A nested tree would mean walking down to find a node and rebuilding every parent on each change. The flat map keeps immer updates and undo snapshots cheap.                                                                                                                                                                                                                                            |
| **`Document.root` and `GroupNode.children` hold ordered id lists**       | **Z-order is just the order of this list**: last means painted on top, because SVG draws in document order. Reordering a layer is then an array move, and the export emits elements in exactly this order, so canvas, layers panel and output always agree. Keeping order out of the node itself avoids a second source of truth.                                                                                                                                                                                               |
| **`NodeBase.parent` points back to its group**                           | Needed to go _up_ the tree: computing a node's world position (its own transform composed with every ancestor's), resolving "click a child to select its group", and reparenting during layer drag-and-drop. `children` (down) and `parent` (up) must agree; `assertDocument` checks this in tests.                                                                                                                                                                                                                             |
| **ShapeNode and GroupNode share `NodeBase`**                             | Shapes and groups are selected, moved, rotated, hidden, locked, layered and animated the same way. One base type means one set of tools and commands. `kind` tells them apart where they differ: groups have children and no style.                                                                                                                                                                                                                                                                                             |
| **Every node owns exactly one static `Transform`**                       | This is the resting position, rotation and scale set in the editor. It becomes the outer `<g transform>` in the export and is **never animated**. Keeping it separate from animation is what stops an animated rotation from erasing your placement (see [Export](ARCHITECTURE.md#export-the-preview-is-the-export)).                                                                                                                                                                                                           |
| **Every node owns one `Animation`** (tracks may be empty)                | Always present, so code never has to check for "no animation" first. An empty track list means the export emits no class and no keyframes for that node. Groups have their own Animation, so a group animates as a single unit.                                                                                                                                                                                                                                                                                                 |
| **ShapeNode owns `Style`, groups don't**                                 | Fill, stroke, stroke width and opacity belong to drawable elements. Groups only animate transform and opacity, which is why the UI hides fill, stroke and draw tracks for groups.                                                                                                                                                                                                                                                                                                                                               |
| **A fill or stroke is a color or a `Gradient`**                          | Solid colors stay plain strings, so existing projects are unchanged (file versions 3 and 6 only add gradient fills and strokes). A gradient's stops stay sorted by offset, and a gradient's keyframes hold one `{color, opacity}` per stop in the same order, so stop edits in the Inspector move the keyframe values with their stops (`editor/paint.ts`). Export writes the gradient in `<defs>`, in the shape's own coordinates (a stroke's box grown by half its width), and animates only `stop-color` and `stop-opacity`. |
| **ShapeNode references a ShapeDefinition by `shape` key, not by object** | The document stays plain JSON, so it can be saved, imported, diffed and undone. Everything shape-specific (drawing, bounds, resizing, export markup, validation of `geometry`) lives in the registry. Adding a new shape changes the registry, not the model.                                                                                                                                                                                                                                                                   |
| **Animation owns one `AnimationTiming`**                                 | Duration, delay, iterations, direction and fill-mode apply to the whole node. All of a node's tracks share them through comma-separated `animation-name` values in the CSS.                                                                                                                                                                                                                                                                                                                                                     |
| **Animation owns at most one Track per property**                        | Each track becomes its own `@keyframes`. One track per property means each CSS property is driven by exactly one animation, so two tracks can never fight over `rotate`, for example.                                                                                                                                                                                                                                                                                                                                           |
| **Track owns keyframes sorted by `offset` (0..1)**                       | Sorted order maps directly onto the `0%…100%` stops of a CSS keyframe block. Normalized offsets mean changing the duration rescales the animation without moving any keyframe.                                                                                                                                                                                                                                                                                                                                                  |
| **Easing: one default on the timing, an optional override per keyframe** | CSS works the same way: `animation-timing-function` sets the default, and a keyframe-level value overrides it for the segment after that keyframe. Each track has its own `@keyframes`, so an override affects only its own property.                                                                                                                                                                                                                                                                                           |

---

## Editor state and data flow

```mermaid
flowchart LR
  subgraph UI["components (React)"]
    Canvas["Canvas"]
    Scene["SceneView: renders the export tree"]
    Overlays["Overlays: selection, handles, grid, pen guides"]
    Panels["LayersPanel and Inspector"]
    Timeline["Timeline and Transport"]
  end

  subgraph Tools["editor/tools"]
    Tool["Active tool: select, draw, pen or hand"]
  end

  subgraph Stores["store (zustand)"]
    Doc[("document-store: doc")]
    Hist[("zundo history: past and future docs")]
    UIS[("ui-store: selection, tool, mode, draft, zoom")]
    Play[("playback-store: time, playing, loop")]
  end

  subgraph Core["core (pure TypeScript)"]
    Tree["model/tree and model/combine: add, move, group, reorder, combine"]
    Reg["shape registry"]
    IR["export: buildIR and css"]
  end

  Auto["autosave (project library)"] --> IDB[("IndexedDB")]

  Canvas -->|"pointer events in artboard coords"| Tool
  Scene -->|"data-node-id hit"| Tool
  Tool -->|"dispatch, beginGesture, endGesture"| Doc
  Tool -->|"selection and draft"| UIS
  Tool -->|"fromDrag, resize, vertices"| Reg
  Panels -->|"edits"| Doc
  Panels -->|"select"| UIS
  Doc -->|"actions call"| Tree
  Doc <-->|"tracks doc only"| Hist
  Hist -.->|"after undo, prune selection"| UIS
  Doc --> IR
  IR -->|"same IR and CSS as export"| Scene
  UIS -->|"edit or preview mode"| Scene
  UIS --> Overlays
  Timeline -->|"scrub, play, pause"| Play
  Play <-->|"WAAPI currentTime"| Scene
  Doc -->|"subscribe, debounce 500 ms"| Auto
```

### Editing modes and gestures

```mermaid
stateDiagram-v2
  [*] --> Edit
  Edit --> Preview : play or scrub
  Preview --> Edit : pointer down on canvas or tool change

  state Edit {
    [*] --> Idle
    Idle --> Gesture : pointerdown, beginGesture pauses history
    Gesture --> Gesture : pointermove, live doc updates
    Gesture --> Idle : pointerup, endGesture commits one undo entry
  }

  note right of Edit : animations off, handles shown, static pose
  note right of Preview : animations on via WAAPI, handles hidden
```

### Why each relationship exists

| Relationship                                                | Why it's needed                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Three separate stores (document, ui, playback)**          | They change at different rates and have different rules. The **document** is what gets saved and undone. **UI state** (selection, tool, zoom, mode) must _not_ be undone. Ctrl+Z shouldn't change your tool, and a click shouldn't use up an undo step. **Playback time** changes every frame, so it gets its own store: only the playhead and the animation clock re-render 60 times a second, not the panels or the canvas tree. |
| **zundo history tracks the `doc` only**                     | This is what makes undo mean "undo an edit". Tracking selection or playhead would fill the history with non-edits.                                                                                                                                                                                                                                                                                                                 |
| **Tools call `beginGesture` and `endGesture`**              | A drag sends dozens of pointermove updates. Pausing history at pointerdown and committing at pointerup turns the whole drag into one undo step, while the canvas still updates live.                                                                                                                                                                                                                                               |
| **Tools write to the document store _and_ the ui-store**    | Drawing creates a node (document) and selects it (UI). The in-progress drag box or pen points are only a **draft** in the ui-store until they're committed. That way an abandoned gesture, such as pressing Esc, never touches the document or the history.                                                                                                                                                                        |
| **Tools read the shape registry**                           | The draw tool is generic: it asks the registry for `fromDrag` and `resize` instead of hard-coding every shape. A newly registered shape works with the draw tool automatically, and point editing uses `vertices` the same way.                                                                                                                                                                                                    |
| **document-store actions call pure `core/model` functions** | All the rules for changing the document (group keeps world pose, reorder bounds, cascading delete, combining shapes into one outline) live in pure functions (`core/model/tree`, `core/model/combine`) that Vitest tests without React. The store is only a thin wrapper.                                                                                                                                                          |
| **History prunes the selection after undo**                 | Undoing "add shape" deletes a node that might still be selected. Without pruning, the inspector and handles would point at a node that no longer exists.                                                                                                                                                                                                                                                                           |
| **Document → buildIR → SceneView**                          | The canvas renders **the same IR and CSS as the exporter**. This is the guarantee that the preview equals the export: there is no second rendering path to drift out of sync.                                                                                                                                                                                                                                                      |
| **SceneView → tool via `data-node-id`**                     | Hit testing uses the browser's own picking on the real rendered elements, so a click selects exactly the shape you see. The id attributes exist only in the preview and are never exported.                                                                                                                                                                                                                                        |
| **ui-store `mode` → SceneView**                             | In **Edit** mode an app-only CSS rule switches animations off, so you edit the static pose and the handles line up with the shapes. In **Preview** mode animations run and the handles are hidden. Without this, a fade preset (opacity 0 at time 0) would make the shape invisible while you edit it.                                                                                                                             |
| **ui-store → Overlays**                                     | Selection boxes, handles, grid and pen guides come from UI state and are drawn as a separate layer. They never enter the document, so they can't leak into an export.                                                                                                                                                                                                                                                              |
| **Timeline ↔ playback-store ↔ SceneView via WAAPI**         | Scrubbing sets `currentTime` on the browser's real CSS animations. The frame you see is computed by the same engine that will run your exported CSS, including delay, iterations, direction and fill-mode.                                                                                                                                                                                                                         |
| **Document → autosave → IndexedDB, debounced**              | Saves continuously without writing on every pointermove. It subscribes to the document only, so selecting or scrubbing never triggers a save.                                                                                                                                                                                                                                                                                      |
