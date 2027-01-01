/**
 * Named example documents. They drive the export snapshot tests, the
 * `pnpm export:fixtures` browser examples (the M3 cross-browser gate), and
 * later the editor's preview-parity test. Ids are deterministic, so output is
 * stable.
 */
import { bezier, named } from "../animation/easing";
import { applyPreset, getPreset } from "../animation/presets";
import { moveKeyframe, patchKeyframe, removeKeyframe, setValueAt } from "../animation/tracks";
import type { Animation, AnimationTiming, Track } from "../animation/types";
import {
  createDocument,
  createGroupNode,
  createShapeNode,
  emptyAnimation,
} from "../model/defaults";
import { sequentialIds } from "../model/ids";
import type { Gradient, GradientStop } from "../model/paint";
import { addNode, group, updateNode } from "../model/tree";
import type { BooleanOp } from "../geometry/boolean";
import { combineShapes } from "../model/combine";
import type { NodeId, PrimoDocument, Style, Transform } from "../model/types";
import { shapes } from "../shapes";
import { measureText, type TextGeometry } from "../shapes/text";

export interface ExportFixture {
  /** File-name-safe name; also the snapshot and example file name. */
  name: string;
  title: string;
  /** What to look for when checking it in a browser. */
  checks: string[];
  doc: () => PrimoDocument;
}

/** Small builder over the pure tree operations, with deterministic ids. */
class Scene {
  doc: PrimoDocument;
  private nextId = sequentialIds("n");
  private nextKf = sequentialIds("k");

  constructor(
    projectId: string,
    name: string,
    width = 400,
    height = 240,
    background: string | null = "#f8fafc",
  ) {
    this.doc = createDocument({ projectId, name });
    this.doc = { ...this.doc, artboard: { width, height, background } };
  }

  shape(
    type: string,
    transform: Partial<Transform>,
    options: { geometry?: unknown; style?: Partial<Style>; parent?: NodeId } = {},
  ): NodeId {
    const id = this.nextId();
    const geometry = options.geometry ?? shapes.get(type).example();
    const node = createShapeNode(type, geometry, {
      id,
      name: type,
      transform,
      style: options.style,
    });
    this.doc = addNode(this.doc, node, { parent: options.parent ?? null });
    return id;
  }

  group(ids: NodeId[], transform: Partial<Transform> = {}): NodeId {
    const { doc, groupId } = group(this.doc, ids, { id: this.nextId() });
    this.doc = updateNode(doc, groupId, {
      transform: { ...doc.nodes[groupId].transform, ...transform },
    });
    return groupId;
  }

  emptyGroup(transform: Partial<Transform>, parent?: NodeId): NodeId {
    const id = this.nextId();
    this.doc = addNode(this.doc, createGroupNode({ id, transform }), { parent: parent ?? null });
    return id;
  }

  preset(id: NodeId, presetId: string, timing: Partial<AnimationTiming> = {}): void {
    const node = this.doc.nodes[id];
    const target = {
      kind: node.kind,
      supportsDraw: node.kind === "shape" && shapes.get(node.shape).supportsDraw,
    };
    const animation = applyPreset(node.animation, getPreset(presetId), target, this.nextKf);
    this.animate(id, { ...animation, timing: { ...animation.timing, ...timing } });
  }

  /** Replace shapes with one combined outline (see `combineShapes`). */
  combine(ids: NodeId[], op: BooleanOp): NodeId {
    const result = combineShapes(this.doc, ids, op, { id: this.nextId() });
    if (!result) throw new Error(`Combining ${ids.join(", ")} left nothing`);
    this.doc = result.doc;
    return result.id;
  }

  animate(id: NodeId, animation: Animation): void {
    this.doc = updateNode(this.doc, id, { animation });
  }

  kf = (): string => this.nextKf();
}

const timing = (patch: Partial<AnimationTiming>): AnimationTiming => ({
  ...emptyAnimation().timing,
  ...patch,
});

const outline: Partial<Style> = { fill: "none", stroke: "#4f46e5", strokeWidth: 4 };

function presetFixture(
  presetId: string,
  shape: string,
  checks: string[],
  style: Partial<Style> = {},
): ExportFixture {
  return {
    name: `preset-${presetId}`,
    title: `Preset: ${getPreset(presetId).label}`,
    checks,
    doc: () => {
      const s = new Scene(
        `p${presetId.replace(/-/g, "")}`.slice(0, 12),
        `Preset ${presetId}`,
        200,
        160,
      );
      const id = s.shape(shape, { x: 100, y: 80 }, { style });
      s.preset(id, presetId);
      return s.doc;
    },
  };
}

const stops = (...list: [offset: number, color: string, opacity?: number][]): GradientStop[] =>
  list.map(([offset, color, opacity = 1]) => ({ offset, color, opacity }));

const linear = (angle: number, list: GradientStop[]): Gradient => ({
  kind: "linear",
  angle,
  stops: list,
  spread: "pad",
});

const radial = (list: GradientStop[], patch: Partial<Extract<Gradient, { kind: "radial" }>> = {}) =>
  ({
    kind: "radial",
    center: { x: 0.5, y: 0.5 },
    radius: 0.5,
    stops: list,
    spread: "pad",
    ...patch,
  }) as Gradient;

const SUNSET = stops([0, "#f59e0b"], [1, "#be185d"]);

/** A circle of radius `r` centered on (0,0), made of four cubic curves. */
function circlePath(r: number) {
  const k = 0.5523 * r;
  return {
    nodes: [
      { x: 0, y: -r, in: { x: -k, y: -r }, out: { x: k, y: -r } },
      { x: r, y: 0, in: { x: r, y: -k }, out: { x: r, y: k } },
      { x: 0, y: r, in: { x: k, y: r }, out: { x: -k, y: r } },
      { x: -r, y: 0, in: { x: -r, y: k }, out: { x: -r, y: -k } },
    ],
    closed: true,
  };
}

export const EXPORT_FIXTURES: readonly ExportFixture[] = [
  {
    name: "static-shapes",
    title: "Every shape at rest",
    checks: [
      "Ten shapes in two rows: rectangle, rounded rectangle, ellipse, circle, triangle; line, hexagon, star, cylinder, custom shape.",
      "The cylinder shows a full top ellipse with no line across it.",
      "The open line has no fill.",
      "Nothing moves.",
    ],
    doc: () => {
      const s = new Scene("static", "Every shape", 520, 240);
      s.shape("rect", { x: 60, y: 60 });
      s.shape("rect", { x: 160, y: 60 }, { geometry: { width: 80, height: 50, rx: 14 } });
      s.shape("ellipse", { x: 260, y: 60 });
      s.shape("circle", { x: 360, y: 60 });
      s.shape("triangle", { x: 460, y: 60, rotation: 15 });
      s.shape("line", { x: 60, y: 175 });
      s.shape("polygon", { x: 160, y: 175 });
      s.shape("star", { x: 260, y: 175, rotation: -10 });
      s.shape("cylinder", { x: 360, y: 175 });
      s.shape("path", { x: 460, y: 175, scaleX: 1.2, scaleY: 1.2 });
      return s.doc;
    },
  },
  presetFixture("spin", "star", ["The star spins clockwise around its own center, forever."]),
  presetFixture("pulse", "star", ["The star grows and shrinks around its center, forever."]),
  presetFixture("squash", "circle", [
    "The circle flattens to under a third of its height and back, staying just as wide, forever.",
  ]),
  presetFixture("bounce", "circle", ["The circle bounces up 30px and back, slowing at the top."]),
  presetFixture("fade-in", "rect", ["The rectangle fades in once, then stays visible."]),
  presetFixture("slide-in", "rect", [
    "The rectangle slides in from the left while fading in, once.",
  ]),
  presetFixture("shake", "rect", ["The rectangle shakes left and right, forever."]),
  presetFixture(
    "draw-on",
    "star",
    [
      "The star outline draws itself once, then stays fully drawn.",
      "Before it starts, no dot is visible at the start of the stroke.",
    ],
    outline,
  ),
  {
    name: "static-pose-plus-animation",
    title: "Animation on top of a rotated or scaled shape (rendering gate)",
    checks: [
      "Left: a rectangle rotated 30° and stretched 2× wide spins rigidly about its center. It doesn't change shape while spinning.",
      "Middle: an ellipse rotated 45° slides straight left and right on screen, not along its tilted axis.",
      "Right: a group rotated 20° (a square and a circle) spins as one unit around the group's center.",
    ],
    doc: () => {
      const s = new Scene("pose", "Rotated and scaled", 480, 200);
      const rect = s.shape(
        "rect",
        { x: 90, y: 100, rotation: 30, scaleX: 2, scaleY: 1 },
        { geometry: { width: 40, height: 30, rx: 0 } },
      );
      s.preset(rect, "spin", { duration: 3000 });
      const ellipse = s.shape("ellipse", { x: 240, y: 100, rotation: 45 });
      s.animate(ellipse, {
        timing: timing({ duration: 1600, direction: "alternate", iterations: "infinite" }),
        tracks: [
          {
            prop: "translate",
            keyframes: [
              { id: s.kf(), offset: 0, value: { x: -30, y: 0 } },
              { id: s.kf(), offset: 1, value: { x: 30, y: 0 } },
            ],
          },
        ],
      });
      const a = s.shape("rect", { x: 370, y: 100 }, { geometry: { width: 40, height: 40, rx: 0 } });
      const b = s.shape(
        "circle",
        { x: 420, y: 100 },
        { geometry: { r: 15 }, style: { fill: "#f59e0b" } },
      );
      const g = s.group([a, b], { rotation: 20 });
      s.preset(g, "spin", { duration: 4000 });
      return s.doc;
    },
  },
  {
    name: "scale-per-axis",
    title: "Scale per axis: squash, a squash on a rotated shape, and a flip",
    checks: [
      "Left: two eyes (one group) squint: they flatten towards the group's middle line and open again, keeping their width.",
      "Middle: a square rotated 30° squashes along the screen's vertical, not its own axis, so it shears into a rhombus and back.",
      "Right: a triangle flips left to right and back about its center (scale X from 1 to −1), passing through a vertical line.",
    ],
    doc: () => {
      const s = new Scene("axes", "Scale per axis", 480, 200);
      const eye = (x: number) =>
        s.shape(
          "ellipse",
          { x, y: 100 },
          { geometry: { rx: 20, ry: 14 }, style: { fill: "#1e293b" } },
        );
      s.preset(s.group([eye(60), eye(120)]), "squash");
      const square = s.shape(
        "rect",
        { x: 240, y: 100, rotation: 30 },
        { geometry: { width: 60, height: 60, rx: 0 } },
      );
      s.preset(square, "squash");
      const triangle = s.shape("triangle", { x: 390, y: 100 }, { style: { fill: "#f59e0b" } });
      s.animate(triangle, {
        timing: timing({ duration: 1500, direction: "alternate", iterations: "infinite" }),
        tracks: [
          {
            prop: "scale",
            keyframes: [
              { id: s.kf(), offset: 0, value: { x: 1, y: 1 } },
              { id: s.kf(), offset: 1, value: { x: -1, y: 1 } },
            ],
          },
        ],
      });
      return s.doc;
    },
  },
  {
    name: "multi-track",
    title: "Several tracks with their own easings",
    checks: [
      "After a 0.5s delay, the square rotates, moves right, changes from indigo to pink and fades, then plays it backwards (alternate), 3 times in all.",
      "The rotation eases differently from the other properties (it overshoots, using a cubic-bezier).",
      "When it finishes, it stays on its last frame.",
    ],
    doc: () => {
      const s = new Scene("multi", "Multi-track", 400, 200);
      const id = s.shape(
        "rect",
        { x: 120, y: 100 },
        { geometry: { width: 60, height: 60, rx: 8 } },
      );
      const tracks: Track[] = [
        {
          prop: "rotate",
          keyframes: [
            { id: s.kf(), offset: 0, value: 0, easing: bezier(0.34, 1.56, 0.64, 1) },
            { id: s.kf(), offset: 1, value: 180 },
          ],
        },
        {
          prop: "translate",
          keyframes: [
            { id: s.kf(), offset: 0, value: { x: 0, y: 0 } },
            { id: s.kf(), offset: 0.5, value: { x: 80, y: -20 } },
            { id: s.kf(), offset: 1, value: { x: 160, y: 0 } },
          ],
        },
        {
          prop: "fill",
          keyframes: [
            { id: s.kf(), offset: 0, value: "#6366f1" },
            { id: s.kf(), offset: 1, value: "#ec4899" },
          ],
        },
        {
          prop: "opacity",
          keyframes: [
            { id: s.kf(), offset: 0, value: 1 },
            { id: s.kf(), offset: 1, value: 0.4 },
          ],
        },
      ];
      s.animate(id, {
        timing: timing({
          duration: 1500,
          delay: 500,
          easing: named("ease-in-out"),
          iterations: 3,
          direction: "alternate",
          fillMode: "both",
        }),
        tracks,
      });
      return s.doc;
    },
  },
  {
    name: "group-animation",
    title: "A group animates as a unit while a child animates too",
    checks: [
      "The pair (square and circle) spins slowly around the pair's center.",
      "At the same time, the circle pulses around its own center.",
    ],
    doc: () => {
      const s = new Scene("group", "Group animation", 300, 220);
      const a = s.shape("rect", { x: 120, y: 110 }, { geometry: { width: 50, height: 50, rx: 0 } });
      const b = s.shape(
        "circle",
        { x: 190, y: 110 },
        { geometry: { r: 22 }, style: { fill: "#10b981" } },
      );
      const g = s.group([a, b]);
      s.preset(g, "spin", { duration: 6000 });
      s.preset(b, "pulse");
      return s.doc;
    },
  },
  {
    name: "nested-groups",
    title: "Three nested animated groups",
    checks: [
      "A large square orbits slowly. A small square orbits it faster, and a dot orbits that one fastest, like moons.",
      "No element drifts or jumps when a loop restarts.",
    ],
    doc: () => {
      const s = new Scene("nested", "Nested groups", 300, 300);
      const g1 = s.emptyGroup({ x: 150, y: 150 });
      s.shape("rect", { x: 0, y: 0 }, { parent: g1, geometry: { width: 30, height: 30, rx: 4 } });
      const g2 = s.emptyGroup({ x: 80, y: 0 }, g1);
      s.shape(
        "rect",
        { x: 0, y: 0 },
        { parent: g2, geometry: { width: 18, height: 18, rx: 3 }, style: { fill: "#f59e0b" } },
      );
      const g3 = s.emptyGroup({ x: 35, y: 0 }, g2);
      s.shape(
        "circle",
        { x: 0, y: 0 },
        { parent: g3, geometry: { r: 6 }, style: { fill: "#ef4444" } },
      );
      s.shape(
        "circle",
        { x: 15, y: 0 },
        { parent: g3, geometry: { r: 3 }, style: { fill: "#0ea5e9", stroke: "none" } },
      );
      s.preset(g1, "spin", { duration: 12000 });
      s.preset(g2, "spin", { duration: 4000 });
      s.preset(g3, "spin", { duration: 1500 });
      return s.doc;
    },
  },
  {
    name: "draw-every-shape",
    title: "Draw-on on every shape kind",
    checks: [
      "Each outline draws itself in turn (staggered start), then stays fully drawn.",
      "No shape shows a dot or a stray segment before its stroke starts drawing.",
      "The open custom shape (last) draws as a line with no closing segment.",
    ],
    doc: () => {
      const s = new Scene("draw", "Draw on", 520, 240);
      const positions = [60, 160, 260, 360, 460];
      const kinds: [string, unknown?][] = [
        ["rect"],
        ["ellipse"],
        ["circle"],
        ["triangle"],
        ["line"],
        ["polygon"],
        ["star"],
        ["cylinder"],
        ["path"],
        [
          "path",
          {
            subpaths: [
              {
                nodes: [
                  { x: -35, y: 20 },
                  { x: -10, y: -20 },
                  { x: 10, y: 20 },
                  { x: 35, y: -20 },
                ],
                closed: false,
              },
            ],
            fillRule: "nonzero",
          },
        ],
      ];
      kinds.forEach(([type, geometry], i) => {
        const id = s.shape(
          type,
          { x: positions[i % 5], y: i < 5 ? 60 : 175 },
          { geometry, style: outline },
        );
        s.preset(id, "draw-on", { delay: i * 200 });
      });
      return s.doc;
    },
  },
  {
    name: "hidden-and-z-order",
    title: "Hidden nodes are left out; later nodes paint on top",
    checks: [
      "Three overlapping shapes: indigo square at the bottom, amber circle over it, green star on top.",
      "No red shape is visible anywhere (a hidden shape and a hidden group are left out of the file).",
    ],
    doc: () => {
      const s = new Scene("zorder", "Z-order", 240, 160);
      s.shape("rect", { x: 90, y: 80 });
      const hidden = s.shape("circle", { x: 120, y: 80 }, { style: { fill: "#ef4444" } });
      s.shape("circle", { x: 120, y: 80 }, { geometry: { r: 35 }, style: { fill: "#f59e0b" } });
      s.shape("star", { x: 150, y: 80 }, { style: { fill: "#10b981" } });
      const g = s.emptyGroup({ x: 120, y: 80 });
      s.shape("rect", { x: 0, y: 0 }, { parent: g, style: { fill: "#ef4444" } });
      s.doc = updateNode(updateNode(s.doc, hidden, { visible: false }), g, { visible: false });
      return s.doc;
    },
  },
  {
    name: "edited-timeline",
    title: "A preset, then edited on the timeline",
    checks: [
      "For 0.3 s nothing shows: the first frame (invisible, 60 px to the left) holds during the delay.",
      "Then an amber star slides in and fades in while spinning half a turn with a slight overshoot, turning pink half-way.",
      "It then plays back in reverse and stays on that frame: invisible again, to the left.",
    ],
    doc: () => {
      const s = new Scene("edited", "Edited timeline", 240, 160);
      const id = s.shape("star", { x: 120, y: 80 }, { style: { fill: "#f59e0b" } });
      // What the timeline does: a preset, then keyframes added at the playhead,
      // dragged, given their own easing, and deleted, and timing edits.
      s.preset(id, "slide-in");
      const kf = sequentialIds("e");
      let animation = s.doc.nodes[id].animation;
      animation = setValueAt(animation, "rotate", 0, 0, kf()).animation;
      animation = setValueAt(animation, "rotate", 0.8, 180, kf()).animation;
      animation = moveKeyframe(animation, "rotate", "e1", 1);
      animation = patchKeyframe(animation, "rotate", "e0", { easing: bezier(0.34, 1.56, 0.64, 1) });
      animation = setValueAt(animation, "fill", 0.5, "#ec4899", kf()).animation;
      animation = setValueAt(animation, "fill", 1, "#ec4899", kf()).animation;
      animation = setValueAt(animation, "opacity", 0.5, 0.5, kf()).animation;
      animation = removeKeyframe(animation, "opacity", "e4");
      animation = {
        ...animation,
        timing: timing({
          duration: 1200,
          delay: 300,
          iterations: 2,
          direction: "alternate",
          fillMode: "both",
          easing: named("ease-out"),
        }),
      };
      s.doc = updateNode(s.doc, id, { animation });
      return s.doc;
    },
  },
  {
    name: "custom-paths",
    title: "Custom shapes: curves, holes and draw-on",
    checks: [
      "Left: an amber ring. The page background shows through its round hole (even-odd fill).",
      "Middle: an indigo wave draws itself left to right, then stays drawn; it has no fill and no closing line.",
      "Right: a green teardrop (point up, round bottom) draws its outline, then stays drawn.",
    ],
    doc: () => {
      const s = new Scene("paths", "Custom paths", 480, 200);
      s.shape(
        "path",
        { x: 80, y: 100 },
        {
          geometry: {
            subpaths: [circlePath(60), circlePath(30)],
            fillRule: "evenodd",
          },
          style: { fill: "#f59e0b", stroke: "#78350f", strokeWidth: 2 },
        },
      );
      const wave = s.shape(
        "path",
        { x: 240, y: 100 },
        {
          geometry: {
            subpaths: [
              {
                nodes: [
                  { x: -70, y: 0, out: { x: -50, y: -60 } },
                  { x: 0, y: 0, in: { x: -20, y: 60 }, out: { x: 20, y: -60 } },
                  { x: 70, y: 0, in: { x: 50, y: 60 } },
                ],
                closed: false,
              },
            ],
            fillRule: "nonzero",
          },
          style: outline,
        },
      );
      s.preset(wave, "draw-on");
      const drop = s.shape(
        "path",
        { x: 400, y: 100 },
        {
          geometry: {
            subpaths: [
              {
                nodes: [
                  { x: 0, y: -60 },
                  { x: 45, y: 20, in: { x: 45, y: -15 }, out: { x: 45, y: 55 } },
                  { x: -45, y: 20, in: { x: -45, y: 55 }, out: { x: -45, y: -15 } },
                ],
                closed: true,
              },
            ],
            fillRule: "nonzero",
          },
          style: { fill: "none", stroke: "#15803d", strokeWidth: 4 },
        },
      );
      s.preset(drop, "draw-on", { delay: 300 });
      return s.doc;
    },
  },
  {
    name: "gradient-linear",
    title: "Linear gradients at true angles",
    checks: [
      "Left: amber on the left fading to pink on the right.",
      "Second: a wide rectangle, amber top-left to pink bottom-right. The color bands run at a true 45° (parallel to a line from bottom-left to top-right of a square), and the corners are pure amber and pure pink.",
      "Third: a star rotated 30°, its blue-to-white bands turned with it (white at its lower right).",
      "Right: a rectangle with a hard edge across the middle: green on top, then dark green below, no blend.",
      "The same page without the CSS looks the same.",
    ],
    doc: () => {
      const s = new Scene("gradlin", "Linear gradients", 560, 200);
      s.shape(
        "rect",
        { x: 70, y: 100 },
        { geometry: { width: 100, height: 100, rx: 8 }, style: { fill: linear(0, SUNSET) } },
      );
      s.shape(
        "rect",
        { x: 210, y: 100 },
        { geometry: { width: 140, height: 70, rx: 0 }, style: { fill: linear(45, SUNSET) } },
      );
      s.shape(
        "star",
        { x: 350, y: 100, rotation: 30 },
        {
          geometry: { width: 110, height: 110, points: 5, innerRatio: 0.5 },
          style: { fill: linear(0, stops([0, "#1d4ed8"], [1, "#e0f2fe"])) },
        },
      );
      s.shape(
        "rect",
        { x: 480, y: 100 },
        {
          geometry: { width: 80, height: 120, rx: 0 },
          style: {
            fill: linear(
              90,
              stops([0, "#86efac"], [0.5, "#22c55e"], [0.5, "#14532d"], [1, "#166534"]),
            ),
          },
        },
      );
      return s.doc;
    },
  },
  {
    name: "gradient-radial",
    title: "Radial gradients: center, focus and spread",
    checks: [
      "Left: a circle, white in the middle fading to indigo at its edge.",
      "Second: a square with a highlight up and to the left of its center (an off-center focus), darker toward the lower right.",
      "Third: an ellipse with rings that go light, dark, light, dark… each ring blending smoothly into the next (reflect).",
      "Right: an ellipse with rings that each go light to dark and then jump back to light (repeat).",
      "The same page without the CSS looks the same.",
    ],
    doc: () => {
      const s = new Scene("gradrad", "Radial gradients", 560, 200);
      s.shape(
        "circle",
        { x: 70, y: 100 },
        { geometry: { r: 55 }, style: { fill: radial(stops([0, "#ffffff"], [1, "#4f46e5"])) } },
      );
      s.shape(
        "rect",
        { x: 200, y: 100 },
        {
          geometry: { width: 110, height: 110, rx: 12 },
          style: {
            fill: radial(stops([0, "#fde68a"], [1, "#9a3412"]), {
              center: { x: 0.5, y: 0.5 },
              radius: 0.7,
              focus: { x: 0.3, y: 0.3 },
            }),
          },
        },
      );
      const rings = stops([0, "#bae6fd"], [1, "#0c4a6e"]);
      s.shape(
        "ellipse",
        { x: 340, y: 100 },
        {
          geometry: { rx: 60, ry: 45 },
          style: { fill: radial(rings, { radius: 0.15, spread: "reflect" }), stroke: "none" },
        },
      );
      s.shape(
        "ellipse",
        { x: 480, y: 100 },
        {
          geometry: { rx: 60, ry: 45 },
          style: { fill: radial(rings, { radius: 0.15, spread: "repeat" }), stroke: "none" },
        },
      );
      return s.doc;
    },
  },
  {
    name: "gradient-animated",
    title: "Animated gradient colors",
    checks: [
      "Left: a rectangle whose left color shifts from amber to teal and back, forever, while its right side stays pink. The bands don't move.",
      "Middle: a circle whose center glows white, then fades so the indigo edge color shows through the middle, and back.",
      "Right: a rectangle with a left-to-right gradient that spins; the gradient turns with it.",
      "Without the CSS (or with reduced motion), all three show their resting colors: amber to pink, white to indigo, and the unturned blue gradient.",
    ],
    doc: () => {
      const s = new Scene("gradanim", "Animated gradients", 480, 200);
      const swap = s.shape(
        "rect",
        { x: 90, y: 100 },
        { geometry: { width: 120, height: 90, rx: 10 }, style: { fill: linear(0, SUNSET) } },
      );
      const kf = (offset: number, value: { color: string; opacity: number }[]) => ({
        id: s.kf(),
        offset,
        value,
      });
      s.animate(swap, {
        timing: timing({ duration: 2000, direction: "alternate", iterations: "infinite" }),
        tracks: [
          {
            prop: "fill",
            keyframes: [
              kf(0, [
                { color: "#f59e0b", opacity: 1 },
                { color: "#be185d", opacity: 1 },
              ]),
              kf(1, [
                { color: "#14b8a6", opacity: 1 },
                { color: "#be185d", opacity: 1 },
              ]),
            ],
          },
        ],
      });
      const glow = s.shape(
        "circle",
        { x: 240, y: 100 },
        { geometry: { r: 55 }, style: { fill: radial(stops([0, "#ffffff"], [1, "#4f46e5"])) } },
      );
      s.animate(glow, {
        timing: timing({ duration: 1500, direction: "alternate", iterations: "infinite" }),
        tracks: [
          {
            prop: "fill",
            keyframes: [
              kf(1, [
                { color: "#ffffff", opacity: 0 },
                { color: "#4f46e5", opacity: 1 },
              ]),
            ],
          },
        ],
      });
      const spin = s.shape(
        "rect",
        { x: 390, y: 100 },
        {
          geometry: { width: 100, height: 60, rx: 0 },
          style: { fill: linear(0, stops([0, "#1d4ed8"], [1, "#e0f2fe"])) },
        },
      );
      s.preset(spin, "spin", { duration: 4000 });
      return s.doc;
    },
  },
  {
    name: "gradient-stroke",
    title: "Gradient strokes",
    checks: [
      "Top: a thick horizontal line, orange along its top edge and violet along its bottom: the gradient runs across the line, not along it.",
      "Middle left: a rounded rectangle with an amber-to-orange fill and a cyan-to-navy ring of a stroke. The fill's right color warms to red and back, and the stroke's inner edge turns lime and back, forever.",
      "Middle right: the word Primo, white inside, outlined pink on the left shading to indigo on the right.",
      "Bottom: a curve that draws itself on from the left, green turning to blue along its length.",
      "Without the CSS (or with reduced motion), everything shows its resting colors, and the curve is drawn in full.",
    ],
    doc: () => {
      const s = new Scene("gradstroke", "Gradient strokes", 480, 280);
      s.shape(
        "line",
        { x: 240, y: 40 },
        {
          geometry: { dx: 260, dy: 0 },
          style: { stroke: linear(90, stops([0, "#f97316"], [1, "#7c3aed"])), strokeWidth: 14 },
        },
      );
      const ring = s.shape(
        "rect",
        { x: 130, y: 140 },
        {
          geometry: { width: 150, height: 90, rx: 14 },
          style: {
            fill: linear(0, stops([0, "#fde68a"], [1, "#f97316"])),
            stroke: radial(stops([0.6, "#22d3ee"], [1, "#1e3a8a"]), { radius: 0.6 }),
            strokeWidth: 12,
          },
        },
      );
      /** A keyframe for a two-stop gradient: the two stops' colors, fully opaque. */
      const kf = (offset: number, first: string, second: string) => ({
        id: s.kf(),
        offset,
        value: [first, second].map((color) => ({ color, opacity: 1 })),
      });
      // The fill's second stop warms to red; the stroke's first (inner) stop turns lime.
      s.animate(ring, {
        timing: timing({ duration: 2000, direction: "alternate", iterations: "infinite" }),
        tracks: [
          { prop: "fill", keyframes: [kf(0, "#fde68a", "#f97316"), kf(1, "#fde68a", "#dc2626")] },
          { prop: "stroke", keyframes: [kf(0, "#22d3ee", "#1e3a8a"), kf(1, "#a3e635", "#1e3a8a")] },
        ],
      });
      s.shape(
        "text",
        { x: 350, y: 140 },
        {
          geometry: measureText({
            ...shapes.get("text").example(),
            content: "Primo",
            fontSize: 52,
            fontWeight: "bold",
          }),
          style: {
            fill: "#ffffff",
            stroke: linear(0, stops([0, "#ec4899"], [1, "#6366f1"])),
            strokeWidth: 2.5,
          },
        },
      );
      const curve = s.shape(
        "path",
        { x: 240, y: 235 },
        {
          geometry: {
            subpaths: [
              {
                closed: false,
                nodes: [
                  { x: -190, y: 20 },
                  { x: 0, y: -10, in: { x: -90, y: 40 }, out: { x: 90, y: -60 } },
                  { x: 190, y: 20 },
                ],
              },
            ],
            fillRule: "nonzero",
          },
          style: {
            fill: "none",
            stroke: linear(0, stops([0, "#10b981"], [1, "#3b82f6"])),
            strokeWidth: 7,
          },
        },
      );
      s.preset(curve, "draw-on");
      return s.doc;
    },
  },
  {
    name: "combined-shapes",
    title: "Combined shapes: union, subtract, intersect and exclude",
    checks: [
      "Left: a keyhole (a circle merged into the top of a tilted rectangle), one shape with one outline: no line where the circle meets the rectangle.",
      "Second: a ring. The hole in the middle shows the page background, and the ring's inner and outer edges are both outlined. It spins.",
      "Third: a lens (where two circles overlapped), smooth on both sides and tilted with its group. Its outline draws itself on once, starting from one point; the fill shows from the start.",
      "Right: two squares overlapping at a corner, with the overlap cut out as a hole.",
      "Every edge is smooth where it should be curved (no visible corners on the circles).",
    ],
    doc: () => {
      const s = new Scene("combined", "Combined shapes", 560, 200);
      const style: Partial<Style> = { fill: "#6366f1", stroke: "#1e1b4b", strokeWidth: 2 };
      const body = s.shape(
        "rect",
        { x: 70, y: 120, rotation: -10 },
        { geometry: { width: 40, height: 80, rx: 0 }, style },
      );
      const head = s.shape("circle", { x: 76, y: 70 }, { geometry: { r: 32 }, style });
      s.combine([body, head], "union");

      const outer = s.shape(
        "circle",
        { x: 200, y: 100 },
        { geometry: { r: 60 }, style: { ...style, fill: "#f59e0b" } },
      );
      const inner = s.shape("ellipse", { x: 200, y: 100 }, { geometry: { rx: 30, ry: 20 } });
      const ring = s.combine([outer, inner], "subtract");
      s.preset(ring, "spin", { duration: 4000 });

      const a = s.shape("circle", { x: -20, y: 0 }, { geometry: { r: 45 }, style });
      const b = s.shape("circle", { x: 20, y: 0 }, { geometry: { r: 45 }, style });
      s.group([a, b], { x: 340, y: 100, rotation: 30 });
      const lens = s.combine([a, b], "intersect");
      s.preset(lens, "draw-on");

      const c = s.shape(
        "rect",
        { x: 460, y: 85 },
        { geometry: { width: 70, height: 70, rx: 0 }, style: { ...style, fill: "#14b8a6" } },
      );
      const d = s.shape("rect", { x: 490, y: 115 }, { geometry: { width: 70, height: 70, rx: 0 } });
      s.combine([c, d], "exclude");
      return s.doc;
    },
  },
  {
    name: "text",
    title: "Text: fonts, weights, anchors and animation",
    checks: [
      "Top: a bold sans-serif title, centered, that fades in. The ampersand and the angle brackets show as written.",
      "Left column: serif, monospace and system-UI lines, each starting at the same left edge (anchored at the start).",
      "Right: a line ending at the right edge (anchored at the end), outlined in dark blue over a light fill.",
      "Bottom: a word that spins about its center and changes colour, and one that grows and shrinks.",
      "Fonts are the viewer's own, so letter shapes may differ between browsers; the positions shouldn't.",
    ],
    doc: () => {
      const s = new Scene("text", "Text", 480, 260);
      const ink: Partial<Style> = { fill: "#1e1b4b", stroke: "none" };
      const line = (
        content: string,
        transform: Partial<Transform>,
        font: Partial<TextGeometry>,
        style: Partial<Style> = ink,
      ) =>
        s.shape("text", transform, {
          geometry: measureText({ ...shapes.get("text").example(), content, ...font }),
          style,
        });
      const title = line("Primo & <text>", { x: 240, y: 36 }, { fontSize: 32, fontWeight: "bold" });
      s.preset(title, "fade-in");
      // Start-anchored: geometry is centered, so each line's center is half its width right of x = 30.
      for (const [i, fontFamily] of (["serif", "monospace", "system-ui"] as const).entries()) {
        const g: TextGeometry = measureText({
          ...shapes.get("text").example(),
          content: `A ${fontFamily} line`,
          fontSize: 18,
          fontFamily,
          anchor: "start",
        });
        line(g.content, { x: 30 + shapes.get("text").bounds(g).width / 2, y: 90 + i * 32 }, g);
      }
      const end: TextGeometry = measureText({
        ...shapes.get("text").example(),
        content: "Ends here",
        fontSize: 28,
        anchor: "end",
      });
      line(end.content, { x: 450 - shapes.get("text").bounds(end).width / 2, y: 130 }, end, {
        fill: "#c7d2fe",
        stroke: "#1e1b4b",
        strokeWidth: 1,
      });
      const spin = line("Spin", { x: 140, y: 210, rotation: -10 }, { fontSize: 36 });
      s.animate(spin, {
        timing: timing({ duration: 3000 }),
        tracks: [
          {
            prop: "rotate",
            keyframes: [
              { id: s.kf(), offset: 0, value: 0 },
              { id: s.kf(), offset: 1, value: 360 },
            ],
          },
          {
            prop: "fill",
            keyframes: [
              { id: s.kf(), offset: 0, value: "#1e1b4b" },
              { id: s.kf(), offset: 0.5, value: "#be185d" },
              { id: s.kf(), offset: 1, value: "#1e1b4b" },
            ],
          },
        ],
      });
      const grow = line("Grow", { x: 340, y: 210 }, { fontSize: 36, fontFamily: "serif" });
      s.preset(grow, "pulse");
      return s.doc;
    },
  },
];

export function getFixture(name: string): ExportFixture {
  const fixture = EXPORT_FIXTURES.find((f) => f.name === name);
  if (!fixture) throw new Error(`Unknown fixture "${name}"`);
  return fixture;
}
