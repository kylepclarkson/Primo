"use client";

import { createElement, useId } from "react";
import { reactPropName, SvgNodeView } from "./SvgNodeView";
import { formatPoints } from "@/core/geometry/num";
import { apply, invert, type Mat2D } from "@/core/geometry/matrix";
import { center, corners, type Rect } from "@/core/geometry/bbox";
import { posedWorldMatrix } from "@/core/animation/pose";
import { poseFrame, poseOf } from "@/editor/auto-key";
import { HANDLE_DIRECTIONS, HANDLE_IDS, type HandleId } from "@/core/geometry/handles";
import { sub, type Vec2 } from "@/core/geometry/vec";
import { boundsIn, drawOrder, worldMatrix } from "@/core/model/selectors";
import { localBounds } from "@/core/model/transform-node";
import { handleTarget, isClickable } from "@/editor/tools/select";
import { defaultStyle } from "@/core/model/defaults";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { shapes } from "@/core/shapes";
import { useDocument, usePoseTime, useUi } from "@/store/react";

/**
 * Overlays are drawn in artboard units but with `non-scaling-stroke`, so
 * their lines stay 1px on screen at every zoom. None of them take pointer
 * events: clicks go through to the scene.
 */
const overlay = { pointerEvents: "none" } as const;

/** The box auto-key's handles act on, and the matrix that maps it to the artboard. */
function posedBox(
  doc: PrimoDocument,
  id: NodeId,
  time: number,
): { box: Rect; world: Mat2D } | null {
  const pose = poseOf(doc, id, time);
  return pose.box && { box: pose.box, world: poseFrame(pose) };
}

/** Grid lines are hidden when they'd be closer than this on screen (px). */
const MIN_GRID_SPACING = 6;

export function GridOverlay() {
  const id = useId();
  const { width, height } = useDocument((s) => s.doc.artboard);
  const size = useDocument((s) => s.doc.grid.size);
  const show = useUi((s) => s.showGrid);
  const zoom = useUi((s) => s.zoom);
  if (!show || size * zoom < MIN_GRID_SPACING) return null;
  return (
    <g style={overlay} data-overlay="grid">
      <defs>
        <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
          <path
            d={`M ${size} 0 L 0 0 0 ${size}`}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.12}
            vectorEffect="non-scaling-stroke"
          />
        </pattern>
      </defs>
      <rect width={width} height={height} fill={`url(#${id})`} />
    </g>
  );
}

/** Outline of a node in artboard space: its local bounds, rotated and scaled with it. */
export function nodeOutline(doc: PrimoDocument, id: NodeId): string | null {
  const world = worldMatrix(doc, id);
  const local = boundsIn(doc, id, invert(world));
  return local ? formatPoints(corners(local).map((p) => apply(world, p))) : null;
}

export function SelectionOverlay() {
  const doc = useDocument((s) => s.doc);
  const selection = useUi((s) => s.selection);
  const mode = useUi((s) => s.mode);
  const editing = useUi((s) => s.pathEdit?.id);
  const time = usePoseTime();
  // Outlines follow the resting pose, so they'd be wrong while shapes animate
  // (unless auto-key draws them on the pose at the playhead).
  if (mode === "preview" && time === null) return null;
  return (
    <g style={overlay} data-overlay="selection">
      {selection.map((id) => {
        // A path whose points are being edited shows its outline instead.
        if (!(id in doc.nodes) || id === editing) return null;
        const posed = time === null ? null : posedBox(doc, id, time);
        const points =
          time === null
            ? nodeOutline(doc, id)
            : posed && formatPoints(corners(posed.box).map((p) => apply(posed.world, p)));
        return points ? (
          <polygon
            key={id}
            points={points}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        ) : null;
      })}
    </g>
  );
}

/** Width of the invisible hit area along unfilled shapes, in screen pixels. */
const HIT_STROKE = 12;

/**
 * Unfilled shapes (lines, outlines) can only be clicked on their stroke. This
 * layer gives each one an invisible, wide stroke that carries the same
 * `data-node-id`, so they're easy to click, and shapes hit over their whole
 * box (`hitBounds`: text) an invisible box. Editor-only: not part of the scene.
 */
export function HitOverlay() {
  const id = useId();
  const doc = useDocument((s) => s.doc);
  const time = usePoseTime();
  const { width, height } = doc.artboard;
  // The canvas lets handles reach past the artboard, but the scene is clipped
  // to it, so the hit areas are too.
  return (
    <g data-overlay="hit" clipPath={`url(#${id})`}>
      <defs>
        <clipPath id={id}>
          <rect width={width} height={height} />
        </clipPath>
      </defs>
      {drawOrder(doc).map((id) => {
        const node = doc.nodes[id];
        if (node.kind !== "shape" || !isClickable(doc, id)) return null;
        const def = shapes.get(node.shape);
        if (!def.hitBounds && node.style.fill !== "none") return null;
        if (!def.schema.safeParse(node.geometry).success) return null;
        const { a, b, c, d, e, f } =
          time === null ? worldMatrix(doc, node.id) : posedWorldMatrix(doc, node.id, time);
        const common = {
          key: node.id,
          "data-node-id": node.id,
          transform: `matrix(${a} ${b} ${c} ${d} ${e} ${f})`,
        };
        if (def.hitBounds) {
          // The whole box, so a click between letters still lands.
          const box = def.bounds(node.geometry);
          return createElement("rect", {
            ...common,
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            fill: "transparent",
            pointerEvents: "all",
          });
        }
        const { tag, attrs } = def.toElement(node.geometry);
        const props: Record<string, string | number> = {};
        for (const [k, v] of Object.entries(attrs)) props[reactPropName(k)] = v;
        return createElement(tag, {
          ...props,
          ...common,
          fill: "none",
          stroke: "transparent",
          strokeWidth: HIT_STROKE,
          vectorEffect: "non-scaling-stroke",
          pointerEvents: "stroke",
        });
      })}
    </g>
  );
}

/** The shape being drawn, before it's added to the document. */
export function DraftOverlay() {
  const id = useId();
  const draft = useUi((s) => s.draft);
  const { width, height } = useDocument((s) => s.doc.artboard);
  if (!draft) return null;
  const def = shapes.get(draft.shape);
  const { tag, attrs, text } = def.toElement(draft.geometry);
  const style = { ...defaultStyle(), ...def.defaultStyle?.(draft.geometry) };
  const node = {
    tag,
    attrs: {
      ...attrs,
      // New shapes start with a solid fill and stroke.
      fill: typeof style.fill === "string" ? style.fill : "none",
      stroke: typeof style.stroke === "string" ? style.stroke : "none",
      "stroke-width": style.strokeWidth,
    },
    children: [],
    text,
  };
  // Clipped to the artboard, as the finished shape will be.
  return (
    <g style={overlay} data-overlay="draft" clipPath={`url(#${id})`}>
      <defs>
        <clipPath id={id}>
          <rect width={width} height={height} />
        </clipPath>
      </defs>
      <g opacity={0.6} transform={`translate(${draft.center.x} ${draft.center.y})`}>
        <SvgNodeView node={node} />
      </g>
    </g>
  );
}

/** The marquee being dragged by the select tool. */
export function MarqueeOverlay() {
  const marquee = useUi((s) => s.marquee);
  if (!marquee) return null;
  return (
    <rect
      data-overlay="marquee"
      style={overlay}
      {...marquee}
      fill="var(--accent)"
      fillOpacity={0.08}
      stroke="var(--accent)"
      strokeWidth={1}
      vectorEffect="non-scaling-stroke"
    />
  );
}

/** Handle size and the rotate knob's distance from the top edge, in screen pixels. */
const HANDLE_SIZE = 8;
const KNOB_RADIUS = 5;
const KNOB_OFFSET = 24;

/** Resize cursors, every 45° starting from pointing right. */
const RESIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];

/** The resize cursor for a handle pointing along `dir` on screen. */
export function resizeCursor(dir: Vec2): string {
  const deg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
  const step = ((Math.round(deg / 45) % 4) + 4) % 4;
  return RESIZE_CURSORS[step];
}

export interface HandleLayout {
  handles: { id: HandleId; point: Vec2; cursor: string }[];
  /** The rotate knob and the top-edge point it hangs from. */
  knob: Vec2;
  knobBase: Vec2;
}

/**
 * Where a node's handles go on the artboard: on its rotated bounds, with the
 * knob `KNOB_OFFSET` screen pixels beyond the top edge. Null for nodes
 * without bounds.
 */
export function handleLayout(doc: PrimoDocument, id: NodeId, zoom: number): HandleLayout | null {
  const b = localBounds(doc, id);
  return b && boxHandleLayout(b, worldMatrix(doc, id), zoom);
}

/**
 * Handles on the pose at `time`, for auto-key: on the box the animated scale
 * stretches (see `poseOf`), turned by the animated rotation.
 */
export function posedHandleLayout(
  doc: PrimoDocument,
  id: NodeId,
  time: number,
  zoom: number,
): HandleLayout | null {
  const posed = posedBox(doc, id, time);
  return posed && boxHandleLayout(posed.box, posed.world, zoom);
}

/** Handles on box `b`, which `world` maps to the artboard. */
function boxHandleLayout(b: Rect, world: Mat2D, zoom: number): HandleLayout {
  const c = center(b);
  const at = (d: Vec2) =>
    apply(world, { x: c.x + (d.x * b.width) / 2, y: c.y + (d.y * b.height) / 2 });
  const mid = at({ x: 0, y: 0 });
  const handles = HANDLE_IDS.map((h) => {
    const point = at(HANDLE_DIRECTIONS[h]);
    const out = sub(point, mid);
    // A flat shape has handles on its center line: fall back to the local direction.
    const dir =
      Math.hypot(out.x, out.y) > 1e-9
        ? out
        : sub(apply(world, HANDLE_DIRECTIONS[h]), apply(world, { x: 0, y: 0 }));
    return { id: h, point, cursor: resizeCursor(dir) };
  });
  const knobBase = at({ x: 0, y: -1 });
  let up = sub(knobBase, mid);
  if (Math.hypot(up.x, up.y) < 1e-9)
    up = sub(apply(world, { x: 0, y: -1 }), apply(world, { x: 0, y: 0 }));
  const len = Math.hypot(up.x, up.y) || 1;
  const knob = {
    x: knobBase.x + (up.x / len) * (KNOB_OFFSET / zoom),
    y: knobBase.y + (up.y / len) * (KNOB_OFFSET / zoom),
  };
  return { handles, knob, knobBase };
}

/**
 * Resize handles and the rotate knob for a single selection. They stay the
 * same size on screen at every zoom, and carry `data-handle` so the canvas
 * can tell the select tool which one was grabbed. Hidden in preview mode,
 * except with auto-key, which puts them on the pose at the playhead.
 */
export function HandlesOverlay() {
  const doc = useDocument((s) => s.doc);
  const selection = useUi((s) => s.selection);
  const zoom = useUi((s) => s.zoom);
  const mode = useUi((s) => s.mode);
  const editingPoints = useUi((s) => s.pathEdit !== null);
  const time = usePoseTime();
  const id = handleTarget(doc, selection);
  let layout: HandleLayout | null = null;
  if (id && !editingPoints) {
    if (time !== null) layout = posedHandleLayout(doc, id, time, zoom);
    else if (mode === "edit") layout = handleLayout(doc, id, zoom);
  }
  if (!layout) return null;
  const size = HANDLE_SIZE / zoom;
  const common = {
    fill: "white",
    stroke: "var(--accent)",
    strokeWidth: 1,
    vectorEffect: "non-scaling-stroke",
  } as const;
  return (
    <g data-overlay="handles">
      <line
        x1={layout.knobBase.x}
        y1={layout.knobBase.y}
        x2={layout.knob.x}
        y2={layout.knob.y}
        stroke="var(--accent)"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
        style={overlay}
      />
      <circle
        data-handle="rotate"
        aria-label="Rotate"
        cx={layout.knob.x}
        cy={layout.knob.y}
        r={KNOB_RADIUS / zoom}
        style={{ cursor: "grab" }}
        {...common}
      />
      {layout.handles.map((h) => (
        <rect
          key={h.id}
          data-handle={h.id}
          aria-label={`Resize ${h.id}`}
          x={h.point.x - size / 2}
          y={h.point.y - size / 2}
          width={size}
          height={size}
          style={{ cursor: h.cursor }}
          {...common}
        />
      ))}
    </g>
  );
}
