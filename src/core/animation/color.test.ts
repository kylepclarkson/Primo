import { describe, expect, it } from "vitest";
import { isSafeColor } from "../export/format";
import { formatColor, mixColors, parseColor } from "./color";

describe("parseColor", () => {
  it("reads hex, names, rgb() and hsl() in their common forms", () => {
    expect(parseColor("#f00")).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor("#FF000080")?.a).toBeCloseTo(0.502, 3);
    expect(parseColor("#1e1b4b")).toEqual({ r: 30, g: 27, b: 75, a: 1 });
    expect(parseColor(" RebeccaPurple ")).toEqual({ r: 102, g: 51, b: 153, a: 1 });
    expect(parseColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColor("rgb(10, 20, 30)")).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor("rgba(10, 20, 30, 0.5)")?.a).toBe(0.5);
    expect(parseColor("rgb(100% 0% 50% / 25%)")).toEqual({ r: 255, g: 0, b: 127.5, a: 0.25 });
    expect(parseColor("hsl(120, 100%, 50%)")).toEqual({ r: 0, g: 255, b: 0, a: 1 });
    expect(parseColor("hsl(240deg 100% 25%)")).toEqual({ r: 0, g: 0, b: 127.5, a: 1 });
  });

  it("returns null for what it can't resolve", () => {
    for (const bad of ["none", "currentcolor", "notacolor", "#12", "rgb(1, 2)", "hsl(x, y, z)"]) {
      expect(parseColor(bad)).toBeNull();
    }
  });
});

describe("mixColors", () => {
  it("blends in sRGB, like the browser", () => {
    expect(mixColors("black", "white", 0.5)).toBe("#808080");
    expect(mixColors("#ff0000", "#0000ff", 0.25)).toBe("#bf0040");
    expect(mixColors("red", "blue", 0)).toBe("#ff0000");
    expect(mixColors("red", "blue", 1)).toBe("#0000ff");
  });

  it("premultiplies alpha, so a transparent end keeps the other's color", () => {
    expect(mixColors("transparent", "red", 0.5)).toBe("rgba(255, 0, 0, 0.5)");
    expect(mixColors("transparent", "transparent", 0.5)).toBe("rgba(0, 0, 0, 0)");
  });

  it("clamps overshoot, and switches half-way between colors it can't blend", () => {
    expect(mixColors("black", "white", 1.5)).toBe("#ffffff");
    expect(mixColors("currentcolor", "red", 0.4)).toBe("currentcolor");
    expect(mixColors("currentcolor", "red", 0.6)).toBe("red");
  });

  it("only produces colors the export accepts", () => {
    for (const color of [
      mixColors("red", "blue", 0.3),
      mixColors("transparent", "#00ff0080", 0.7),
      formatColor({ r: -5, g: 300, b: 12.4, a: 0.12345 }),
    ]) {
      expect(isSafeColor(color)).toBe(true);
    }
  });
});
