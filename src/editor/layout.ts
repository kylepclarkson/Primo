import { PANEL_LIMITS, type PanelState } from "@/store/ui-store";

/**
 * The editor's layout around the canvas: the Layers panel on the left, the
 * Inspector on the right, the timeline below. Sizes are CSS pixels.
 */

/** The canvas keeps at least this much width when the side panels grow. */
export const CANVAS_MIN_WIDTH = 240;
/** The canvas keeps at least this much height when the timeline grows. */
export const CANVAS_MIN_HEIGHT = 160;
/** The toolbar row's height. */
export const TOOLBAR_HEIGHT = 48;
/** A collapsed side panel's width: just room for its expand button. */
export const PANEL_STRIP = 32;
/** The 1 px borders between the grid's three columns. */
const COLUMN_GAPS = 2;

/** The tallest the timeline may be in this window, leaving room for the canvas and toolbar. */
export const maxTimelineHeight = (windowHeight: number): number =>
  Math.max(
    PANEL_LIMITS.timeline.min,
    Math.min(PANEL_LIMITS.timeline.max, windowHeight - CANVAS_MIN_HEIGHT - TOOLBAR_HEIGHT),
  );

export interface SidePanels {
  layers: PanelState;
  inspector: PanelState;
}

/** The side panels' widths as shown. */
export interface SideWidths {
  layers: number;
  inspector: number;
}

/**
 * The widths the side panels are shown at in a window this wide. Each is its
 * chosen width (or the strip when collapsed), unless together they'd leave
 * the canvas less than `CANVAS_MIN_WIDTH`: then both give up the difference
 * in proportion to how far each is above its minimum. In a window too small
 * even for that, they stay at their minimums.
 */
export function sidePanelWidths(windowWidth: number, panels: SidePanels): SideWidths {
  const shown = (p: PanelState) => (p.collapsed ? PANEL_STRIP : p.size);
  const widths = { layers: shown(panels.layers), inspector: shown(panels.inspector) };
  const over = widths.layers + widths.inspector - roomForSides(windowWidth);
  if (over <= 0) return widths;
  const spare = (id: keyof SidePanels) =>
    panels[id].collapsed ? 0 : Math.max(0, widths[id] - PANEL_LIMITS[id].min);
  const total = spare("layers") + spare("inspector");
  if (total === 0) return widths;
  const cut = Math.min(over, total);
  const layersCut = Math.round((cut * spare("layers")) / total);
  return { layers: widths.layers - layersCut, inspector: widths.inspector - (cut - layersCut) };
}

/** The widest a side panel may be, next to the other panel as shown, keeping the canvas's minimum. */
export function maxSidePanelWidth(
  panel: keyof SidePanels,
  windowWidth: number,
  panels: SidePanels,
): number {
  const other = panel === "layers" ? "inspector" : "layers";
  const otherWidth = sidePanelWidths(windowWidth, panels)[other];
  const { min, max } = PANEL_LIMITS[panel];
  return Math.max(min, Math.min(max, roomForSides(windowWidth) - otherWidth));
}

const roomForSides = (windowWidth: number) => windowWidth - CANVAS_MIN_WIDTH - COLUMN_GAPS;
