"use client";

import { createElement, useId } from "react";
import { reactPropName, SvgNodeView } from "./SvgNodeView";
import { formatPoints } from "@/core/geometry/num";
import { apply, invert } from "@/core/geometry/matrix";
import { corners } from "@/core/geometry/bbox";
import { ancestors, boundsIn, drawOrder, worldMatrix } from "@/core/model/selectors";
import { defaultStyle } from "@/core/model/defaults";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { shapes } from "@/core/shapes";
import { useDocument, useUi } from "@/store/react";

/**
 * Overlays are drawn in artboard units but with `non-scaling-stroke`, so
 * their lines stay 1px on screen at every zoom. None of them take pointer
 * events: clicks go through to the scene.
 */
const overlay = { pointerEvents: "none" } as const;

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
  return (
    <g style={overlay} data-overlay="selection">
      {selection.map((id) => {
        if (!(id in doc.nodes)) return null;
        const points = nodeOutline(doc, id);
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

/** True if the node and everything above it are visible and unlocked (clickable). */
const isClickable = (doc: PrimoDocument, id: NodeId): boolean =>
  [id, ...ancestors(doc, id)].every((i) => doc.nodes[i].visible && !doc.nodes[i].locked);

/**
 * Unfilled shapes (lines, outlines) can only be clicked on their stroke. This
 * layer gives each one an invisible, wide stroke that carries the same
 * `data-node-id`, so they're easy to click. Editor-only: not part of the scene.
 */
export function HitOverlay() {
  const doc = useDocument((s) => s.doc);
  return (
    <g data-overlay="hit">
      {drawOrder(doc).map((id) => {
        const node = doc.nodes[id];
        if (node.kind !== "shape" || node.style.fill !== "none" || !isClickable(doc, id)) {
          return null;
        }
        const def = shapes.get(node.shape);
        if (!def.schema.safeParse(node.geometry).success) return null;
        const { tag, attrs } = def.toElement(node.geometry);
        const { a, b, c, d, e, f } = worldMatrix(doc, node.id);
        const props: Record<string, string | number> = {};
        for (const [k, v] of Object.entries(attrs)) props[reactPropName(k)] = v;
        return createElement(tag, {
          ...props,
          key: node.id,
          "data-node-id": node.id,
          transform: `matrix(${a} ${b} ${c} ${d} ${e} ${f})`,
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
  const draft = useUi((s) => s.draft);
  if (!draft) return null;
  const def = shapes.get(draft.shape);
  const { tag, attrs } = def.toElement(draft.geometry);
  const style = { ...defaultStyle(), ...def.defaultStyle?.(draft.geometry) };
  const node = {
    tag,
    attrs: {
      ...attrs,
      fill: style.fill,
      stroke: style.stroke,
      "stroke-width": style.strokeWidth,
    },
    children: [],
  };
  return (
    <g
      style={overlay}
      data-overlay="draft"
      opacity={0.6}
      transform={`translate(${draft.center.x} ${draft.center.y})`}
    >
      <SvgNodeView node={node} />
    </g>
  );
}
