// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EXAMPLES } from "@/core/examples";
import { parseProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { memoryBackend } from "@/store/project-db";
import { Editor } from "../Editor";
import { clearExamplePreviews } from "./examples";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearExamplePreviews();
});

/** Wait for every example card's preview (examples load asynchronously). */
const previewsShown = () =>
  waitFor(() =>
    expect(
      within(screen.getByRole("region", { name: /^Draw shapes/ })).getAllByRole("img"),
    ).toHaveLength(EXAMPLES.length),
  );

function setup(doc = { ...emptyDoc(), projectId: "mine01" }) {
  const backend = memoryBackend([]);
  const stores = createEditorStores(doc, { backend, projectKey: "a" });
  stores.library.attach();
  render(<Editor stores={stores} />);
  const welcome = () => screen.queryByRole("region", { name: /^Draw shapes/ });
  return { stores, backend, welcome, doc: () => stores.documents.getState().doc };
}

/** Pretend the user asked for reduced motion. */
function reduceMotion() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe("<Welcome />", () => {
  it("shows on an empty project and hides once it has a layer", async () => {
    const h = setup();
    await previewsShown();
    expect(h.welcome()).not.toBeNull();
    act(() => h.stores.documents.getState().apply((d) => withShape(d, "a")));
    expect(h.welcome()).toBeNull();
  });

  it("stays away from a project with layers, and steps aside for a drawing tool", async () => {
    const h = setup({ ...withShape(emptyDoc(), "a"), projectId: "mine01" });
    expect(h.welcome()).toBeNull();
    act(() => h.stores.documents.getState().apply((d) => ({ ...d, root: [], nodes: {} })));
    expect(h.welcome()).not.toBeNull();
    await previewsShown();
    act(() => h.stores.ui.getState().setTool("rect"));
    expect(h.welcome()).toBeNull();
  });

  it("offers every example as a button with a playing preview and alt text", async () => {
    const h = setup();
    await previewsShown();
    const cards = within(h.welcome()!).getAllByRole("button");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(EXAMPLES.map((e) => e.title));
    for (const [i, card] of cards.entries()) {
      // Buttons, so Tab reaches them and Enter opens them.
      expect(card.tagName).toBe("BUTTON");
      const img = within(card).getByRole("img");
      expect(img.getAttribute("alt")).toBe(EXAMPLES[i].description);
      expect(img.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
      expect(decodeURIComponent(img.getAttribute("src")!)).not.toContain("prefers-reduced-motion");
    }
  });

  it("with reduced motion, shows a still card that plays while focused", async () => {
    reduceMotion();
    const h = setup();
    await previewsShown();
    const card = within(h.welcome()!).getByRole("button", { name: EXAMPLES[0].title });
    const src = () => decodeURIComponent(within(card).getByRole("img").getAttribute("src")!);
    // The still version carries the reduced-motion block, which the browser honours.
    expect(src()).toContain("prefers-reduced-motion");
    fireEvent.focus(card);
    expect(src()).not.toContain("prefers-reduced-motion");
    fireEvent.blur(card);
    expect(src()).toContain("prefers-reduced-motion");
  });

  it("opens an example as a new project with a new project id", async () => {
    const h = setup();
    await previewsShown();
    const example = EXAMPLES[1];
    fireEvent.click(within(h.welcome()!).getByRole("button", { name: example.title }));
    await waitFor(() => expect(h.doc().name).toBe(example.title));
    const original = parseProject(await example.load());
    if (!original.ok) throw new Error("example unreadable");
    expect(h.doc().name).toBe(example.title);
    expect(h.doc().projectId).not.toBe(original.value.projectId);
    expect(h.doc().projectId).not.toBe("mine01");
    expect({ ...h.doc(), projectId: "x" }).toEqual({ ...original.value, projectId: "x" });
    expect(h.backend.records.size).toBe(1);
    expect(screen.getByRole("status").textContent).toContain(
      `Opened the example "${example.title}".`,
    );
    expect(h.welcome()).toBeNull();
  });

  it("makes one project however often a card is clicked while it opens", async () => {
    const h = setup();
    await previewsShown();
    const card = within(h.welcome()!).getByRole("button", { name: EXAMPLES[2].title });
    fireEvent.click(card);
    fireEvent.click(card);
    fireEvent.click(card);
    await waitFor(() => expect(h.doc().name).toBe(EXAMPLES[2].title));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(h.backend.records.size).toBe(1);
  });

  it("says so when an example's file can't be downloaded", async () => {
    const h = setup();
    await previewsShown();
    const example = EXAMPLES[0];
    vi.spyOn(example, "load").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(within(h.welcome()!).getByRole("button", { name: example.title }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(`Couldn't open the example "${example.title}".`);
    expect(alert.textContent).toContain("Check your connection");
    expect(h.doc().projectId).toBe("mine01");
    // The next click works.
    fireEvent.click(within(h.welcome()!).getByRole("button", { name: example.title }));
    await waitFor(() => expect(h.doc().name).toBe(example.title));
  });

  it("shows a failed preview as unavailable, and tries again next time", async () => {
    const example = EXAMPLES[3];
    vi.spyOn(example, "load").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const h = setup();
    const card = within(h.welcome()!).getByRole("button", { name: example.title });
    expect(await within(card).findByText("Preview unavailable")).toBeDefined();
    // The welcome comes back (a layer drawn, then deleted): the card loads this time.
    act(() => h.stores.documents.getState().apply((d) => withShape(d, "a")));
    expect(h.welcome()).toBeNull();
    act(() => h.stores.documents.getState().apply((d) => ({ ...d, root: [], nodes: {} })));
    await previewsShown();
  });
});
