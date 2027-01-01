/**
 * Document → Export IR. The only code that walks the document for output.
 *
 * Every visible node becomes two nested elements (plan §6.2, refined in §11):
 *
 *   <g transform="translate(x y)">                  ← position only, never animated
 *     <rect class="primo-P-N"                        ← class only when animated
 *           transform="rotate(r) scale(sx sy)" …/>   ← resting rotation and scale
 *   </g>
 *
 * Animations use the individual CSS `translate`, `rotate` and `scale`
 * properties. CSS applies them after the element's own `transform`, about the
 * same origin (the node's center, which is local (0,0)). So animated motion is
 * in screen orientation, centered on the shape, on top of its resting pose.
 * Groups use the same pattern with an inner `<g>` holding their children.
 *
 * A gradient fill or stroke becomes a `<linearGradient>` or `<radialGradient>`
 * in a `<defs>` at the top, in the shape's own coordinates (`userSpaceOnUse`),
 * so it turns and scales with the shape. Its colors are attributes, so the
 * SVG looks right without the CSS; an animated gradient animates the stops'
 * colors. A stroke's gradient spans the shape's bounds grown by half the
 * stroke width, so it covers the whole stroke and a straight line still has
 * a box to lay it over.
 */
import { easingToCss } from "../animation/easing";
import { timingProblems } from "../animation/timing";
import {
  GROUP_ANIM_PROPS,
  type AnimationTiming,
  type Keyframe,
  type Track,
} from "../animation/types";
import { inflate, type Rect } from "../geometry/bbox";
import type { Vec2 } from "../geometry/vec";
import { isCssSafeId } from "../model/ids";
import {
  isGradient,
  isPaintProp,
  linearEnds,
  radialCircle,
  stopsProblem,
  type Gradient,
  type PaintProp,
  type StopPaint,
} from "../model/paint";
import type { NodeId, PrimoDocument, SceneNode, ShapeNode, Transform } from "../model/types";
import { shapes, type ShapeRegistry } from "../shapes";
import { ExportError } from "./errors";
import { isSafeStopColor, num, safeColor } from "./format";
import type { ExportIR, IRAnimation, IRStop, IRTiming, IRTrack, SvgNode } from "./ir";
import { gradientId, keyframesName, nodeClassName, rootClassName, stopClassName } from "./names";

export interface BuildOptions {
  registry?: ShapeRegistry;
  /**
   * Include the artboard's solid background as the first `<rect>` (the
   * default). The editor passes false and draws the background itself, under
   * its grid. The colour is checked either way.
   */
  background?: boolean;
}

/** Draw-on: stroke-dashoffset for "hidden". Slightly over 1 so no round-cap dot shows. */
const DRAW_HIDDEN = 1.001;
/** Dash pattern for draw-on with pathLength="1": a dash covering the whole path, then a longer gap. */
const DRAW_DASHARRAY = "1 2";

export function buildIR(doc: PrimoDocument, options: BuildOptions = {}): ExportIR {
  const registry = options.registry ?? shapes;
  const { width, height, background } = doc.artboard;
  const animations: IRAnimation[] = [];
  /** Gradients, for the `<defs>`. */
  const paints: SvgNode[] = [];

  const children: SvgNode[] = [{ tag: "title", attrs: {}, children: [], text: doc.name }];
  if (background !== null) {
    const fill = safeColor(background, "Artboard background");
    if (options.background !== false) children.push(el("rect", { width, height, fill }));
  }

  const visit = (id: NodeId): SvgNode | null => {
    const node = doc.nodes[id];
    if (!node) throw new ExportError(`Missing node "${id}"`);
    if (!node.visible) return null;
    if (!isCssSafeId(node.id)) throw new ExportError(`Node id "${node.id}" is not CSS-safe`);
    if (node.kind === "shape" && !registry.has(node.shape)) {
      throw new ExportError(`Node "${node.id}": unknown shape "${node.shape}"`);
    }

    const animation = buildAnimation(doc.projectId, node, registry);
    if (animation) animations.push(animation);

    const inner =
      node.kind === "shape"
        ? shapeElement(doc.projectId, node, registry, animation, paints, animations)
        : el(
            "g",
            {},
            node.children.map(visit).filter((c): c is SvgNode => c !== null),
          );
    // class and transform first, for readable output.
    const pose = poseTransform(node.transform);
    inner.attrs = {
      ...(animation ? { class: animation.className } : {}),
      ...(pose ? { transform: pose } : {}),
      ...inner.attrs,
    };
    inner.nodeId = node.id;

    const position = positionTransform(node.transform);
    return el("g", position ? { transform: position } : {}, [inner]);
  };

  const scene: SvgNode[] = [];
  for (const id of doc.root) {
    const child = visit(id);
    if (child) scene.push(child);
  }
  // After the <title>, before anything that uses them.
  if (paints.length > 0) children.splice(1, 0, el("defs", {}, paints));
  children.push(...scene);

  const svg = el(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${num(width)} ${num(height)}`,
      width,
      height,
      class: rootClassName(doc.projectId),
      role: "img",
    },
    children,
  );
  return { projectId: doc.projectId, svg, animations };
}

const el = (tag: string, attrs: SvgNode["attrs"] = {}, children: SvgNode[] = []): SvgNode => ({
  tag,
  attrs,
  children,
});

/** `translate(x y)`, or null at the origin. */
function positionTransform(t: Transform): string | null {
  const [x, y] = [num(t.x), num(t.y)];
  return x === "0" && y === "0" ? null : `translate(${x} ${y})`;
}

/** `rotate(r) scale(sx sy)` (identity parts omitted), or null. */
function poseTransform(t: Transform): string | null {
  const parts: string[] = [];
  if (num(t.rotation) !== "0") parts.push(`rotate(${num(t.rotation)})`);
  const [sx, sy] = [num(t.scaleX), num(t.scaleY)];
  if (sx !== "1" || sy !== "1") parts.push(sx === sy ? `scale(${sx})` : `scale(${sx} ${sy})`);
  return parts.length > 0 ? parts.join(" ") : null;
}

function shapeElement(
  projectId: string,
  node: ShapeNode,
  registry: ShapeRegistry,
  animation: IRAnimation | null,
  paints: SvgNode[],
  animations: IRAnimation[],
): SvgNode {
  const def = registry.get(node.shape);
  const parsed = def.schema.safeParse(node.geometry);
  if (!parsed.success) throw new ExportError(`Node "${node.id}": invalid ${node.shape} geometry`);

  const { tag, attrs, text } = def.toElement(parsed.data);
  const { style } = node;
  /** The `fill` or `stroke` attribute; a gradient also adds its element and stop animations. */
  const paint = (prop: PaintProp): string => {
    const value = style[prop];
    const where = `Node "${node.id}" ${prop}`;
    if (!isGradient(value)) return safeColor(value, where);
    const id = gradientId(projectId, node.id, prop);
    const stops = stopAnimations(projectId, node, prop, value);
    const bounds = def.bounds(parsed.data);
    const box = prop === "stroke" ? inflate(bounds, style.strokeWidth / 2) : bounds;
    paints.push(gradientElement(id, value, box, stops, where));
    animations.push(...stops.filter((s): s is IRAnimation => s !== null));
    return `url(#${id})`;
  };
  // Fill first: its gradient comes first in the `<defs>`.
  const fill = paint("fill");
  const stroke = paint("stroke");
  const out: SvgNode["attrs"] = { ...attrs, fill, stroke };
  const strokeAnimated = animation?.tracks.some((t) => t.prop === "stroke" || t.prop === "draw");
  if (stroke !== "none" || strokeAnimated) out["stroke-width"] = style.strokeWidth;
  if (style.opacity !== 1) out.opacity = style.opacity;
  if (animation?.tracks.some((t) => t.prop === "draw")) out.pathLength = 1;
  const element = el(tag, out);
  if (text !== undefined) element.text = text;
  return element;
}

/** A gradient's element, in the shape's own coordinates (`box` is what it spans). `where` names the node and paint. */
function gradientElement(
  id: string,
  gradient: Gradient,
  box: Rect,
  animated: readonly (IRAnimation | null)[],
  where: string,
): SvgNode {
  const problem = stopsProblem(gradient.stops);
  if (problem) throw new ExportError(`${where}: ${problem}`);
  const stops = gradient.stops.map((stop, i) => {
    if (!(stop.offset >= 0 && stop.offset <= 1) || !(stop.opacity >= 0 && stop.opacity <= 1)) {
      throw new ExportError(`${where}: stop ${i + 1} is out of range`);
    }
    const attrs: SvgNode["attrs"] = {
      ...(animated[i] ? { class: animated[i].className } : {}),
      offset: stop.offset,
      "stop-color": stopColor(stop.color, `${where} stop ${i + 1}`),
    };
    if (stop.opacity !== 1) attrs["stop-opacity"] = stop.opacity;
    return el("stop", attrs);
  });
  const spread: SvgNode["attrs"] =
    gradient.spread === "pad" ? {} : { spreadMethod: gradient.spread };
  if (gradient.kind === "linear") {
    const ends = linearEnds(gradient.angle, box);
    return el("linearGradient", { id, gradientUnits: "userSpaceOnUse", ...ends, ...spread }, stops);
  }
  const { cx, cy, r, fx, fy } = radialCircle(gradient, box);
  if (!(r >= 0)) throw new ExportError(`${where}: the radius can't be negative`);
  const focus: SvgNode["attrs"] = gradient.focus ? { fx, fy } : {};
  return el(
    "radialGradient",
    { id, gradientUnits: "userSpaceOnUse", cx, cy, r, ...focus, ...spread },
    stops,
  );
}

function stopColor(value: string, where: string): string {
  if (!isSafeStopColor(value))
    throw new ExportError(`${where}: "${value}" is not a supported color`);
  return value.trim();
}

/**
 * The animations of a gradient fill's or stroke's stops, one per stop (null
 * for a stop the `prop` track never changes). Each animated stop gets its own class and
 * `@keyframes` for `stop-color` and `stop-opacity`, with the node's timing.
 */
function stopAnimations(
  projectId: string,
  node: ShapeNode,
  prop: PaintProp,
  gradient: Gradient,
): (IRAnimation | null)[] {
  const track = node.animation.tracks.find((t) => t.prop === prop);
  if (!track || track.keyframes.length === 0) return gradient.stops.map(() => null);
  const where = `Node "${node.id}" ${prop} keyframe`;
  const values = track.keyframes.map((kf): StopPaint[] => {
    const v = kf.value;
    if (!Array.isArray(v) || v.length !== gradient.stops.length) {
      throw new ExportError(`${where}: expected one color per gradient stop`);
    }
    return v;
  });
  const timing = timingToIR(node.id, node.animation.timing);
  const offsets = separateOffsets(track.keyframes.map((kf) => kf.offset));
  const easings = track.keyframes.map((kf) => (kf.easing ? easingToCss(kf.easing) : undefined));

  return gradient.stops.map((stop, i) => {
    const className = stopClassName(projectId, node.id, prop, i);
    const tracks: IRTrack[] = [];
    const add = (part: "color" | "opacity", declaration: (v: StopPaint) => [string, string]) => {
      if (values.every((v) => v[i][part] === stop[part])) return;
      tracks.push({
        prop,
        name: `${className}-${part}`,
        stops: values.map((v, k) => ({
          offset: offsets[k],
          declarations: [declaration(v[i])],
          ...(easings[k] ? { easing: easings[k] } : {}),
        })),
      });
    };
    add("color", (v) => ["stop-color", stopColor(v.color, where)]);
    add("opacity", (v) => {
      if (!(v.opacity >= 0 && v.opacity <= 1))
        throw new ExportError(`${where}: opacity out of range`);
      return ["stop-opacity", num(v.opacity)];
    });
    if (tracks.length === 0) return null;
    return { nodeId: node.id, target: "stop", className, timing, base: [], tracks };
  });
}

function timingToIR(nodeId: string, t: AnimationTiming): IRTiming {
  const problems = timingProblems(t);
  if (problems.length > 0) throw new ExportError(`Node "${nodeId}" timing: ${problems.join("; ")}`);
  return {
    duration: `${num(t.duration)}ms`,
    delay: `${num(t.delay)}ms`,
    easing: easingToCss(t.easing),
    iterations: t.iterations === "infinite" ? "infinite" : num(t.iterations),
    direction: t.direction,
    fillMode: t.fillMode,
  };
}

function buildAnimation(
  projectId: string,
  node: SceneNode,
  registry: ShapeRegistry,
): IRAnimation | null {
  const allowed = (track: Track): boolean => {
    if (track.keyframes.length === 0) return false;
    if (node.kind === "group") return GROUP_ANIM_PROPS.includes(track.prop);
    // A gradient fill or stroke animates its stops instead (see `stopAnimations`).
    if (isPaintProp(track.prop) && isGradient(node.style[track.prop])) return false;
    if (track.prop === "draw") return registry.get(node.shape).supportsDraw;
    return true;
  };
  const tracks = node.animation.tracks.filter(allowed);
  if (tracks.length === 0) return null;

  const staticOpacity = node.kind === "shape" ? node.style.opacity : 1;
  const irTracks: IRTrack[] = tracks.map((track) => {
    const offsets = separateOffsets(track.keyframes.map((kf) => kf.offset));
    return {
      prop: track.prop,
      name: keyframesName(projectId, node.id, track.prop),
      stops: track.keyframes.map((kf, i) => ({
        ...stopFor(node.id, track.prop, kf, staticOpacity),
        offset: offsets[i],
      })),
    };
  });

  return {
    nodeId: node.id,
    target: "node",
    className: nodeClassName(projectId, node.id),
    timing: timingToIR(node.id, node.animation.timing),
    base: tracks.some((t) => t.prop === "draw") ? [["stroke-dasharray", DRAW_DASHARRAY]] : [],
    tracks: irTracks,
  };
}

/** Smallest gap between stops: 0.001%, the precision of exported percentages. */
const OFFSET_STEP = 0.00001;

/**
 * Keyframes may share an offset to make an instant jump, but CSS merges
 * stops with the same percentage (the last one wins). So each repeat moves
 * 0.001% later, or earlier at 100%. Input must be sorted.
 */
export function separateOffsets(offsets: readonly number[]): number[] {
  const out = [...offsets];
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + OFFSET_STEP);
  for (let i = out.length - 1; i >= 0; i--) {
    const ceiling = i === out.length - 1 ? 1 : out[i + 1] - OFFSET_STEP;
    out[i] = Math.max(0, Math.min(out[i], ceiling));
  }
  return out;
}

function stopFor(nodeId: string, prop: Track["prop"], kf: Keyframe, staticOpacity: number): IRStop {
  const where = `Node "${nodeId}" ${prop} keyframe`;
  const number = (): number => {
    if (typeof kf.value !== "number" || !Number.isFinite(kf.value)) {
      throw new ExportError(`${where}: expected a number`);
    }
    return kf.value;
  };
  const vec = (): Vec2 => {
    const v = kf.value;
    if (
      typeof v !== "object" ||
      v === null ||
      Array.isArray(v) ||
      !Number.isFinite(v.x) ||
      !Number.isFinite(v.y)
    ) {
      throw new ExportError(`${where}: expected {x, y}`);
    }
    return v;
  };
  let declaration: [string, string];
  switch (prop) {
    case "translate": {
      const v = vec();
      declaration = ["translate", `${num(v.x)}px ${num(v.y)}px`];
      break;
    }
    case "rotate":
      declaration = ["rotate", `${num(number())}deg`];
      break;
    case "scale": {
      // One value when both axes match, so uniform scale exports as it always has.
      const v = vec();
      const [x, y] = [num(v.x), num(v.y)];
      declaration = ["scale", x === y ? x : `${x} ${y}`];
      break;
    }
    case "opacity":
      declaration = ["opacity", num(Math.min(1, Math.max(0, number())) * staticOpacity)];
      break;
    case "draw": {
      const shown = Math.min(1, Math.max(0, number()));
      declaration = ["stroke-dashoffset", num((1 - shown) * DRAW_HIDDEN)];
      break;
    }
    case "fill":
    case "stroke":
      if (typeof kf.value !== "string") throw new ExportError(`${where}: expected a color`);
      declaration = [prop, safeColor(kf.value, where)];
      break;
  }
  return {
    offset: kf.offset,
    declarations: [declaration],
    ...(kf.easing ? { easing: easingToCss(kf.easing) } : {}),
  };
}
