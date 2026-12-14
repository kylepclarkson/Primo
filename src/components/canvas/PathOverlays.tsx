"use client";

import type { SVGProps } from "react";
import { apply } from "@/core/geometry/matrix";
import {
  formatPathData,
  mapSubpaths,
  segmentCount,
  segmentPathData,
} from "@/core/geometry/path-data";
import type { Vec2 } from "@/core/geometry/vec";
import { worldMatrix } from "@/core/model/selectors";
import { editablePath } from "@/editor/tools/path-edit";
import { CLOSE_RADIUS } from "@/editor/tools/pen";
import { useDocument, useUi } from "@/store/react";

/** Point and handle sizes, and the width of a segment's click area, in screen pixels. */
const POINT_SIZE = 8;
const HANDLE_RADIUS = 4;
const SEGMENT_HIT = 10;

const line = {
  fill: "none",
  stroke: "var(--accent)",
  strokeWidth: 1.5,
  vectorEffect: "non-scaling-stroke",
} as const;

const noPointer = { pointerEvents: "none" } as const;

/** A curve handle: a thin line from its anchor, and a dot at its end. */
function HandleMark({
  from,
  at,
  zoom,
  ...dot
}: { from: Vec2; at: Vec2; zoom: number } & Omit<SVGProps<SVGCircleElement>, "from">) {
  return (
    <>
      <line
        x1={from.x}
        y1={from.y}
        x2={at.x}
        y2={at.y}
        {...line}
        strokeWidth={1}
        style={noPointer}
      />
      <circle
        cx={at.x}
        cy={at.y}
        r={HANDLE_RADIUS / zoom}
        fill="white"
        stroke="var(--accent)"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
        {...dot}
      />
    </>
  );
}

/**
 * The pen tool's path so far: its points, the handles of the newest one, and
 * a dashed segment (curved, if the newest point has a handle) following the pointer.
 */
export function PenOverlay() {
  const pen = useUi((s) => s.pen);
  const zoom = useUi((s) => s.zoom);
  if (!pen) return null;
  const { points, cursor, closing } = pen;
  const last = points[points.length - 1];
  const size = POINT_SIZE / zoom;
  // Closing, the segment ends on the first point, and arrives along its handle.
  const end = closing && points[0] ? points[0] : cursor && { x: cursor.x, y: cursor.y };
  return (
    <g style={noPointer} data-overlay="pen">
      {points.length > 1 && (
        <path d={formatPathData([{ nodes: points, closed: false }])} {...line} />
      )}
      {last && end && (
        <path
          data-pen-next=""
          d={segmentPathData({ nodes: [last, end], closed: false }, 0)}
          {...line}
          strokeDasharray="4 3"
        />
      )}
      {last?.in && <HandleMark from={last} at={last.in} zoom={zoom} />}
      {last?.out && <HandleMark from={last} at={last.out} zoom={zoom} />}
      {points.map((p, i) => (
        <rect
          key={i}
          x={p.x - size / 2}
          y={p.y - size / 2}
          width={size}
          height={size}
          fill={i === 0 && closing ? "var(--accent)" : "white"}
          stroke="var(--accent)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {closing && points[0] && (
        // A ring around the first point: clicking now closes the shape.
        <circle
          data-closing=""
          cx={points[0].x}
          cy={points[0].y}
          r={CLOSE_RADIUS / zoom}
          {...line}
        />
      )}
    </g>
  );
}

/**
 * Points, curve handles and segments of the path being edited, drawn in
 * artboard space so they stay the same size on screen at every zoom and
 * transform. Each carries `data-vertex` or `data-segment` so the canvas can
 * tell the path edit tool what was grabbed.
 */
export function PathEditOverlay() {
  const doc = useDocument((s) => s.doc);
  const edit = useUi((s) => s.pathEdit);
  const zoom = useUi((s) => s.zoom);
  const mode = useUi((s) => s.mode);
  const path = edit && mode === "edit" ? editablePath(doc, edit.id) : null;
  if (!edit || !path) return null;

  const world = worldMatrix(doc, edit.id);
  const subpaths = mapSubpaths(path.vertices.subpaths(path.node.geometry), (p) => apply(world, p));
  const size = POINT_SIZE / zoom;
  const joinAt = edit.join && subpaths[edit.join.subpath]?.nodes[edit.join.index];
  const isSelected = (s: number, i: number) =>
    edit.vertex?.subpath === s && edit.vertex.index === i;
  const handle = (s: number, i: number, part: "in" | "out", at: Vec2, from: Vec2) => (
    <HandleMark
      key={part}
      from={from}
      at={at}
      zoom={zoom}
      data-vertex={`${s}:${i}:${part}`}
      aria-label={`Curve handle (${part === "in" ? "incoming" : "outgoing"})`}
      style={{ cursor: "move" }}
    />
  );

  return (
    <g data-overlay="path-edit">
      <path d={formatPathData(subpaths)} {...line} style={noPointer} />
      {subpaths.map((s, si) =>
        Array.from({ length: segmentCount(s) }, (_, i) => {
          return (
            <path
              key={`seg-${si}-${i}`}
              data-segment={`${si}:${i}`}
              aria-label="Add a point"
              d={segmentPathData(s, i)}
              fill="none"
              stroke="transparent"
              strokeWidth={SEGMENT_HIT}
              vectorEffect="non-scaling-stroke"
              pointerEvents="stroke"
              style={{ cursor: "copy" }}
            />
          );
        }),
      )}
      {subpaths.map((s, si) =>
        s.nodes.map((n, i) => (
          <g key={`pt-${si}-${i}`}>
            {n.in && handle(si, i, "in", n.in, n)}
            {n.out && handle(si, i, "out", n.out, n)}
            <rect
              data-vertex={`${si}:${i}:anchor`}
              aria-label="Path point"
              x={n.x - size / 2}
              y={n.y - size / 2}
              width={size}
              height={size}
              fill={isSelected(si, i) ? "var(--accent)" : "white"}
              stroke="var(--accent)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
              style={{ cursor: "move" }}
            />
          </g>
        )),
      )}
      {joinAt && (
        // A ring around the other end: letting go here closes the piece.
        <circle
          data-closing=""
          cx={joinAt.x}
          cy={joinAt.y}
          r={CLOSE_RADIUS / zoom}
          {...line}
          style={noPointer}
        />
      )}
    </g>
  );
}
