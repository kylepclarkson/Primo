import { snapPoint } from "@/core/geometry/snap";
import { newNodeId, type IdGenerator } from "@/core/model/ids";
import { shapes, type ShapeRegistry } from "@/core/shapes";
import type { EditorStores } from "@/store/editor-stores";
import type { ToolContext } from "./types";

/** The ToolContext the canvas gives tools, backed by the editor stores. */
export function createToolContext(
  { documents, ui, playback }: EditorStores,
  options: { registry?: ShapeRegistry; newId?: IdGenerator } = {},
): ToolContext {
  return {
    doc: () => documents.getState().doc,
    apply: (recipe) => documents.getState().apply(recipe),
    beginGesture: () => documents.getState().beginGesture(),
    endGesture: () => documents.getState().endGesture(),
    cancelGesture: () => documents.getState().cancelGesture(),
    inGesture: () => documents.getState().inGesture(),
    selection: () => ui.getState().selection,
    select: (ids) => ui.getState().select(ids),
    setDraft: (draft) => ui.getState().setDraft(draft),
    setPen: (pen) => ui.getState().setPen(pen),
    pathEdit: () => ui.getState().pathEdit,
    enterPathEdit: (id) => ui.getState().enterPathEdit(id),
    exitPathEdit: () => ui.getState().exitPathEdit(),
    setPathVertex: (vertex) => ui.getState().setPathVertex(vertex),
    setPathJoin: (join) => ui.getState().setPathJoin(join),
    setMarquee: (marquee) => ui.getState().setMarquee(marquee),
    enterTextEdit: (id) => ui.getState().enterTextEdit(id),
    tool: () => ui.getState().tool,
    setTool: (tool) => ui.getState().setTool(tool),
    autoKeyTime: () => (ui.getState().autoKey ? playback.getState().time : null),
    zoom: () => ui.getState().zoom,
    snap(point, event) {
      const { grid } = documents.getState().doc;
      return grid.snap && !event.alt ? snapPoint(point, grid.size) : point;
    },
    newId: options.newId ?? newNodeId,
    registry: options.registry ?? shapes,
  };
}
