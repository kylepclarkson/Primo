/**
 * The editor palette in globals.css meets WCAG AA for every pair the interface
 * draws: 4.5:1 for text, 3:1 for icons, shapes and focus rings. A new colour
 * or a new pairing belongs here too.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultStyle } from "@/core/model/defaults";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

/** The custom properties declared in the first `:root { … }` after `from`. */
function palette(from: number): Record<string, string> {
  const start = css.indexOf(":root {", from);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]),
  );
}

const light = palette(0);
const dark = palette(css.indexOf("@media (prefers-color-scheme: dark)"));

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const GRAPHIC = 3;

/** [colour, on background, minimum ratio] */
const PAIRS: [string, string, number][] = [
  ["foreground", "panel", TEXT],
  ["foreground", "background", TEXT],
  ["muted", "panel", TEXT],
  ["muted", "background", TEXT],
  // Pressed tools and the Export button; focus rings and selection outlines.
  ["on-accent", "accent", TEXT],
  ["accent", "panel", GRAPHIC],
  ["accent", "background", GRAPHIC],
  // Auto-key on; the playhead and keyframe markers on the timeline (a panel).
  ["on-time", "time", TEXT],
  ["time", "panel", GRAPHIC],
  // "Not saved" by the project name, and the notice and error borders.
  ["warning", "panel", TEXT],
  ["danger", "panel", TEXT],
  ["danger", "background", GRAPHIC],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("the %s palette", (_, colours) => {
  it("declares every colour it pairs", () => {
    for (const [fg, bg] of PAIRS) {
      expect(colours[fg], fg).toBeDefined();
      expect(colours[bg], bg).toBeDefined();
    }
  });

  it.each(PAIRS)("%s on %s is at least %s:1", (fg, bg, min) => {
    expect(contrast(colours[fg], colours[bg])).toBeGreaterThanOrEqual(min);
  });
});

describe("components", () => {
  // The contrast checks above only hold if the interface draws with the palette. Text on
  // the accent is on-accent (white fails on the dark-mode blue), and stock Tailwind
  // colours have no checked pairing at all.
  const STOCK =
    /\b(?:text|bg|border|fill|stroke|outline|ring|accent)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;
  const sources = readdirSync(join(process.cwd(), "src/components"), { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

  it.each(sources)("%s uses palette colours for text", (file) => {
    const code = readFileSync(join(process.cwd(), "src/components", file), "utf8");
    expect(code).not.toMatch(/\btext-white\b/);
    expect(code).not.toMatch(STOCK);
  });
});

describe("contrast", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});

describe("the checkerboard behind a transparent artboard", () => {
  it("follows the interface: light squares in light mode, darker squares in dark mode", () => {
    for (const square of ["checker-a", "checker-b"]) {
      expect(luminance(light[square]), `light ${square}`).toBeGreaterThan(0.7);
      expect(luminance(dark[square]), `dark ${square}`).toBeLessThan(0.1);
    }
    // Faint, but still a visible pattern.
    expect(contrast(dark["checker-a"], dark["checker-b"])).toBeGreaterThan(1.1);
  });

  it("in dark mode, shows both a new shape's dark default stroke and white artwork", () => {
    const stroke = defaultStyle().stroke as string;
    for (const square of ["checker-a", "checker-b"]) {
      expect(contrast(stroke, dark[square]), `default stroke on ${square}`).toBeGreaterThan(1.6);
      expect(contrast("#ffffff", dark[square]), `white on ${square}`).toBeGreaterThan(7);
    }
  });

  it("takes its colours from the palette only", () => {
    const start = css.indexOf(".primo-checkerboard {");
    const rule = css.slice(start, css.indexOf("\n}", start));
    expect(rule).toContain("var(--checker-a)");
    expect(rule).toContain("var(--checker-b)");
    expect(rule).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
