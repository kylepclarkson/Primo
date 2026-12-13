import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyDoc, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { runAction } from "./commands";

// The clipping library throws plain errors on geometry it can't handle.
vi.mock("@/core/geometry/boolean", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/core/geometry/boolean")>()),
  combineOutlines: () => {
    throw new Error("PolyBool: Zero-length segment detected");
  },
}));

afterEach(() => vi.restoreAllMocks());

describe("combine command", () => {
  it("shows a notice, changing nothing, when the geometry engine fails", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const doc = withShape(withShape(emptyDoc(), "a"), "b", { transform: { x: 10 } });
    const stores = createEditorStores(doc);
    stores.ui.getState().select(["a", "b"]);
    expect(runAction({ type: "combine", op: "union" }, stores)).toBe(true);
    expect(stores.documents.getState().doc).toBe(doc);
    expect(stores.ui.getState().notice).toMatchObject({
      kind: "error",
      message: "These shapes couldn't be combined. Try moving or resizing them slightly.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});
