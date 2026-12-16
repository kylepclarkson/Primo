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
  clampScroll,
  contentPadding,
  frameView,
  layerBounds,
  maxScroll,
  overflowOf,
  panScroll,
  scrollToCenter,
  viewCenter,
  wheelZoom,
  zoomAround,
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
import { clampZoom, HAND_TOOL, PATH_EDIT_TOOL, PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
import {
  DraftOverlay,
  GridOverlay,
  HandlesOverlay,
  HitOverlay,
  MarqueeOverlay,
  SelectionOverlay,
} from "./overlays";
import { PathEditOverlay, PenOverlay } from "./PathOverlays";
import { TextEditOverlay } from "./TextEditOverlay";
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
    "Click to add a corner, or drag to pull out curve handles (Alt: bend one side only). Click the first point or press Enter to close; double-click to end an open line. Esc cancels.",
  [PATH_EDIT_TOOL]:
    "Drag a point to move it; double-click it to make it smooth or a corner. Alt-drag a handle to move it alone, or an edge to bend it. Click an edge (without Alt) to add a point; Delete removes the selected one, X cuts the shape there. Drag one end of a line onto the other to close it. Esc or Enter when done.",
};

/** Classes for a short note over the top of the canvas. */
const CANVAS_NOTE = "rounded bg-foreground/80 px-2 py-1 text-center text-xs text-background";

/**
 * Shown when a press leaves the preview of an animation: the canvas now
 * shows, and edits, the node's resting pose rather than the animated frame.
 */
export const POSE_CUE =
  "Editing the resting pose. To animate, turn on Auto-key in the timeline, or add keyframes there.";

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

/** Space kept around the artboard in fit mode, and around the selection when zooming to it (px, total per axis). */
const FIT_MARGIN = 64;

/** Safari's trackpad pinch event, which isn't in the DOM types. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

const setScroll = (el: HTMLElement, { left, top }: Scroll) => {
  el.scrollLeft = left;
  el.scrollTop = top;
};

/**
 * The artboard: one `<svg>` with the scene and the editor overlays. Pointer
 * events are converted to artboard coordinates and handed to the active tool.
 *
 * The artboard sits in a scrolling viewport with a pasteboard around it,
 * stretched to take in layers outside the artboard (see `editor/view.ts`). Dragging with the hand tool, with Space held, or with
 * the middle button from any tool, pans the view; those presses never reach
 * the tools, so a pen path or point edit in progress carries on afterwards.
 * Ctrl/⌘ + wheel and trackpad pinch zoom around the pointer.
 */
export function Canvas() {
  const stores = useEditorStores();
  const { width, height, background } = useDocument((s) => s.doc.artboard);
  const tool = useUi((s) => s.tool);
  const zoom = useUi((s) => s.zoom);
  const zoomToFit = useUi((s) => s.zoomToFit);
  const fitRequests = useUi((s) => s.fitRequests);
  const mode = useUi((s) => s.mode);
  const frame = useUi((s) => s.frame);
  const spaceHeld = useUi((s) => s.spacePan !== null);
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
  /** The path point or handle under the last pointer down, for a double-click on it. */
  const lastVertex = useRef<ToolPointerEvent["vertex"]>(null);

  /** The viewport's visible size, which sets the pasteboard around the artboard. */
  const [size, setSize] = useState<ViewportSize>({ width: 0, height: 0 });
  // Where the layers reach, as text: unlike a new rect each time, it only
  // re-renders the canvas when it really changes.
  const layersKey = useDocument((s) => {
    const b = layerBounds(s.doc);
    return b ? [b.x, b.y, b.width, b.height].join(" ") : "";
  });
  /** How far the layers, and the last framed area, reach past the artboard. */
  const overflow = useMemo(() => {
    const rects = frame ? [frame.rect] : [];
    if (layersKey) {
      const [x, y, w, h] = layersKey.split(" ").map(Number);
      rects.push({ x, y, width: w, height: h });
    }
    return overflowOf(rects, { width, height });
  }, [layersKey, frame, width, height]);
  const padding = contentPadding(size, zoom, overflow);
  /** The artboard point the view keeps in its middle as the zoom or window changes. */
  const center = useRef<Vec2 | null>(null);
  /**
   * The scroll the view last set to show `center`. The browser rounds it to
   * whole pixels: the scroll event that follows mustn't read the rounded
   * position back as the center, or repeated re-scrolls (the area growing
   * while a shape is dragged past the artboard) would creep.
   */
  const placed = useRef<Scroll | null>(null);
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
    // Not measured yet (the first layout): no scroll would be right, and
    // reading one back would lose the center.
    if (!el || size.width === 0 || size.height === 0) return;
    if (!center.current || centeredFor.current !== fitRequests) {
      center.current = { x: width / 2, y: height / 2 };
      centeredFor.current = fitRequests;
    }
    const want = scrollToCenter(center.current, size, zoom, overflow);
    setScroll(el, want);
    placed.current = want;
    // Out of reach (the layers it was looking at are gone): keep what the
    // view really shows, so later zooms start from there.
    const got = { left: el.scrollLeft, top: el.scrollTop };
    if (Math.abs(got.left - want.left) > 1 || Math.abs(got.top - want.top) > 1) {
      center.current = viewCenter(got, size, zoom, overflow);
      placed.current = got;
    }
  }, [zoom, size, width, height, fitRequests, overflow]);

  // Zoom to a rect (the selection): fit it in the view, centered.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!frame || !el) return;
    const view = frameView(frame.rect, size, FIT_MARGIN);
    const z = clampZoom(view.zoom);
    center.current = view.center;
    // Scrolled here too, in case the zoom doesn't change. The overflow takes
    // in the rect, so its center can always reach the middle of the view.
    placed.current = scrollToCenter(view.center, size, z, overflow);
    setScroll(el, placed.current);
    stores.ui.getState().setZoom(z);
    // Only a new request frames; not resizing or the document changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  // Ctrl/⌘ + wheel and trackpad pinch (Chrome and Firefox send it as a wheel
  // event with Ctrl; Safari as gesture events) zoom the canvas, not the page,
  // around the pointer. A plain wheel scrolls as usual.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    /** Zoom to `next`, keeping the artboard point under client point (x, y) in place. */
    const zoomAt = (next: number, x: number, y: number) => {
      const { zoom: z } = stores.ui.getState();
      const target = clampZoom(next);
      if (target === z || !center.current) return;
      const box = el.getBoundingClientRect();
      const anchor = { x: x - box.left - el.clientLeft, y: y - box.top - el.clientTop };
      // From the center the view is heading to, not the scroll, which may lag
      // behind when events come faster than frames. Near an edge the browser
      // stops the scroll short: keep the center of what it will really show.
      const from = scrollToCenter(center.current, size, z, overflow);
      const to = clampScroll(
        zoomAround(from, size, z, target, anchor, overflow),
        maxScroll(size, target, { width, height }, overflow),
      );
      center.current = viewCenter(to, size, target, overflow);
      stores.ui.getState().setZoom(target);
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(wheelZoom(stores.ui.getState().zoom, e, size.height), e.clientX, e.clientY);
    };
    let gestureStart = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStart = stores.ui.getState().zoom;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      zoomAt(gestureStart * g.scale, g.clientX, g.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
    };
  }, [stores, size, width, height, overflow]);

  const onScroll = () => {
    const el = viewport.current;
    if (!el) return;
    const now = { left: el.scrollLeft, top: el.scrollTop };
    const set = placed.current;
    // Where the view put it, give or take rounding: the center is already exact.
    if (set && Math.abs(now.left - set.left) <= 1 && Math.abs(now.top - set.top) <= 1) return;
    placed.current = null;
    center.current = viewCenter(now, size, zoom, overflow);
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
    const spaceHeld = stores.ui.getState().spacePan !== null;
    const panPress = e.button === 1 || (e.button === 0 && (tool === HAND_TOOL || spaceHeld));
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
    // Likewise text being typed on the canvas, even if its field had lost focus.
    if (stores.ui.getState().textEdit) stores.ui.getState().exitTextEdit();
    const event = toToolEvent(e);
    if (!event) return;
    e.preventDefault();
    const ui = stores.ui.getState();
    const playback = stores.playback.getState();
    if (ui.autoKey && ui.tool === SELECT_TOOL) {
      // Auto-key poses the frame at the playhead: stay on it, and stop there.
      if (playback.playing) playback.setPlaying(false);
      ui.setMode("preview");
    } else {
      setPoseCue(
        ui.mode === "preview" &&
          event.hit !== null &&
          posedAt(stores.documents.getState().doc, event.hit, playback.time),
      );
      ui.setMode("edit");
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    lastHit.current = event.hit;
    lastVertex.current = event.vertex;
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
      {
        point,
        shift: e.shiftKey,
        alt: e.altKey,
        hit: lastHit.current,
        handle: null,
        vertex: lastVertex.current,
      },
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
        data-pan={panning ? "active" : tool === HAND_TOOL || spaceHeld ? "ready" : undefined}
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
        <div
          className="w-max"
          style={{
            padding: `${padding.top}px ${padding.right}px ${padding.bottom}px ${padding.left}px`,
          }}
        >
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
            {/* The grid shows on the artboard's background, never over the artwork. */}
            <SceneView underlay={<GridOverlay />} />
            <HitOverlay />
            <SelectionOverlay />
            <DraftOverlay />
            <PenOverlay />
            <PathEditOverlay />
            <MarqueeOverlay />
            <HandlesOverlay />
            <TextEditOverlay />
          </svg>
        </div>
      </div>
    </div>
  );
}
