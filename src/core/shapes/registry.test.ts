import { describe, expect, it } from "vitest";
import { shapes } from ".";
import { createShapeRegistry } from "./registry";
import { subpathsBounds } from "../geometry/path-data";
import { path } from "./path";
import { rect } from "./rect";
import type { AnyShapeDefinition } from "./types";

const ELEMENT_TAGS = ["rect", "circle", "ellipse", "line", "polygon", "polyline", "path", "text"];
/** String attributes that name something (text's font settings), so needn't contain numbers. */
const NAMING_ATTRS = new Set(["font-family", "font-weight", "text-anchor"]);
const NUMBER = /-?\d+(\.\d+)?(e-?\d+)?/g;

const expectCentered = (def: AnyShapeDefinition, g: unknown) => {
  const b = def.bounds(g);
  expect(b.x).toBeCloseTo(-b.width / 2, 9);
  expect(b.y).toBeCloseTo(-b.height / 2, 9);
};

/**
 * `g`'s bounds fill a `width × height` box: exactly, or for a fixed-aspect
 * shape, keeping its proportions (`aspect`, width / height), as large as fits.
 */
const expectFills = (
  def: AnyShapeDefinition,
  g: unknown,
  width: number,
  height: number,
  aspect: number,
) => {
  const b = def.bounds(g);
  if (!def.fixedAspect) {
    expect(b.width).toBeCloseTo(width, 9);
    expect(b.height).toBeCloseTo(height, 9);
    return;
  }
  const h = Math.min(height, width / aspect);
  expect(b.width).toBeCloseTo(h * aspect, 9);
  expect(b.height).toBeCloseTo(h, 9);
};

/** Width over height of a shape's example. */
const aspectOf = (def: AnyShapeDefinition) => {
  const b = def.bounds(def.example());
  return b.width / b.height;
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
          if (!NAMING_ATTRS.has(key)) {
            expect(value.match(NUMBER)?.length ?? 0, key).toBeGreaterThan(0);
          }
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
      expectFills(def, g, 120, 40, aspectOf(def));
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
        expectFills(def, g, Math.abs(dx), Math.abs(dy), aspectOf(def));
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

    it.runIf(def.outline)("outline is closed, valid as a path and fills the shape's bounds", () => {
      const geometries = [def.example(), def.resize(def.example(), 120, 40)];
      // Every tool's own defaults too (e.g. the rounded rectangle's corners).
      if (def.fromDrag) {
        for (const tool of def.tools) {
          geometries.push({ ...def.fromDrag(60, 40, { shift: false }), ...tool.defaults });
        }
      }
      for (const g of geometries) {
        const outline = def.outline!(g, true)!;
        expect(outline).not.toBeNull();
        expect(outline.subpaths.every((sp) => sp.closed)).toBe(true);
        expectValid(path, { subpaths: outline.subpaths, fillRule: outline.fillRule });
        const want = def.bounds(g);
        const got = subpathsBounds(outline.subpaths);
        for (const key of ["x", "y", "width", "height"] as const) {
          expect(got[key], key).toBeCloseTo(want[key], 9);
        }
      }
    });

    it("params refer to geometry fields of their kind, and every choice is valid", () => {
      const example = def.example() as Record<string, unknown>;
      for (const param of def.params) {
        const value = example[param.key];
        if (param.kind === "text") {
          expect(typeof value, param.key).toBe("string");
          expect(
            def.schema.safeParse({ ...example, [param.key]: "x".repeat(param.maxLength + 1) })
              .success,
          ).toBe(false);
        } else if (param.kind === "choice") {
          expect(
            param.options.map((o) => o.value),
            param.key,
          ).toContain(value);
          for (const { value: v } of param.options)
            expectValid(def, { ...example, [param.key]: v });
        } else {
          expect(typeof value, param.key).toBe("number");
        }
      }
    });

    it.runIf(def.textParam)("edits one of its text params on the canvas", () => {
      expect(def.params.find((p) => p.key === def.textParam)?.kind).toBe("text");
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
      "text",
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

describe("shape outlines", () => {
  it("gives shapes with no area no outline: a line, and an unfilled path with no closed piece", () => {
    expect(shapes.get("line").outline).toBeUndefined();
    const open = {
      subpaths: [
        {
          nodes: [
            { x: 0, y: 0 },
            { x: 10, y: 10 },
            { x: 20, y: 0 },
          ],
          closed: false,
        },
      ],
      fillRule: "nonzero" as const,
    };
    expect(path.outline!(open, false)).toBeNull();
  });

  it("closes a filled path's open pieces with a straight line, as a browser fills them", () => {
    const open = {
      nodes: [
        { x: 0, y: 0, out: { x: 5, y: -5 } },
        { x: 10, y: 10, in: { x: 8, y: 12 } },
        { x: 20, y: 0 },
      ],
      closed: false,
    };
    const outline = path.outline!({ subpaths: [open], fillRule: "nonzero" }, true)!;
    expect(outline.subpaths).toEqual([{ ...open, closed: true }]);
    // Two straight points enclose nothing, even filled.
    const stub = {
      nodes: [
        { x: 0, y: 0 },
        { x: 9, y: 9 },
      ],
      closed: false,
    };
    expect(path.outline!({ subpaths: [stub], fillRule: "nonzero" }, true)).toBeNull();
  });

  it("keeps only an unfilled path's closed pieces, with its fill rule", () => {
    const g = path.example();
    const open = { nodes: g.subpaths[0].nodes, closed: false };
    const outline = path.outline!(
      { ...g, subpaths: [open, ...g.subpaths], fillRule: "evenodd" },
      false,
    )!;
    expect(outline.subpaths).toEqual(g.subpaths);
    expect(outline.fillRule).toBe("evenodd");
  });

  it("gives a rectangle with no size no outline, and a fully rounded one curved ends", () => {
    expect(rect.outline!({ width: 0, height: 0, rx: 0 }, true)).toBeNull();
    const pill = rect.outline!({ width: 100, height: 20, rx: 50 }, true)!;
    // The corner radius is capped at 10, so each end is two quarter curves.
    expect(pill.subpaths[0].nodes.filter((n) => n.out)).toHaveLength(4);
    expect(subpathsBounds(pill.subpaths)).toEqual({ x: -50, y: -10, width: 100, height: 20 });
  });
});
