import { apply, invert, type Mat2D } from "@/core/geometry/matrix";
import type { Vec2 } from "@/core/geometry/vec";

/**
 * Convert a client (CSS pixel) position to artboard coordinates, using the
 * canvas `<svg>`'s screen matrix (`svg.getScreenCTM()`). That matrix already
 * includes zoom, scrolling and the element's position on the page, so the
 * result stays exact at any zoom level and window size, even mid-drag.
 */
export const clientToArtboard = (screenCtm: Mat2D, client: Vec2): Vec2 =>
  apply(invert(screenCtm), client);

/** Artboard position of a pointer event on the canvas `<svg>`, or null if it can't be mapped. */
export function eventToArtboard(
  svg: SVGSVGElement,
  event: { clientX: number; clientY: number },
): Vec2 | null {
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const { a, b, c, d, e, f } = ctm;
  return clientToArtboard({ a, b, c, d, e, f }, { x: event.clientX, y: event.clientY });
}
