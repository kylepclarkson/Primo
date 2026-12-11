import { createStore, type StoreApi } from "zustand/vanilla";
import type { Rect } from "@/core/geometry/bbox";
import type { Vec2 } from "@/core/geometry/vec";
import type { AnimProp } from "@/core/animation/types";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { editablePath } from "@/core/model/selectors";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import type { VertexRef } from "@/core/shapes/types";
import type { DocumentStore } from "./document-store";

/** The select tool's id. Draw tools use their registry tool id (e.g. "rect"). */
export const SELECT_TOOL = "select";
/** The hand tool: dragging moves the view, never the document. */
export const HAND_TOOL = "hand";
/** The pen tool, which draws custom shapes point by point. */
export const PEN_TOOL = "pen";
/** Editing one path's points (entered by double-clicking it; not in the toolbar). */
export const PATH_EDIT_TOOL = "path-edit";

/** Zoom presets for the zoom in / out buttons. 1 = 100%. */
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8] as const;
export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

/** Timeline panel height in px: the default, and the limits a drag can reach. */
export const TIMELINE_HEIGHT = 224;
export const TIMELINE_MIN_HEIGHT = 96;
export const TIMELINE_MAX_HEIGHT = 1200;

/** A message shown over the canvas until dismissed. */
export interface Notice {
  kind: "info" | "error";
  message: string;
  /** An optional button next to the message. */
  action?: { label: string; run(): void };
  /** Runs when the notice goes away (dismissed, or replaced along with the project). */
  onDismiss?(): void;
}

/** The keyframe being edited in the Inspector, by node, property and keyframe id. */
export interface KeyframeRef {
  nodeId: NodeId;
  prop: AnimProp;
  id: string;
}

/** A shape being drawn, shown on the canvas but not yet in the document. */
export interface Draft {
  shape: string;
  geometry: unknown;
  /** Center, in artboard space. */
  center: Vec2;
}

/** The pen tool's path so far, in artboard space. Not in the document until finished. */
export interface PenDraft {
  points: Vec2[];
  /** The pointer, for the segment that follows it; null before it has moved. */
  cursor: Vec2 | null;
  /** True when a click now would close the path (the pointer is on its first point). */
  closing: boolean;
}

/** The path whose points are being edited, and the selected point, if any. */
export interface PathEdit {
  id: NodeId;
  vertex: VertexRef | null;
  /** The open end a drag would join the dragged end onto, closing the piece. */
  join?: VertexRef;
}

export interface UiState {
  selection: NodeId[];
  tool: string;
  /** Artboard units to CSS pixels. */
  zoom: number;
  /** True while the canvas keeps the artboard fitted to the window. */
  zoomToFit: boolean;
  /** Counts Fit requests: each one re-centers the artboard, even in fit mode already. */
  fitRequests: number;
  draft: Draft | null;
  pen: PenDraft | null;
  /** Set while the path edit tool is active. */
  pathEdit: PathEdit | null;
  /** The marquee being dragged on the canvas, in artboard space. */
  marquee: Rect | null;
  /** In edit mode animations are off, so the canvas shows each node's resting pose. */
  mode: "edit" | "preview";
  /** Show the grid on the canvas (snapping is a document setting). */
  showGrid: boolean;
  /** The selected keyframe. Cleared when its node leaves the selection or the keyframe is removed. */
  keyframe: KeyframeRef | null;
  notice: Notice | null;
  /** Set while autosave is failing: storage is full, or unavailable. */
  saveProblem: "quota" | "unavailable" | null;

  select(ids: readonly NodeId[]): void;
  setTool(tool: string): void;
  setZoom(zoom: number): void;
  zoomIn(): void;
  zoomOut(): void;
  /**
   * Turn on fit mode and re-center the artboard; the canvas then calls
   * `fitZoom` whenever its size changes.
   */
  zoomFit(): void;
  /** Set the zoom computed by fit mode (keeps fit mode on). */
  fitZoom(zoom: number): void;
  setDraft(draft: Draft | null): void;
  setPen(pen: PenDraft | null): void;
  /** Select the path and switch to the path edit tool. */
  enterPathEdit(id: NodeId): void;
  /** Back to the select tool, keeping the path selected. */
  exitPathEdit(): void;
  setPathVertex(vertex: VertexRef | null): void;
  setPathJoin(join: VertexRef | null): void;
  setMarquee(marquee: Rect | null): void;
  setMode(mode: "edit" | "preview"): void;
  setShowGrid(show: boolean): void;
  /** Timeline panel height in px (when expanded). */
  timelineHeight: number;
  /** True when the timeline shows only its header row. */
  timelineCollapsed: boolean;
  /** Set the height, clamped to `TIMELINE_MIN_HEIGHT`…`TIMELINE_MAX_HEIGHT`. Expands the timeline. */
  setTimelineHeight(height: number): void;
  setTimelineCollapsed(collapsed: boolean): void;
  selectKeyframe(keyframe: KeyframeRef | null): void;
  /** Show a notice. Any current one is dismissed first. */
  setNotice(notice: Notice | null): void;
  /** Close the current notice, running its `onDismiss`. */
  dismissNotice(): void;
  /** While true, autosave holds changes back (to protect data that couldn't be backed up). */
  autosavePaused: boolean;
  setAutosavePaused(paused: boolean): void;
  setSaveProblem(problem: UiState["saveProblem"]): void;
}

export type UiStore = StoreApi<UiState>;

const keyframeExists = (doc: PrimoDocument, ref: KeyframeRef): boolean =>
  doc.nodes[ref.nodeId]?.animation.tracks.some(
    (t) => t.prop === ref.prop && t.keyframes.some((k) => k.id === ref.id),
  ) ?? false;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Editor state that is never undone. It watches the document store: when a
 * change (including undo) removes nodes, they are dropped from the selection,
 * and point editing ends once its path can't be edited any more. `registry`
 * is the one the editor's tools use.
 */
export function createUiStore(documents: DocumentStore, registry: ShapeRegistry = shapes): UiStore {
  const store = createStore<UiState>()((set, get) => ({
    selection: [],
    tool: SELECT_TOOL,
    zoom: 1,
    zoomToFit: true,
    fitRequests: 0,
    draft: null,
    pen: null,
    pathEdit: null,
    marquee: null,
    mode: "edit",
    showGrid: true,
    timelineHeight: TIMELINE_HEIGHT,
    timelineCollapsed: false,
    keyframe: null,
    notice: null,
    saveProblem: null,
    autosavePaused: false,

    select(ids) {
      const selection = [...new Set(ids)];
      const { keyframe, pathEdit } = get();
      set({
        selection,
        keyframe: keyframe && selection.includes(keyframe.nodeId) ? keyframe : null,
      });
      // Selecting anything but the path being edited ends path editing.
      if (pathEdit && !(selection.length === 1 && selection[0] === pathEdit.id)) {
        set({ pathEdit: null, tool: SELECT_TOOL });
      }
    },
    setTool: (tool) =>
      set((s) => ({
        tool,
        draft: null,
        pen: null,
        marquee: null,
        mode: "edit",
        pathEdit: tool === PATH_EDIT_TOOL ? s.pathEdit : null,
      })),
    setZoom: (zoom) => set({ zoom: clampZoom(zoom), zoomToFit: false }),
    zoomIn() {
      const next = ZOOM_STEPS.find((z) => z > get().zoom + 1e-9) ?? MAX_ZOOM;
      set({ zoom: next, zoomToFit: false });
    },
    zoomOut() {
      const next = [...ZOOM_STEPS].reverse().find((z) => z < get().zoom - 1e-9) ?? MIN_ZOOM;
      set({ zoom: next, zoomToFit: false });
    },
    zoomFit: () => set((s) => ({ zoomToFit: true, fitRequests: s.fitRequests + 1 })),
    fitZoom: (zoom) => set({ zoom: clampZoom(zoom), zoomToFit: true }),
    setDraft: (draft) => set({ draft }),
    setPen: (pen) => set({ pen }),
    enterPathEdit(id) {
      get().select([id]);
      set({
        tool: PATH_EDIT_TOOL,
        pathEdit: { id, vertex: null },
        draft: null,
        pen: null,
        marquee: null,
        mode: "edit",
      });
    },
    exitPathEdit: () => set({ pathEdit: null, tool: SELECT_TOOL }),
    setPathVertex(vertex) {
      const { pathEdit } = get();
      if (pathEdit) set({ pathEdit: { ...pathEdit, vertex } });
    },
    setPathJoin(join) {
      const { pathEdit } = get();
      if (!pathEdit) return;
      const next = { ...pathEdit };
      if (join) next.join = join;
      else delete next.join;
      set({ pathEdit: next });
    },
    setMarquee: (marquee) => set({ marquee }),
    setMode: (mode) => set({ mode }),
    setShowGrid: (showGrid) => set({ showGrid }),
    setTimelineHeight: (height) =>
      set({
        timelineHeight: Math.round(
          Math.min(TIMELINE_MAX_HEIGHT, Math.max(TIMELINE_MIN_HEIGHT, height)),
        ),
        timelineCollapsed: false,
      }),
    setTimelineCollapsed: (timelineCollapsed) => set({ timelineCollapsed }),
    selectKeyframe: (keyframe) => set({ keyframe }),
    setNotice(notice) {
      get().dismissNotice();
      set({ notice });
    },
    dismissNotice() {
      const { notice } = get();
      if (!notice) return;
      set({ notice: null });
      notice.onDismiss?.();
    },
    setAutosavePaused: (autosavePaused) => set({ autosavePaused }),
    setSaveProblem: (saveProblem) => set({ saveProblem }),
  }));

  documents.subscribe((state, previous) => {
    if (state.doc === previous.doc) return;
    const { selection, keyframe } = store.getState();
    const kept = selection.filter((id) => id in state.doc.nodes);
    if (kept.length !== selection.length) store.setState({ selection: kept });
    if (keyframe && !keyframeExists(state.doc, keyframe)) store.setState({ keyframe: null });
    // The edited path went away (undo, delete) or can't be edited now
    // (hidden, locked, scaled to nothing), or its selected point went away.
    const { pathEdit } = store.getState();
    if (!pathEdit) return;
    const path = editablePath(state.doc, pathEdit.id, registry);
    if (!path) {
      store.setState({ pathEdit: null, tool: SELECT_TOOL });
      return;
    }
    const { vertex } = pathEdit;
    const nodes = path.vertices.subpaths(path.node.geometry)[vertex?.subpath ?? -1]?.nodes;
    if (vertex && !(nodes && vertex.index >= 0 && vertex.index < nodes.length)) {
      store.setState({ pathEdit: { ...pathEdit, vertex: null } });
    }
  });

  return store;
}
