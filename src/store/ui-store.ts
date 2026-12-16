import { createStore, type StoreApi } from "zustand/vanilla";
import type { Rect } from "@/core/geometry/bbox";
import type { Vec2 } from "@/core/geometry/vec";
import type { PathNode } from "@/core/geometry/path-data";
import type { AnimProp } from "@/core/animation/types";
import type { NodeId, PrimoDocument } from "@/core/model/types";
import { editablePath, textEditable } from "@/core/model/selectors";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import type { VertexRef } from "@/core/shapes/types";
import type { SaveStatus } from "./autosave";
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

/** The panels around the canvas that can be resized and collapsed. */
export type PanelId = "layers" | "inspector" | "timeline";

/** A panel's size (width for the side panels, height for the timeline), in px. */
export interface PanelState {
  /** The size when expanded. */
  size: number;
  /** A collapsed side panel is a narrow strip; the timeline shows only its header row. */
  collapsed: boolean;
}

/** Each panel's default size and the limits a resize can reach, in px. */
export const PANEL_LIMITS: Record<PanelId, { initial: number; min: number; max: number }> = {
  layers: { initial: 256, min: 160, max: 480 },
  inspector: { initial: 272, min: 256, max: 560 },
  timeline: { initial: 224, min: 96, max: 1200 },
};

/** Timeline panel height in px: the default, and the limits a drag can reach. */
export const TIMELINE_HEIGHT = PANEL_LIMITS.timeline.initial;
export const TIMELINE_MIN_HEIGHT = PANEL_LIMITS.timeline.min;
export const TIMELINE_MAX_HEIGHT = PANEL_LIMITS.timeline.max;

const initialPanels = (): Record<PanelId, PanelState> => ({
  layers: { size: PANEL_LIMITS.layers.initial, collapsed: false },
  inspector: { size: PANEL_LIMITS.inspector.initial, collapsed: false },
  timeline: { size: PANEL_LIMITS.timeline.initial, collapsed: false },
});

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
  /** The points so far, with any curve handles pulled out of them. */
  points: PathNode[];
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

/** Layers copied or cut in this tab. Not undone, and kept when the project is replaced. */
export interface Clipboard {
  /** The layers, as `copyNodes` gives them. */
  nodes: PrimoDocument;
  /** The same layers as clipboard text (`serializeNodes`), to recognise them coming back. */
  text: string;
  /**
   * How many `COPY_OFFSET` steps the next paste moves from the source: 1
   * after a copy, 0 after a cut (the source is gone, so the first paste
   * takes its place), and one more after each paste.
   */
  step: number;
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
  /**
   * The last request to zoom to part of the artboard (`frameRect`), in
   * artboard units. `request` counts them, so the same rect can be asked for
   * again.
   */
  frame: { rect: Rect; request: number } | null;
  /**
   * Set while Space is held down, which makes a drag on the canvas pan.
   * `used` once a press has panned: letting go then doesn't toggle play.
   */
  spacePan: { used: boolean } | null;
  draft: Draft | null;
  /** The shape whose text is being edited on the canvas, if any (see `ShapeDefinition.textParam`). */
  textEdit: NodeId | null;
  /**
   * Text being typed for a shape, on the canvas or in the Inspector, while
   * it's typed. It can differ from the document, which can't hold blank
   * text: the Inspector shows the canvas's draft, and the canvas hides text
   * whose draft is blank (it's deleted when the typing ends).
   */
  textDraft: { nodeId: NodeId; text: string } | null;
  pen: PenDraft | null;
  /** Set while the path edit tool is active. */
  pathEdit: PathEdit | null;
  /** The marquee being dragged on the canvas, in artboard space. */
  marquee: Rect | null;
  /** In edit mode animations are off, so the canvas shows each node's resting pose. */
  mode: "edit" | "preview";
  /**
   * Auto-key: posing the selection on the canvas, and editing its colours
   * and opacity, keys the animation at the playhead instead of changing the
   * resting pose. Editor state only: never saved or exported.
   */
  autoKey: boolean;
  /** Show the grid on the canvas (snapping is a document setting). */
  showGrid: boolean;
  /** The selected keyframe. Cleared when its node leaves the selection or the keyframe is removed. */
  keyframe: KeyframeRef | null;
  notice: Notice | null;
  /** Set while autosave is failing: storage is full, or unavailable. */
  saveProblem: "quota" | "unavailable" | null;
  /** The warning about `saveProblem` was dismissed (it shows again for a new problem). */
  saveProblemHidden: boolean;
  /** Where autosave stands, for the status by the project name. */
  saveStatus: SaveStatus;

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
  /** Ask the canvas to zoom and scroll so `rect` (artboard units) fills the view. */
  frameRect(rect: Rect): void;
  setSpacePan(spacePan: { used: boolean } | null): void;
  setDraft(draft: Draft | null): void;
  /** Select the shape and edit its text on the canvas, showing the resting pose. */
  enterTextEdit(id: NodeId): void;
  exitTextEdit(): void;
  setTextDraft(draft: { nodeId: NodeId; text: string } | null): void;
  setPen(pen: PenDraft | null): void;
  /** Select the path and switch to the path edit tool. */
  enterPathEdit(id: NodeId): void;
  /** Back to the select tool, keeping the path selected. */
  exitPathEdit(): void;
  setPathVertex(vertex: VertexRef | null): void;
  setPathJoin(join: VertexRef | null): void;
  setMarquee(marquee: Rect | null): void;
  setMode(mode: "edit" | "preview"): void;
  /** Turn auto-key on (showing the frame at the playhead) or off (back to the resting pose). */
  setAutoKey(on: boolean): void;
  setShowGrid(show: boolean): void;
  /**
   * The Layers panel, the Inspector and the timeline: their sizes and whether
   * they're collapsed. Not saved; every load starts from the defaults.
   */
  panels: Record<PanelId, PanelState>;
  /** Set a panel's size, rounded and clamped to its `PANEL_LIMITS`. Expands the panel. */
  setPanelSize(panel: PanelId, size: number): void;
  setPanelCollapsed(panel: PanelId, collapsed: boolean): void;
  /** Groups collapsed in the Layers panel, and so in the timeline overview. Not saved. */
  collapsedGroups: ReadonlySet<NodeId>;
  setGroupCollapsed(id: NodeId, collapsed: boolean): void;
  /**
   * The timeline shows every animated layer ("All layers") though one layer
   * is selected. Cleared when the selection changes.
   */
  timelineOverview: boolean;
  setTimelineOverview(on: boolean): void;
  selectKeyframe(keyframe: KeyframeRef | null): void;
  /** Show a notice. Any current one is dismissed first. */
  setNotice(notice: Notice | null): void;
  /** Close the current notice, running its `onDismiss`. */
  dismissNotice(): void;
  clipboard: Clipboard | null;
  setClipboard(clipboard: Clipboard | null): void;
  /** Whether the Keyboard shortcuts dialog is open. */
  shortcutsOpen: boolean;
  setShortcutsOpen(open: boolean): void;
  /** Whether the Projects dialog is open. */
  projectsOpen: boolean;
  setProjectsOpen(open: boolean): void;
  setSaveProblem(problem: UiState["saveProblem"]): void;
  setSaveProblemHidden(hidden: boolean): void;
  setSaveStatus(status: SaveStatus): void;
}

export type UiStore = StoreApi<UiState>;

const keyframeExists = (doc: PrimoDocument, ref: KeyframeRef): boolean =>
  doc.nodes[ref.nodeId]?.animation.tracks.some(
    (t) => t.prop === ref.prop && t.keyframes.some((k) => k.id === ref.id),
  ) ?? false;

/** Within the zoom range. Anything not a number (NaN) gives 100%. */
export const clampZoom = (z: number) =>
  Number.isNaN(z) ? 1 : Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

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
    frame: null,
    spacePan: null,
    draft: null,
    textEdit: null,
    textDraft: null,
    pen: null,
    pathEdit: null,
    marquee: null,
    mode: "edit",
    autoKey: false,
    showGrid: true,
    panels: initialPanels(),
    collapsedGroups: new Set(),
    timelineOverview: false,
    keyframe: null,
    notice: null,
    saveProblem: null,
    saveProblemHidden: false,
    saveStatus: "idle",
    clipboard: null,
    projectsOpen: false,
    shortcutsOpen: false,

    select(ids) {
      const selection = [...new Set(ids)];
      const { keyframe, pathEdit, textEdit, selection: before } = get();
      const changed =
        selection.length !== before.length || selection.some((id, i) => id !== before[i]);
      set({
        selection,
        timelineOverview: changed ? false : get().timelineOverview,
        keyframe: keyframe && selection.includes(keyframe.nodeId) ? keyframe : null,
        // Selecting anything else ends text editing.
        textEdit: selection.length === 1 && selection[0] === textEdit ? textEdit : null,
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
        textEdit: null,
        textDraft: null,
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
    frameRect: (rect) => set((s) => ({ frame: { rect, request: (s.frame?.request ?? 0) + 1 } })),
    setSpacePan: (spacePan) => set({ spacePan }),
    setDraft: (draft) => set({ draft }),
    enterTextEdit(id) {
      get().select([id]);
      set({ textEdit: id, textDraft: null, mode: "edit", draft: null, pen: null, marquee: null });
    },
    exitTextEdit: () => set({ textEdit: null, textDraft: null }),
    setTextDraft: (textDraft) => set({ textDraft }),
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
    // Off again, the canvas goes back to the resting pose, where the handles are.
    setAutoKey: (autoKey) => set({ autoKey, mode: autoKey ? "preview" : "edit" }),
    setShowGrid: (showGrid) => set({ showGrid }),
    setPanelSize(panel, size) {
      const { min, max } = PANEL_LIMITS[panel];
      const next = { size: Math.round(Math.min(max, Math.max(min, size))), collapsed: false };
      const current = get().panels[panel];
      if (current.size === next.size && !current.collapsed) return;
      set((s) => ({ panels: { ...s.panels, [panel]: next } }));
    },
    setPanelCollapsed(panel, collapsed) {
      if (get().panels[panel].collapsed === collapsed) return;
      set((s) => ({ panels: { ...s.panels, [panel]: { ...s.panels[panel], collapsed } } }));
    },
    setGroupCollapsed(id, collapsed) {
      const current = get().collapsedGroups;
      if (current.has(id) === collapsed) return;
      const next = new Set(current);
      if (collapsed) next.add(id);
      else next.delete(id);
      set({ collapsedGroups: next });
    },
    setTimelineOverview: (timelineOverview) => set({ timelineOverview }),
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
    setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
    setClipboard: (clipboard) => set({ clipboard }),
    setProjectsOpen: (projectsOpen) => set({ projectsOpen }),
    setSaveProblem: (saveProblem) => set({ saveProblem, saveProblemHidden: false }),
    setSaveProblemHidden: (saveProblemHidden) => set({ saveProblemHidden }),
    setSaveStatus: (saveStatus) => set({ saveStatus }),
  }));

  documents.subscribe((state, previous) => {
    if (state.doc === previous.doc) return;
    // The text being edited went away (undo, delete) or can't be edited now.
    const { textEdit } = store.getState();
    if (textEdit && !textEditable(state.doc, textEdit, registry)) {
      store.setState({ textEdit: null, textDraft: null });
    }
    const { textDraft } = store.getState();
    if (textDraft && !(textDraft.nodeId in state.doc.nodes)) store.setState({ textDraft: null });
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
