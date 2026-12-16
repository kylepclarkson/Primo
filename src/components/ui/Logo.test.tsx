// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import animatedLogo from "../../../public/logo-animated.svg";
import stillLogo from "../../../public/logo.svg";
import { Logo } from "./Logo";

const ANIMATED = String(animatedLogo);
const STILL = String(stillLogo);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function prefersReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("reduce"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const src = (container: HTMLElement) => container.querySelector("img")!.getAttribute("src")!;

describe("Logo", () => {
  it("plays the animated mark only when asked to and motion is welcome", () => {
    prefersReducedMotion(false);
    const animated = render(<Logo size={24} animate />).container;
    const still = render(<Logo size={24} />).container;
    expect(ANIMATED).not.toBe(STILL);
    expect(src(animated)).toBe(ANIMATED);
    expect(src(still)).toBe(STILL);
  });

  it("shows the still mark to anyone who asked for reduced motion", () => {
    prefersReducedMotion(true);
    const { container } = render(<Logo size={24} animate />);
    expect(src(container)).toBe(STILL);
  });

  it("is decoration: no accessible name of its own", () => {
    prefersReducedMotion(false);
    const { container } = render(<Logo size={24} />);
    expect(container.querySelector("img")!.getAttribute("alt")).toBe("");
  });
});
