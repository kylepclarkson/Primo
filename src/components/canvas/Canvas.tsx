"use client";

import { useAnimationClock } from "../preview/useAnimationClock";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  createToolContext,
  createTools,
  pointerDown,
  type HandleTarget,
  type Tool,
  type ToolPointerEvent,
} from "@/editor/tools";
import { controlOwnsKey } from "@/editor/keymap";
import { eventToArtboard } from "@/editor/pointer";
import {
  panScroll,
  pasteboard,
  scrollToCenter,
  viewCenter,
  type PanStart,
  type Scroll,
  type ViewportSize,
} from "@/editor/view";
import type { Vec2 } from "@/core/geometry/vec";
import { nodeValueAt, restValue } from "@/core/animation/sample";
import { ancestors } from "@/core/model/selectors";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import type { VertexPart } from "@/core/shapes/types";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import { HAND_TOOL, PATH_EDIT_TOOL, PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
import {
  DraftOverlay,
  GridOverlay,
  HandlesOverlay,
  HitOverlay,
  MarqueeOverlay,
  SelectionOverlay,
} from "./overlays";
import { PathEditOverlay, PenOverlay } from "./PathOverlays";
import { SceneView } from "./SceneView";

/** `"subpath:index"`, as path overlays write it in `data-segment`. */
function parseRef(text: string) {
  const [subpath, index] = text.split(":").map(Number);
  return { subpath, index };
}

/** `"subpath:index:part"`, as the path edit overlay writes it in `data-vertex`. */
function parseVertex(text: string) {
  const part = text.split(":")[2] as VertexPart;
  return { ref: parseRef(text), part };
}

/**
 * True if a key event comes from something focused outside the canvas (a
 * toolbar button, a menu item, a layer row), which handles its own keys. Keys
 * with nothing focused arrive on the body.
 */
function focusedElsewhere(target: EventTarget | null, canvas: Element | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (target === document.body || target === document.documentElement) return false;
  return !canvas?.contains(target);
}

/** How to use the tools whose clicks aren't obvious, shown over the canvas. */
const TOOL_HINTS: Record<string, string> = {
  [PEN_TOOL]:
    "Click to add points. Click the first point or press Enter to close; double-click to end an open line. Esc cancels.",
  [PATH_EDIT_TOOL]:
    "Drag a point to move it. Click an edge to add a point; Delete removes the selected one, X cuts the shape there. Drag one end of a line onto the other to close it. Esc or Enter when done.",
};

/** Classes for a short note over the top of the canvas. */
const CANVAS_NOTE = "rounded bg-foreground/80 px-2 py-1 text-center text-xs text-background";

/**
 * Shown when a press leaves the preview of an animation: the canvas now
 * shows, and edits, the node's resting pose rather than the animated frame.
 */
export const POSE_CUE = "Editing the resting pose. To animate, add keyframes in the timeline.";

/**
 * True if, at `time`, the animation of the node or of a group it is in moves
 * it away from its resting pose: the preview then looks different from what
 * edit mode shows.
 */
function posedAt(doc: PrimoDocument, id: NodeId, time: number): boolean {
  return [id, ...ancestors(doc, id)].some((i) => {
    const node = doc.nodes[i];
    return node?.animation.tracks.some(
      (t) =>
        JSON.stringify(nodeValueAt(node, t.prop, time)) !== JSON.stringify(restValue(node, t.prop)),
    );
  });
}

/** Space kept around the artboard in fit mode (px, total per axis). */
const FIT_MARGIN = 64;

const setScroll = (el: HTMLElement, { left, top }: Scroll) => {
  el.scrollLeft = left;
  el.scrollTop = top;
};

/**
 * The artboard: one `<svg>` with the scene and the editor overlays. Pointer
 * events are converted to artboard coordinates and handed to the active tool.
 *
 * The artboard sits in a scrolling viewport with a pasteboard around it (see
 * `editor/view.ts`). Dragging with the hand tool, or with the middle button
 * from any tool, pans the view; those presses never reach the tools, so a
 * pen path or point edit in progress carries on afterwards.
 */
export function Canvas() {
  const stores = useEditorStores();
  const { width, height, background } = useDocument((s) => s.doc.artboard);
  const tool = useUi((s) => s.tool);
  const zoom = useUi((s) => s.zoom);
  const zoomToFit = useUi((s) => s.zoomToFit);
  const fitRequests = useUi((s) => s.fitRequests);
  const mode = useUi((s) => s.mode);
  /** True after a press left the preview of an animated frame for the node's resting pose. */
  const [poseCue, setPoseCue] = useState(false);
  // Playing or scrubbing (back to preview) puts the cue away.
  if (poseCue && mode === "preview") setPoseCue(false);

  const viewport = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  useAnimationClock(svg);
  const tools = useMemo(() => createTools(), []);
  const ctx = useMemo(() => createToolContext(stores), [stores]);
  const activeTool = tools.get(tool) ?? tools.get(SELECT_TOOL)!;
  /** The tool that owns the pointer gesture in progress, if any. */
  const gesture = useRef<Tool | null>(null);
  /** The node under the last pointer down: a double-click's own target is the captured canvas. */
  const lastHit = useRef<string | null>(null);

  /** The viewport's visible size, which sets the pasteboard around the artboard. */
  const [size, setSize] = useState<ViewportSize>({ width: 0, height: 0 });
  const pad = pasteboard(size);
  /** The artboard point the view keeps in its middle as the zoom or window changes. */
  const center = useRef<Vec2 | null>(null);
  /** The Fit request the view was last centered for. */
  const centeredFor = useRef(-1);
  /** The pan drag in progress, if any. */
  const pan = useRef<{ pointerId: number; start: PanStart } | null>(null);
  const [panning, setPanning] = useState(false);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () =>
      setSize((s) =>
        s.width === el.clientWidth && s.height === el.clientHeight
          ? s
          : { width: el.clientWidth, height: el.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fit mode: keep the artboard fitted to the viewport as either changes size.
  useLayoutEffect(() => {
    if (!zoomToFit) return;
    const z = Math.min((size.width - FIT_MARGIN) / width, (size.height - FIT_MARGIN) / height);
    if (z > 0) stores.ui.getState().fitZoom(z);
  }, [zoomToFit, size, width, height, stores]);

  // Keep the same artboard point in the middle of the view through zooming
  // and resizing. Fit (and the first layout) centers the artboard.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (!center.current || centeredFor.current !== fitRequests) {
      center.current = { x: width / 2, y: height / 2 };
      centeredFor.current = fitRequests;
    }
    setScroll(el, scrollToCenter(center.current, size, zoom));
  }, [zoom, size, width, height, fitRequests]);

  const onScroll = () => {
    const el = viewport.current;
    if (el) center.current = viewCenter({ left: el.scrollLeft, top: el.scrollTop }, size, zoom);
  };

  // Switching tools abandons whatever the previous tool was doing.
  useEffect(() => () => activeTool.cancel(ctx), [activeTool, ctx]);

  // During a drag, Esc cancels it and other shortcuts (undo, delete, …) are
  // held back until it ends, so they can't change the document under it.
  // Otherwise the active tool sees plain keys first (Enter finishes a pen
  // path, Delete removes a path point), unless focus is on a control or menu
  // outside the canvas: Enter on a focused button presses that button. This
  // runs before the editor's own shortcut handler.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["Shift", "Alt", "Control", "Meta"].includes(e.key)) return;
      const owner = gesture.current;
      if (!owner) {
        if (e.ctrlKey || e.metaKey || e.isComposing || controlOwnsKey(e.target, e.key)) return;
        if (focusedElsewhere(e.target, viewport.current)) return;
        if (activeTool.onKey?.(e.key, ctx)) {
          e.stopPropagation();
          e.preventDefault();
        }
        return;
      }
      if (e.key === "Escape") {
        gesture.current = null;
        owner.cancel(ctx);
      }
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [activeTool, ctx]);

  const toToolEvent = (e: ReactPointerEvent): ToolPointerEvent | null => {
    const point = svg.current && eventToArtboard(svg.current, e);
    if (!point) return null;
    const target = e.target as Element;
    const hit = target.closest?.("[data-node-id]")?.getAttribute("data-node-id");
    const handle = target.closest?.("[data-handle]")?.getAttribute("data-handle");
    const vertex = target.closest?.("[data-vertex]")?.getAttribute("data-vertex");
    const segment = target.closest?.("[data-segment]")?.getAttribute("data-segment");
    return {
      point,
      shift: e.shiftKey,
      alt: e.altKey,
      hit: hit ?? null,
      handle: (handle as HandleTarget | null | undefined) ?? null,
      vertex: vertex ? parseVertex(vertex) : null,
      segment: segment ? parseRef(segment) : null,
    };
  };

  // Runs before the artboard's own handler, which leaves the press alone
  // once a pan has started: pan presses never reach the tools. The event
  // still bubbles, so an open menu closes as for any other press.
  const onViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const panPress = e.button === 1 || (e.button === 0 && tool === HAND_TOOL);
    if (!panPress) return;
    // Also keeps the middle button from starting the browser's autoscroll.
    e.preventDefault();
    if (pan.current || gesture.current) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const scroll = { left: el.scrollLeft, top: el.scrollTop };
    pan.current = { pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY, scroll } };
    setPanning(true);
  };
  const onViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const current = pan.current;
    if (!current || e.pointerId !== current.pointerId) return;
    setScroll(e.currentTarget, panScroll(current.start, e.clientX, e.clientY));
  };
  const endPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pan.current?.pointerId !== e.pointerId) return;
    pan.current = null;
    setPanning(false);
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || gesture.current || pan.current) return;
    // Finish any Inspector edit first, so its undo step closes before this one starts.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const event = toToolEvent(e);
    if (!event) return;
    e.preventDefault();
    setPoseCue(
      stores.ui.getState().mode === "preview" &&
        event.hit !== null &&
        posedAt(stores.documents.getState().doc, event.hit, stores.playback.getState().time),
    );
    stores.ui.getState().setMode("edit");
    e.currentTarget.setPointerCapture(e.pointerId);
    lastHit.current = event.hit;
    // The active tool may hand the press on (path editing → select).
    gesture.current = pointerDown(tools, event, ctx);
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const event = toToolEvent(e);
    if (!event) return;
    if (gesture.current) gesture.current.onPointerMove(event, ctx);
    else activeTool.onHover?.(event, ctx);
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const owner = gesture.current;
    if (!owner) return;
    gesture.current = null;
    const event = toToolEvent(e);
    if (event) owner.onPointerUp(event, ctx);
    else owner.cancel(ctx);
  };
  const onDoubleClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    const point = svg.current && eventToArtboard(svg.current, e);
    if (!point || gesture.current) return;
    activeTool.onDoubleClick?.(
      { point, shift: e.shiftKey, alt: e.altKey, hit: lastHit.current, handle: null },
      ctx,
    );
  };
  const onPointerCancel = () => {
    const owner = gesture.current;
    if (!owner) return;
    gesture.current = null;
    owner.cancel(ctx);
  };

  const hint = TOOL_HINTS[tool];
  const showPoseCue = poseCue && mode === "edit";
  return (
    <div className="relative h-full w-full">
      {(hint || showPoseCue) && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-10 flex w-max max-w-[90%] -translate-x-1/2 flex-col items-center gap-1">
          {hint && (
            <p role="status" className={CANVAS_NOTE}>
              {hint}
            </p>
          )}
          {showPoseCue && (
            <p role="status" className={CANVAS_NOTE}>
              {POSE_CUE}
            </p>
          )}
        </div>
      )}
      <div
        ref={viewport}
        className="h-full w-full overflow-auto"
        // Read by globals.css: the grab cursors win over every cursor inside.
        data-pan={panning ? "active" : tool === HAND_TOOL ? "ready" : undefined}
        onScroll={onScroll}
        onPointerDownCapture={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onLostPointerCapture={endPan}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
      >
        <div className="w-max" style={{ padding: `${pad.y}px ${pad.x}px` }}>
          <svg
            ref={svg}
            viewBox={`0 0 ${width} ${height}`}
            width={width * zoom}
            height={height * zoom}
            role="application"
            aria-label="Artboard"
            aria-roledescription="drawing canvas"
            data-mode={mode}
            className={`primo-canvas block overflow-visible text-foreground shadow-sm ${
              background === null ? "primo-checkerboard" : ""
            } ${
              tool === SELECT_TOOL || tool === PATH_EDIT_TOOL
                ? "cursor-default"
                : "cursor-crosshair"
            }`}
            style={{ touchAction: "none" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onDoubleClick={onDoubleClick}
            // Shift+press would otherwise extend the page's text selection.
            onMouseDown={(e) => e.preventDefault()}
            onLostPointerCapture={onPointerCancel}
          >
            <SceneView />
            <GridOverlay />
            <HitOverlay />
            <SelectionOverlay />
            <DraftOverlay />
            <PenOverlay />
            <PathEditOverlay />
            <MarqueeOverlay />
            <HandlesOverlay />
          </svg>
        </div>
      </div>
    </div>
  );
}
