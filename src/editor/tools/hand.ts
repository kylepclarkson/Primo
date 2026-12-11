import { HAND_TOOL } from "@/store/ui-store";
import type { Tool } from "./types";

/** Toolbar icon: an open hand. */
export const HAND_ICON =
  "M8 12V5.5a1.5 1.5 0 013 0V11M11 10.5V4a1.5 1.5 0 013 0v6.5M14 10.5V5.5a1.5 1.5 0 013 0V12" +
  "M17 9.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-1a6 6 0 01-4.8-2.4L4 14.5a1.5 1.5 0 012.3-1.9L8 14.5V12";

/**
 * Hand tool. Dragging with it moves the view, which the canvas does itself in
 * screen pixels (see `editor/view.ts`), so the press never reaches a tool.
 * This tool only stands in as the active one: it never touches the
 * document, the selection or the history.
 */
export function createHandTool(): Tool {
  return {
    id: HAND_TOOL,
    onPointerDown() {},
    onPointerMove() {},
    onPointerUp() {},
    cancel() {},
  };
}
