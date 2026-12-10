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
  type HandleTarget,
  type ToolPointerEvent,
} from "@/editor/tools";
import { eventToArtboard } from "@/editor/pointer";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import { SELECT_TOOL } from "@/store/ui-store";
import {
  DraftOverlay,
  GridOverlay,
  HandlesOverlay,
  HitOverlay,
  MarqueeOverlay,
  SelectionOverlay,
} from "./overlays";
import { SceneView } from "./SceneView";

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
  const dragging = useRef(false);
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
  // This runs before the editor's own shortcut handler.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!dragging.current || ["Shift", "Alt", "Control", "Meta"].includes(e.key)) return;
      if (e.key === "Escape") {
        dragging.current = false;
        activeTool.cancel(ctx);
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
    return {
      point,
      shift: e.shiftKey,
      alt: e.altKey,
      hit: hit ?? null,
      handle: (handle as HandleTarget | null | undefined) ?? null,
    };
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || dragging.current) return;
    // Finish any Inspector edit first, so its undo step closes before this one starts.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const event = toToolEvent(e);
    if (!event) return;
    e.preventDefault();
    stores.ui.getState().setMode("edit");
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    lastHit.current = event.hit;
    activeTool.onPointerDown(event, ctx);
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragging.current) return;
    const event = toToolEvent(e);
    if (event) activeTool.onPointerMove(event, ctx);
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    const event = toToolEvent(e);
    if (event) activeTool.onPointerUp(event, ctx);
    else activeTool.cancel(ctx);
  };
  const onDoubleClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    const point = svg.current && eventToArtboard(svg.current, e);
    if (!point || dragging.current) return;
    activeTool.onDoubleClick?.(
      { point, shift: e.shiftKey, alt: e.altKey, hit: lastHit.current, handle: null },
      ctx,
    );
  };
  const onPointerCancel = () => {
    if (!dragging.current) return;
    dragging.current = false;
    activeTool.cancel(ctx);
  };

  return (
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
          } ${tool === SELECT_TOOL ? "cursor-default" : "cursor-crosshair"}`}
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
          <MarqueeOverlay />
          <HandlesOverlay />
        </svg>
      </div>
    </div>
  );
}
