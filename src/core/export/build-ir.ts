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
 */
import { easingToCss } from "../animation/easing";
import { timingProblems } from "../animation/timing";
import {
  GROUP_ANIM_PROPS,
  type AnimationTiming,
  type Keyframe,
  type Track,
} from "../animation/types";
import { isCssSafeId } from "../model/ids";
import type { NodeId, PrimoDocument, SceneNode, ShapeNode, Transform } from "../model/types";
import { shapes, type ShapeRegistry } from "../shapes";
import { ExportError } from "./errors";
import { num, safeColor } from "./format";
import type { ExportIR, IRAnimation, IRStop, IRTiming, IRTrack, SvgNode } from "./ir";
import { keyframesName, nodeClassName, rootClassName } from "./names";

export interface BuildOptions {
  registry?: ShapeRegistry;
}

/** Draw-on: stroke-dashoffset for "hidden". Slightly over 1 so no round-cap dot shows. */
const DRAW_HIDDEN = 1.001;
/** Dash pattern for draw-on with pathLength="1": a dash covering the whole path, then a longer gap. */
const DRAW_DASHARRAY = "1 2";

export function buildIR(doc: PrimoDocument, options: BuildOptions = {}): ExportIR {
  const registry = options.registry ?? shapes;
  const { width, height, background } = doc.artboard;
  const animations: IRAnimation[] = [];

  const children: SvgNode[] = [{ tag: "title", attrs: {}, children: [], text: doc.name }];
  if (background !== null) {
    children.push(
      el("rect", { width, height, fill: safeColor(background, "Artboard background") }),
    );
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
        ? shapeElement(node, registry, animation)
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

  for (const id of doc.root) {
    const child = visit(id);
    if (child) children.push(child);
  }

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
  node: ShapeNode,
  registry: ShapeRegistry,
  animation: IRAnimation | null,
): SvgNode {
  const def = registry.get(node.shape);
  const parsed = def.schema.safeParse(node.geometry);
  if (!parsed.success) throw new ExportError(`Node "${node.id}": invalid ${node.shape} geometry`);

  const { tag, attrs } = def.toElement(parsed.data);
  const { style } = node;
  const where = `Node "${node.id}"`;
  const out: SvgNode["attrs"] = { ...attrs, fill: safeColor(style.fill, `${where} fill`) };
  const stroke = safeColor(style.stroke, `${where} stroke`);
  out.stroke = stroke;
  const strokeAnimated = animation?.tracks.some((t) => t.prop === "stroke" || t.prop === "draw");
  if (stroke !== "none" || strokeAnimated) out["stroke-width"] = style.strokeWidth;
  if (style.opacity !== 1) out.opacity = style.opacity;
  if (animation?.tracks.some((t) => t.prop === "draw")) out.pathLength = 1;
  return el(tag, out);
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
  let declaration: [string, string];
  switch (prop) {
    case "translate": {
      const v = kf.value;
      if (typeof v !== "object" || v === null || !Number.isFinite(v.x) || !Number.isFinite(v.y)) {
        throw new ExportError(`${where}: expected {x, y}`);
      }
      declaration = ["translate", `${num(v.x)}px ${num(v.y)}px`];
      break;
    }
    case "rotate":
      declaration = ["rotate", `${num(number())}deg`];
      break;
    case "scale":
      declaration = ["scale", num(number())];
      break;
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
