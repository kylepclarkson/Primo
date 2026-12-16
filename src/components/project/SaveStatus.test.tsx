// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setName } from "@/core/model/settings";
import { emptyDoc, withShape } from "@/core/testing";
import { AUTOSAVE_DELAY } from "@/store/autosave";
import { createEditorStores } from "@/store/editor-stores";
import { memoryBackend } from "@/store/project-db";
import { Editor } from "../Editor";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const quotaError = () => new DOMException("full", "QuotaExceededError");

/** The editor with autosave on, over an in-memory library. */
function setup() {
  const backend = memoryBackend([]);
  const stores = createEditorStores({ ...withShape(emptyDoc(), "a"), name: "Logo" }, { backend });
  render(<Editor stores={stores} autosave />);
  const rename = (name: string) =>
    act(() => stores.documents.getState().apply((d) => setName(d, name)));
  const status = () => screen.getByText(/^(Saving…|Saved|Not saved)$/);
  return { stores, backend, rename, status };
}

describe("<SaveStatus />", () => {
  it("says nothing until there's something to save", () => {
    setup();
    expect(screen.queryByText(/^(Saving…|Saved|Not saved)$/)).toBeNull();
  });

  it("shows Saving… after an edit, then Saved", async () => {
    const h = setup();
    h.rename("Logo 2");
    expect(h.status().textContent).toBe("Saving…");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY));
    expect(h.status().textContent).toBe("Saved");
    expect(h.status().getAttribute("title")).toBe(
      "Saved in this browser. Download a project file to keep a copy elsewhere.",
    );
    // Announced politely, by a live region that only changes with the state.
    expect(h.status().closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("shows Not saved when saving fails, and brings back the dismissed warning", async () => {
    const h = setup();
    h.backend.failWith = quotaError();
    h.rename("Logo 2");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY));
    expect(h.status().textContent).toBe("Not saved");
    expect(screen.getByRole("alert").textContent).toContain("Browser storage is full");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
    // Still failing: the status stays, and shows why on a click.
    expect(h.status().textContent).toBe("Not saved");
    fireEvent.click(screen.getByRole("button", { name: "Not saved" }));
    expect(screen.getByRole("alert").textContent).toContain("Browser storage is full");
    // Saving works again: the warning goes and the status says so.
    h.backend.failWith = null;
    h.rename("Logo 3");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY));
    expect(h.status().textContent).toBe("Saved");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("drops a warning from starting up once a save works", async () => {
    const h = setup();
    act(() => h.stores.ui.getState().setSaveProblem("unavailable"));
    expect(h.status().textContent).toBe("Not saved");
    h.rename("Logo 2");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY));
    expect(h.status().textContent).toBe("Saved");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes the Project menu when Not saved is clicked", async () => {
    const h = setup();
    h.backend.failWith = quotaError();
    h.rename("Logo 2");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    fireEvent.click(screen.getByRole("button", { name: /^Project ▾/ }));
    expect(screen.getByRole("menu", { name: "Project" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Not saved" }));
    expect(screen.queryByRole("menu", { name: "Project" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Browser storage is full");
  });
});
