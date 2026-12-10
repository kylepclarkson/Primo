import { describe, expect, it } from "vitest";
import { buildIR } from "../export";
import { deepFreeze, emptyDoc } from "../testing";
import { ARTBOARD_MAX, setArtboard, setGrid } from "./settings";

describe("setArtboard", () => {
  it("changes the size and background without touching the input", () => {
    const doc = deepFreeze(emptyDoc());
    const next = setArtboard(doc, { width: 640, height: 480, background: "#fff" });
    expect(next.artboard).toEqual({ width: 640, height: 480, background: "#fff" });
    expect(doc.artboard.width).not.toBe(640);
  });

  it("changes the exported viewBox", () => {
    const next = setArtboard(emptyDoc(), { width: 640, height: 480 });
    expect(buildIR(next).svg.attrs.viewBox).toBe("0 0 640 480");
  });

  it("ignores sizes that aren't finite and in range, and returns the same doc when nothing changes", () => {
    const doc = emptyDoc();
    for (const width of [0, -5, NaN, Infinity, ARTBOARD_MAX + 1]) {
      expect(setArtboard(doc, { width })).toBe(doc);
    }
    expect(setArtboard(doc, {})).toBe(doc);
    expect(setArtboard(doc, { width: doc.artboard.width })).toBe(doc);
    expect(setArtboard(doc, { background: null })).toBe(doc);
  });
});

describe("setArtboard background", () => {
  it('treats "none" and "transparent" as no background', () => {
    const doc = setArtboard(emptyDoc(), { background: "#fff" });
    for (const bg of ["none", "transparent", " Transparent "]) {
      expect(setArtboard(doc, { background: bg }).artboard.background, bg).toBeNull();
    }
  });
});

describe("setGrid", () => {
  it("changes size and snap, ignoring invalid sizes", () => {
    const doc = emptyDoc();
    expect(setGrid(doc, { size: 25, snap: false }).grid).toEqual({ size: 25, snap: false });
    expect(setGrid(doc, { size: 0 })).toBe(doc);
    expect(setGrid(doc, { size: doc.grid.size, snap: doc.grid.snap })).toBe(doc);
  });
});
