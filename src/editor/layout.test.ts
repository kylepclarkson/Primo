import { describe, expect, it } from "vitest";
import { PANEL_LIMITS } from "@/store/ui-store";
import {
  CANVAS_MIN_WIDTH,
  maxSidePanelWidth,
  maxTimelineHeight,
  PANEL_STRIP,
  sidePanelWidths,
} from "./layout";

const open = (size: number) => ({ size, collapsed: false });
const closed = (size: number) => ({ size, collapsed: true });
const GAPS = 2;

describe("editor layout", () => {
  it("shows the chosen widths when the window has room, and the strip for a collapsed panel", () => {
    expect(sidePanelWidths(1400, { layers: open(224), inspector: open(272) })).toEqual({
      layers: 224,
      inspector: 272,
    });
    expect(sidePanelWidths(1400, { layers: closed(300), inspector: open(272) })).toEqual({
      layers: PANEL_STRIP,
      inspector: 272,
    });
  });

  it("shrinks both panels toward their minimums to keep the canvas's minimum width", () => {
    // Room for the sides: 900 - 240 - 2 = 658. Asked 400 + 400: 142 too much.
    const widths = sidePanelWidths(900, { layers: open(400), inspector: open(400) });
    expect(widths.layers + widths.inspector).toBe(900 - CANVAS_MIN_WIDTH - GAPS);
    // Layers has 240 spare above its minimum, the Inspector 144: cut in that proportion.
    expect(widths).toEqual({ layers: 311, inspector: 347 });

    // A collapsed panel stays a strip; the other one gives way.
    expect(sidePanelWidths(600, { layers: closed(400), inspector: open(500) })).toEqual({
      layers: PANEL_STRIP,
      inspector: 600 - CANVAS_MIN_WIDTH - GAPS - PANEL_STRIP,
    });
    // Too small even for the minimums: they stop there.
    expect(sidePanelWidths(300, { layers: open(400), inspector: open(400) })).toEqual({
      layers: PANEL_LIMITS.layers.min,
      inspector: PANEL_LIMITS.inspector.min,
    });
  });

  it("limits a side panel's drag to its maximum and to what the canvas can give up", () => {
    const panels = { layers: open(224), inspector: open(272) };
    expect(maxSidePanelWidth("layers", 3000, panels)).toBe(PANEL_LIMITS.layers.max);
    expect(maxSidePanelWidth("layers", 900, panels)).toBe(900 - CANVAS_MIN_WIDTH - GAPS - 272);
    expect(maxSidePanelWidth("inspector", 900, panels)).toBe(900 - CANVAS_MIN_WIDTH - GAPS - 224);
    // Next to a collapsed panel there's more room.
    expect(maxSidePanelWidth("inspector", 900, { ...panels, layers: closed(224) })).toBe(
      PANEL_LIMITS.inspector.max,
    );
    // Never below the minimum, however small the window.
    expect(maxSidePanelWidth("layers", 200, panels)).toBe(PANEL_LIMITS.layers.min);
  });

  it("limits the timeline to what leaves the canvas and toolbar their room", () => {
    expect(maxTimelineHeight(768)).toBe(768 - 160 - 48);
    expect(maxTimelineHeight(5000)).toBe(PANEL_LIMITS.timeline.max);
    expect(maxTimelineHeight(100)).toBe(PANEL_LIMITS.timeline.min);
  });
});
