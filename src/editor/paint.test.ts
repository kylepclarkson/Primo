import { describe, expect, it } from "vitest";
import { nodeValueAt } from "@/core/animation/sample";
import { getTrack, setTrack } from "@/core/animation/tracks";
import type { AnimProp, Keyframe } from "@/core/animation/types";
import {
  addStop,
  moveStop,
  PAINT_PROPS,
  removeStop,
  stopPaints,
  type Gradient,
  type PaintProp,
} from "@/core/model/paint";
import { updateNode } from "@/core/model/tree";
import type { PrimoDocument, ShapeNode } from "@/core/model/types";
import { assertDocument } from "@/core/model/validate";
import { parseProject, serializeProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { paintKeyframesLostBy, setGradient, setPaintColor, setPaintKind } from "./paint";

const shape = (doc: PrimoDocument, id: string) => doc.nodes[id] as ShapeNode;

/** `doc` with node `id`'s `prop` track set to `keyframes`. */
const withTrack = (doc: PrimoDocument, id: string, prop: AnimProp, keyframes: Keyframe[]) =>
  updateNode(doc, id, { animation: setTrack(shape(doc, id).animation, { prop, keyframes }) });

/** Fully valid: it survives a save and load. */
const expectValid = (doc: PrimoDocument) => {
  assertDocument(doc);
  const loaded = parseProject(serializeProject(doc));
  expect(loaded.ok ? null : loaded.error).toBeNull();
};

describe.each(PAINT_PROPS)("%s", (prop: PaintProp) => {
  const gradientOf = (doc: PrimoDocument, id: string) => shape(doc, id).style[prop] as Gradient;
  const other: PaintProp = prop === "fill" ? "stroke" : "fill";

  /** Two rects; "a" has a solid `prop` animated by two keyframes. */
  function scene(): PrimoDocument {
    return withTrack(withShape(withShape(emptyDoc(), "a"), "b"), "a", prop, [
      { id: "k1", offset: 0, value: "#ff0000" },
      { id: "k2", offset: 1, value: "#0000ff" },
    ]);
  }

  describe("switching the type", () => {
    it("between solid and gradient removes its animation (and says how much first)", () => {
      const doc = scene();
      expect(paintKeyframesLostBy(doc, ["a", "b"], prop, "linear")).toBe(2);
      expect(paintKeyframesLostBy(doc, ["a"], prop, "solid")).toBe(0);
      const linear = setPaintKind(doc, ["a", "b"], prop, "linear");
      expect(gradientOf(linear, "a")).toMatchObject({ kind: "linear", stops: { length: 2 } });
      expect(gradientOf(linear, "b").kind).toBe("linear");
      expect(getTrack(shape(linear, "a").animation, prop)).toBeUndefined();
      expectValid(linear);
    });

    it("between linear and radial keeps it", () => {
      const doc = withTrack(setPaintKind(scene(), ["a"], prop, "linear"), "a", prop, [
        {
          id: "k",
          offset: 0.5,
          value: [
            { color: "#fff", opacity: 0 },
            { color: "#000", opacity: 1 },
          ],
        },
      ]);
      expect(paintKeyframesLostBy(doc, ["a"], prop, "radial")).toBe(0);
      const radial = setPaintKind(doc, ["a"], prop, "radial");
      expect(gradientOf(radial, "a").kind).toBe("radial");
      expect(getTrack(shape(radial, "a").animation, prop)?.keyframes).toHaveLength(1);
      expectValid(radial);
      // Back to solid: the first stop's color, and no animation.
      const solid = setPaintKind(radial, ["a"], prop, "solid");
      expect(shape(solid, "a").style[prop]).toBe(gradientOf(doc, "a").stops[0].color);
      expect(paintKeyframesLostBy(radial, ["a"], prop, "solid")).toBe(1);
      expect(getTrack(shape(solid, "a").animation, prop)).toBeUndefined();
    });

    it("leaves groups and shapes already of that kind alone", () => {
      const doc = scene();
      expect(setPaintKind(doc, ["a", "b"], prop, "solid")).toBe(doc);
    });
  });

  describe("editing a gradient", () => {
    /** "a" with a linear gradient (black → white) and a keyframe for it. */
    function animated(): PrimoDocument {
      let doc = setPaintKind(scene(), ["a"], prop, "linear");
      const g: Gradient = {
        kind: "linear",
        angle: 0,
        stops: [
          { offset: 0, color: "#000000", opacity: 1 },
          { offset: 1, color: "#ffffff", opacity: 1 },
        ],
        spread: "pad",
      };
      doc = setGradient(doc, ["a"], prop, g, null);
      return withTrack(doc, "a", prop, [
        {
          id: "k",
          offset: 1,
          value: [
            { color: "#ff0000", opacity: 1 },
            { color: "#0000ff", opacity: 1 },
          ],
        },
      ]);
    }
    const keyframeValue = (doc: PrimoDocument) =>
      getTrack(shape(doc, "a").animation, prop)!.keyframes[0].value;

    it("adding, moving and removing stops keeps each keyframe's values with their stops", () => {
      let doc = animated();
      const add = addStop(gradientOf(doc, "a"), 0.5)!;
      doc = setGradient(doc, ["a"], prop, add.gradient, add.remap);
      expect(keyframeValue(doc)).toEqual([
        { color: "#ff0000", opacity: 1 },
        { color: "#800080", opacity: 1 },
        { color: "#0000ff", opacity: 1 },
      ]);
      expectValid(doc);

      const move = moveStop(gradientOf(doc, "a"), 0, 0.75);
      doc = setGradient(doc, ["a"], prop, move.gradient, move.remap);
      expect(keyframeValue(doc)).toEqual([
        { color: "#800080", opacity: 1 },
        { color: "#ff0000", opacity: 1 },
        { color: "#0000ff", opacity: 1 },
      ]);

      const remove = removeStop(gradientOf(doc, "a"), 2)!;
      doc = setGradient(doc, ["a"], prop, remove.gradient, remove.remap);
      expect(keyframeValue(doc)).toEqual([
        { color: "#800080", opacity: 1 },
        { color: "#ff0000", opacity: 1 },
      ]);
      expectValid(doc);
    });

    it("applies to every selected shape with a gradient, and not to solid ones", () => {
      let doc = setPaintKind(animated(), ["b"], prop, "radial");
      const edit = addStop(gradientOf(doc, "a"), 0.25)!;
      doc = setGradient(doc, ["a", "b"], prop, edit.gradient, edit.remap);
      doc = withShape(doc, "c");
      const after = setGradient(doc, ["b", "c"], prop, gradientOf(doc, "a"), null);
      expect(gradientOf(after, "b")).toEqual(gradientOf(doc, "a"));
      expect(shape(after, "c").style[prop]).toBe(shape(doc, "c").style[prop]);
      expectValid(after);
    });

    it("a keyframe added at the playhead holds the stops' current colors", () => {
      const doc = animated();
      expect(nodeValueAt(shape(doc, "a"), prop, 0)).toEqual([
        { color: "#000000", opacity: 1 },
        { color: "#ffffff", opacity: 1 },
      ]);
      // Halfway (ease-in-out is symmetric), each stop is halfway to its keyframe color.
      expect(nodeValueAt(shape(doc, "a"), prop, 500)).toEqual([
        { color: "#800000", opacity: 1 },
        { color: "#8080ff", opacity: 1 },
      ]);
    });
  });

  it("leaves the other paint and its animation alone", () => {
    const doc = withTrack(scene(), "a", other, [{ id: "o", offset: 0.5, value: "#00ff00" }]);
    const before = shape(doc, "a").style[other];
    const after = setPaintKind(doc, ["a"], prop, "radial");
    expect(shape(after, "a").style[other]).toBe(before);
    expect(getTrack(shape(after, "a").animation, other)?.keyframes).toHaveLength(1);
  });

  describe("setting a color", () => {
    it("sets solid paints and leaves gradients and their keyframes alone", () => {
      // "b" gets a gradient with a keyframe of per-stop values.
      let doc = setPaintKind(scene(), ["b"], prop, "linear");
      doc = withTrack(doc, "b", prop, [
        { id: "g", offset: 0.5, value: stopPaints(gradientOf(doc, "b")) },
      ]);
      const after = setPaintColor(doc, ["a", "b"], prop, "#123456");
      expect(shape(after, "a").style[prop]).toBe("#123456");
      expect(gradientOf(after, "b")).toEqual(gradientOf(doc, "b"));
      expectValid(after);
    });
  });

  it("a stop moved on one gradient keeps another, shorter one's keyframes valid", () => {
    // "a" has three stops, "b" two, both animated; the move is made on "a".
    let doc = setPaintKind(scene(), ["a", "b"], prop, "linear");
    const three = addStop(gradientOf(doc, "a"), 0.5)!.gradient;
    doc = setGradient(doc, ["a"], prop, three, null);
    for (const id of ["a", "b"]) {
      doc = withTrack(doc, id, prop, [
        { id: `k${id}`, offset: 0.5, value: stopPaints(gradientOf(doc, id)) },
      ]);
    }
    const move = moveStop(gradientOf(doc, "a"), 2, 0.1);
    expectValid(setGradient(doc, ["a", "b"], prop, move.gradient, move.remap));
  });
});
