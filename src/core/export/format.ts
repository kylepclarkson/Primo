import { round3 } from "../geometry/num";
import { ExportError } from "./errors";

/** A number for output: rounded to 3 decimal places, never `-0`, no trailing zeros. */
export const num = (n: number): string => {
  if (!Number.isFinite(n)) throw new ExportError(`Can't export the number ${n}`);
  return String(round3(n));
};

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** Escape text for an XML attribute value or text node. */
export const escapeXml = (s: string): string => s.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);

const COLOR =
  /^(none|transparent|currentcolor|[a-z]{3,20}|#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|(rgba?|hsla?)\([\d\s.,%+\-/deg]+\))$/i;

/** True if `value` is a color that export accepts (see `safeColor`). */
export const isSafeColor = (value: string): boolean => COLOR.test(value.trim());

/** True if `value` is a color a gradient stop accepts: any export color but `none`. */
export const isSafeStopColor = (value: string): boolean =>
  isSafeColor(value) && value.trim().toLowerCase() !== "none";

/**
 * Validate a color before it goes into SVG or CSS. Colors are user data and
 * end up inside a CSS declaration, so anything that isn't a plain color
 * (hex, rgb/hsl, a keyword) is rejected rather than escaped.
 */
export function safeColor(value: string, where: string): string {
  const v = value.trim();
  if (!isSafeColor(v)) throw new ExportError(`${where}: "${value}" is not a supported color`);
  return v;
}
