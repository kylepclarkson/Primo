/** The document can't be exported as-is (unsafe id, bad color, invalid geometry…). */
export class ExportError extends Error {
  override name = "ExportError";
}
