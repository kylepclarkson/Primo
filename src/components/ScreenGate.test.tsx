// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EDITOR_ANYWAY_KEY, REPO_URL } from "@/core/brand";
import { EXAMPLES } from "@/core/examples";
import { clearExamplePreviews } from "./project/examples";
import { ScreenGate, SMALL_SCREEN } from "./ScreenGate";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  clearExamplePreviews();
});

/** Pretend the screen is small (or not), with a way to change it later. */
function screenSize({ small, reduceMotion = false }: { small: boolean; reduceMotion?: boolean }) {
  const listeners = new Set<() => void>();
  const state = { small };
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      if (query === SMALL_SCREEN) return state.small;
      return query === "(prefers-reduced-motion: reduce)" && reduceMotion;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return {
    resize(next: boolean) {
      state.small = next;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

const renderGate = () =>
  render(
    <ScreenGate>
      <p>The editor</p>
    </ScreenGate>,
  );
const editor = () => screen.queryByText("The editor");
const smallPage = () => screen.queryByText(/is made for a desktop browser/);
const exampleImages = () =>
  waitFor(() => {
    const images = screen.getAllByRole("img").filter((img) => img.getAttribute("alt") !== "");
    expect(images).toHaveLength(EXAMPLES.length);
    return images;
  });

describe("<ScreenGate />", () => {
  it("shows the editor on a big screen", () => {
    screenSize({ small: false });
    renderGate();
    expect(editor()).not.toBeNull();
    expect(smallPage()).toBeNull();
  });

  it("on a small screen, shows the small-screen page with the examples playing, and doesn't mount the editor", async () => {
    screenSize({ small: true });
    renderGate();
    expect(editor()).toBeNull();
    expect(smallPage()).not.toBeNull();
    const images = await exampleImages();
    expect(images.map((img) => img.getAttribute("alt"))).toEqual(
      EXAMPLES.map((e) => e.description),
    );
    for (const img of images) {
      expect(decodeURIComponent(img.getAttribute("src")!)).not.toContain("prefers-reduced-motion");
    }
    expect(screen.getByRole("link", { name: "View on GitHub" }).getAttribute("href")).toBe(
      REPO_URL,
    );
  });

  it("shows the examples still to anyone who asked for reduced motion", async () => {
    screenSize({ small: true, reduceMotion: true });
    renderGate();
    for (const img of await exampleImages()) {
      // The still version carries the reduced-motion block, which the browser honours.
      expect(decodeURIComponent(img.getAttribute("src")!)).toContain("prefers-reduced-motion");
    }
  });

  it("'Open the editor anyway' mounts the editor and remembers the choice for the session", () => {
    screenSize({ small: true });
    renderGate();
    fireEvent.click(screen.getByRole("button", { name: "Open the editor anyway" }));
    expect(editor()).not.toBeNull();
    expect(sessionStorage.getItem(EDITOR_ANYWAY_KEY)).toBe("1");

    cleanup();
    renderGate();
    expect(editor()).not.toBeNull();
  });

  it("still opens the editor when sessionStorage refuses", () => {
    screenSize({ small: true });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    renderGate();
    fireEvent.click(screen.getByRole("button", { name: "Open the editor anyway" }));
    expect(editor()).not.toBeNull();
  });

  it("shows the editor when a small screen grows (a tablet turned to landscape)", () => {
    const size = screenSize({ small: true });
    renderGate();
    expect(editor()).toBeNull();
    size.resize(false);
    expect(editor()).not.toBeNull();
  });

  it("keeps the editor when the screen shrinks, so work isn't swept away", () => {
    const size = screenSize({ small: false });
    renderGate();
    size.resize(true);
    expect(editor()).not.toBeNull();
  });

  it("Copy link copies the page's address, and says if it couldn't", async () => {
    screenSize({ small: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderGate();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Link copied."));
    expect(writeText).toHaveBeenCalledWith(window.location.href);

    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toMatch(/^Couldn't copy the link/),
    );
  });
});
