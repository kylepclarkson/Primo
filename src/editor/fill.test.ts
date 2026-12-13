import { describe, expect, it } from "vitest";
import { nodeValueAt } from "@/core/animation/sample";
import { getTrack, setTrack } from "@/core/animation/tracks";
import { addStop, moveStop, removeStop, type Gradient } from "@/core/model/paint";
import { updateNode } from "@/core/model/tree";
import type { PrimoDocument, ShapeNode } from "@/core/model/types";
import { assertDocument } from "@/core/model/validate";
import { parseProject, serializeProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { fillKeyframesLostBy, setFillKind, setGradient } from "./fill";

const shape = (doc: PrimoDocument, id: string) => doc.nodes[id] as ShapeNode;
const gradientOf = (doc: PrimoDocument, id: string) => shape(doc, id).style.fill as Gradient;

/** Two rects; "a" has a solid fill animated by two keyframes. */
function scene(): PrimoDocument {
  let doc = withShape(withShape(emptyDoc(), "a"), "b");
  doc = updateNode(doc, "a", {
    animation: setTrack(shape(doc, "a").animation, {
      prop: "fill",
      keyframes: [
        { id: "k1", offset: 0, value: "#ff0000" },
        { id: "k2", offset: 1, value: "#0000ff" },
      ],
    }),
  });
  return doc;
}

/** Fully valid: it survives a save and load. */
const expectValid = (doc: PrimoDocument) => {
  assertDocument(doc);
  const loaded = parseProject(serializeProject(doc));
  expect(loaded.ok ? null : loaded.error).toBeNull();
};

describe("switching the fill type", () => {
  it("between solid and gradient removes the fill animation (and says how much first)", () => {
    const doc = scene();
    expect(fillKeyframesLostBy(doc, ["a", "b"], "linear")).toBe(2);
    expect(fillKeyframesLostBy(doc, ["a"], "solid")).toBe(0);
    const linear = setFillKind(doc, ["a", "b"], "linear");
    expect(gradientOf(linear, "a")).toMatchObject({ kind: "linear", stops: { length: 2 } });
    expect(gradientOf(linear, "b").kind).toBe("linear");
    expect(getTrack(shape(linear, "a").animation, "fill")).toBeUndefined();
    expectValid(linear);
  });

  it("between linear and radial keeps it", () => {
    let doc = setFillKind(scene(), ["a"], "linear");
    doc = updateNode(doc, "a", {
      animation: setTrack(shape(doc, "a").animation, {
        prop: "fill",
        keyframes: [
          {
            id: "k",
            offset: 0.5,
            value: [
              { color: "#fff", opacity: 0 },
              { color: "#000", opacity: 1 },
            ],
          },
        ],
      }),
    });
    expect(fillKeyframesLostBy(doc, ["a"], "radial")).toBe(0);
    const radial = setFillKind(doc, ["a"], "radial");
    expect(gradientOf(radial, "a").kind).toBe("radial");
    expect(getTrack(shape(radial, "a").animation, "fill")?.keyframes).toHaveLength(1);
    expectValid(radial);
    // Back to solid: the first stop's color, and no fill animation.
    const solid = setFillKind(radial, ["a"], "solid");
    expect(shape(solid, "a").style.fill).toBe(gradientOf(doc, "a").stops[0].color);
    expect(fillKeyframesLostBy(radial, ["a"], "solid")).toBe(1);
    expect(getTrack(shape(solid, "a").animation, "fill")).toBeUndefined();
  });

  it("leaves groups and shapes already of that kind alone", () => {
    const doc = scene();
    expect(setFillKind(doc, ["a", "b"], "solid")).toBe(doc);
  });
});

describe("editing a gradient", () => {
  /** "a" with a linear gradient (black → white) and a fill keyframe for it. */
  function animated(): PrimoDocument {
    let doc = setFillKind(scene(), ["a"], "linear");
    const g: Gradient = {
      kind: "linear",
      angle: 0,
      stops: [
        { offset: 0, color: "#000000", opacity: 1 },
        { offset: 1, color: "#ffffff", opacity: 1 },
      ],
      spread: "pad",
    };
    doc = setGradient(doc, ["a"], g, null);
    return updateNode(doc, "a", {
      animation: setTrack(shape(doc, "a").animation, {
        prop: "fill",
        keyframes: [
          {
            id: "k",
            offset: 1,
            value: [
              { color: "#ff0000", opacity: 1 },
              { color: "#0000ff", opacity: 1 },
            ],
          },
        ],
      }),
    });
  }
  const keyframeValue = (doc: PrimoDocument) =>
    getTrack(shape(doc, "a").animation, "fill")!.keyframes[0].value;

  it("adding, moving and removing stops keeps each keyframe's values with their stops", () => {
    let doc = animated();
    const add = addStop(gradientOf(doc, "a"), 0.5)!;
    doc = setGradient(doc, ["a"], add.gradient, add.remap);
    expect(keyframeValue(doc)).toEqual([
      { color: "#ff0000", opacity: 1 },
      { color: "#800080", opacity: 1 },
      { color: "#0000ff", opacity: 1 },
    ]);
    expectValid(doc);

    const move = moveStop(gradientOf(doc, "a"), 0, 0.75);
    doc = setGradient(doc, ["a"], move.gradient, move.remap);
    expect(keyframeValue(doc)).toEqual([
      { color: "#800080", opacity: 1 },
      { color: "#ff0000", opacity: 1 },
      { color: "#0000ff", opacity: 1 },
    ]);

    const remove = removeStop(gradientOf(doc, "a"), 2)!;
    doc = setGradient(doc, ["a"], remove.gradient, remove.remap);
    expect(keyframeValue(doc)).toEqual([
      { color: "#800080", opacity: 1 },
      { color: "#ff0000", opacity: 1 },
    ]);
    expectValid(doc);
  });

  it("applies to every selected shape with a gradient fill, and not to solid ones", () => {
    let doc = setFillKind(animated(), ["b"], "radial");
    const edit = addStop(gradientOf(doc, "a"), 0.25)!;
    doc = setGradient(doc, ["a", "b"], edit.gradient, edit.remap);
    doc = withShape(doc, "c");
    const after = setGradient(doc, ["b", "c"], gradientOf(doc, "a"), null);
    expect(gradientOf(after, "b")).toEqual(gradientOf(doc, "a"));
    expect(shape(after, "c").style.fill).toBe(shape(doc, "c").style.fill);
    expectValid(after);
  });

  it("a keyframe added at the playhead holds the stops' current colors", () => {
    const doc = animated();
    expect(nodeValueAt(shape(doc, "a"), "fill", 0)).toEqual([
      { color: "#000000", opacity: 1 },
      { color: "#ffffff", opacity: 1 },
    ]);
    // Halfway (ease-in-out is symmetric), each stop is halfway to its keyframe color.
    expect(nodeValueAt(shape(doc, "a"), "fill", 500)).toEqual([
      { color: "#800000", opacity: 1 },
      { color: "#8080ff", opacity: 1 },
    ]);
  });
});
