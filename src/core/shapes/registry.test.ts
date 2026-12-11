import { describe, expect, it } from "vitest";
import { shapes } from ".";
import { createShapeRegistry } from "./registry";
import { rect } from "./rect";
import type { AnyShapeDefinition } from "./types";

const ELEMENT_TAGS = ["rect", "circle", "ellipse", "line", "polygon", "polyline", "path"];
const NUMBER = /-?\d+(\.\d+)?(e-?\d+)?/g;

const expectCentered = (def: AnyShapeDefinition, g: unknown) => {
  const b = def.bounds(g);
  expect(b.x).toBeCloseTo(-b.width / 2, 9);
  expect(b.y).toBeCloseTo(-b.height / 2, 9);
};

const expectValid = (def: AnyShapeDefinition, g: unknown) => {
  const result = def.schema.safeParse(g);
  expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
};

/**
 * Contract every registered shape must meet. A new shape added to
 * BUILT_IN_SHAPES is tested here automatically.
 */
describe.each(shapes.all().map((def) => [def.type, def] as const))(
  "shape contract: %s",
  (_type, def) => {
    it("has a label, an icon and a valid example", () => {
      expect(def.label).not.toBe("");
      expect(def.icon).toMatch(/^M/);
      expectValid(def, def.example());
      expect(def.schema.parse(def.example())).toEqual(def.example());
    });

    it("example geometry is centered on the origin", () => {
      expectCentered(def, def.example());
    });

    it("toElement returns a known tag with finite values", () => {
      const el = def.toElement(def.example());
      expect(ELEMENT_TAGS).toContain(el.tag);
      for (const [key, value] of Object.entries(el.attrs)) {
        if (typeof value === "number") {
          expect(Number.isFinite(value), key).toBe(true);
        } else {
          expect(value, key).not.toMatch(/NaN|Infinity|undefined/);
          expect(value.match(NUMBER)?.length ?? 0, key).toBeGreaterThan(0);
        }
      }
    });

    it("schema rejects invalid geometry", () => {
      const example = def.example() as Record<string, unknown>;
      expect(def.schema.safeParse(null).success).toBe(false);
      expect(def.schema.safeParse({}).success).toBe(false);
      expect(def.schema.safeParse({ ...example, extra: 1 }).success).toBe(false);
      for (const [key, value] of Object.entries(example)) {
        if (typeof value !== "number") continue;
        expect(def.schema.safeParse({ ...example, [key]: Number.NaN }).success, key).toBe(false);
        expect(def.schema.safeParse({ ...example, [key]: "10" }).success, key).toBe(false);
      }
    });

    it("resize produces the requested bounds, centered", () => {
      const g = def.resize(def.example(), 120, 40);
      expectValid(def, g);
      expectCentered(def, g);
      const b = def.bounds(g);
      if (def.fixedAspect) {
        expect(b.width).toBeCloseTo(40, 9);
        expect(b.height).toBeCloseTo(40, 9);
      } else {
        expect(b.width).toBeCloseTo(120, 9);
        expect(b.height).toBeCloseTo(40, 9);
      }
    });

    it.runIf(def.fromDrag)("fromDrag fills the drag box, centered, in any direction", () => {
      for (const [dx, dy] of [
        [80, 50],
        [-80, 50],
        [40, -120],
        [-30, -30],
      ]) {
        const g = def.fromDrag!(dx, dy, { shift: false });
        expectValid(def, g);
        expectCentered(def, g);
        const b = def.bounds(g);
        const w = Math.abs(dx);
        const h = Math.abs(dy);
        expect(b.width).toBeCloseTo(def.fixedAspect ? Math.min(w, h) : w, 9);
        expect(b.height).toBeCloseTo(def.fixedAspect ? Math.min(w, h) : h, 9);
      }
    });

    it.runIf(def.fromDrag)("fromDrag with Shift stays valid and centered", () => {
      const g = def.fromDrag!(80, -50, { shift: true });
      expectValid(def, g);
      expectCentered(def, g);
    });

    it("every tool's defaults produce valid geometry", () => {
      for (const tool of def.tools) {
        expectValid(def, { ...def.fromDrag!(60, 40, { shift: false }), ...tool.defaults });
      }
    });

    it.runIf(def.vertices)("vertex edits keep the geometry valid and centered", () => {
      const v = def.vertices!;
      const g = def.example();
      const first = { subpath: 0, index: 0 };
      for (const edit of [
        v.move(g, first, "anchor", { x: 500, y: -300 }),
        v.split(g, first, 0.3),
        v.remove(g, first),
        v.setClosed(g, 0, false),
        v.setClosed(v.setClosed(g, 0, false).geometry, 0, true),
        v.cut(g, { subpath: 0, index: 1 }),
        v.join(v.cut(g, first).geometry, 0),
      ]) {
        expectValid(def, edit.geometry);
        expectCentered(def, edit.geometry);
      }
    });

    it("params refer to numeric geometry fields", () => {
      const example = def.example() as Record<string, unknown>;
      for (const param of def.params) expect(typeof example[param.key], param.key).toBe("number");
    });
  },
);

describe("shape registry", () => {
  it("lists every built-in shape and its tools", () => {
    expect(shapes.all().map((d) => d.type)).toEqual([
      "rect",
      "ellipse",
      "circle",
      "triangle",
      "line",
      "polygon",
      "star",
      "cylinder",
      "path",
    ]);
    const toolIds = shapes.tools().map((t) => t.tool.id);
    expect(toolIds).toContain("rounded-rect");
    expect(toolIds).not.toContain("path");
    expect(shapes.tools().find((t) => t.tool.id === "rounded-rect")?.shape).toBe("rect");
  });

  it("looks up shapes by type and rejects unknown types", () => {
    expect(shapes.get("star").label).toBe("Star");
    expect(shapes.has("star")).toBe(true);
    expect(shapes.has("hexagon")).toBe(false);
    expect(() => shapes.get("hexagon")).toThrow(/Unknown shape type/);
  });

  it("rejects duplicate types and tool ids", () => {
    expect(() => createShapeRegistry([rect, rect])).toThrow(/Duplicate shape type/);
    expect(() =>
      createShapeRegistry([rect, { ...rect, type: "rect2" } as AnyShapeDefinition]),
    ).toThrow(/Duplicate tool id/);
  });

  it("rejects shapes that have tools but can't be dragged out", () => {
    const broken = {
      ...rect,
      type: "broken",
      tools: [{ id: "broken", label: "Broken" }],
      fromDrag: undefined,
    };
    expect(() => createShapeRegistry([broken as AnyShapeDefinition])).toThrow(/no fromDrag/);
  });
});
