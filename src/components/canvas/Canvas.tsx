"use client";

import { useAnimationClock } from "../preview/useAnimationClock";
import {
  useEffect,
  useMemo,
  useRef,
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
import type { VertexPart } from "@/core/shapes/types";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import { PATH_EDIT_TOOL, PEN_TOOL, SELECT_TOOL } from "@/store/ui-store";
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

/** Space kept around the artboard in fit mode (px, total per axis). */
const FIT_MARGIN = 64;

/**
 * The artboard: one `<svg>` with the scene and the editor overlays. Pointer
 * events are converted to artboard coordinates and handed to the active tool.
 */
export function Canvas() {
  const stores = useEditorStores();
  const { width, height, background } = useDocument((s) => s.doc.artboard);
  const tool = useUi((s) => s.tool);
  const zoom = useUi((s) => s.zoom);
  const zoomToFit = useUi((s) => s.zoomToFit);
  const mode = useUi((s) => s.mode);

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

  // Fit mode: keep the artboard fitted to the viewport as either changes size.
  useEffect(() => {
    const el = viewport.current;
    if (!el || !zoomToFit) return;
    const fit = () => {
      const z = Math.min(
        (el.clientWidth - FIT_MARGIN) / width,
        (el.clientHeight - FIT_MARGIN) / height,
      );
      if (z > 0) stores.ui.getState().fitZoom(z);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [zoomToFit, width, height, stores]);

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

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || gesture.current) return;
    // Finish any Inspector edit first, so its undo step closes before this one starts.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const event = toToolEvent(e);
    if (!event) return;
    e.preventDefault();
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
  return (
    <div className="relative h-full w-full">
      {hint && (
        <p
          role="status"
          className="pointer-events-none absolute top-2 left-1/2 z-10 w-max max-w-[90%] -translate-x-1/2 rounded bg-foreground/80 px-2 py-1 text-center text-xs text-background"
        >
          {hint}
        </p>
      )}
      <div ref={viewport} className="h-full w-full overflow-auto">
        <div className="flex min-h-full min-w-full p-8">
          <svg
            ref={svg}
            viewBox={`0 0 ${width} ${height}`}
            width={width * zoom}
            height={height * zoom}
            role="application"
            aria-label="Artboard"
            aria-roledescription="drawing canvas"
            data-mode={mode}
            className={`primo-canvas m-auto shrink-0 overflow-visible text-foreground shadow-sm ${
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
