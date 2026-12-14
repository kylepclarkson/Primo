import { describe, expect, it } from "vitest";
import { matricesClose } from "../geometry/matrix";
import { boundsIn, worldMatrix } from "../model/selectors";
import { updateNode } from "../model/tree";
import type { PrimoDocument } from "../model/types";
import type { Track } from "./types";
import { emptyDoc, withGroup, withShape } from "../testing";
import { posedBounds, posedWorldMatrix } from "./pose";

/** Give a node tracks that hold one value from start to end (1 s, linear). */
function animate(doc: PrimoDocument, id: string, tracks: Track[]): PrimoDocument {
  const timing = { ...doc.nodes[id].animation.timing, duration: 1000, delay: 0 };
  return updateNode(doc, id, { animation: { timing, tracks } });
}
const hold = (prop: Track["prop"], value: Track["keyframes"][number]["value"]): Track => ({
  prop,
  keyframes: [
    { id: `${prop}0`, offset: 0, value },
    { id: `${prop}1`, offset: 1, value },
  ],
});

describe("posed bounds", () => {
  it("are the resting bounds when nothing is animated", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 30, rotation: 20, scaleX: 2 } });
    doc = withShape(doc, "s", { parent: "g", transform: { x: 5, y: 7, rotation: 10 } });
    expect(matricesClose(posedWorldMatrix(doc, "s", 500), worldMatrix(doc, "s"))).toBe(true);
    expect(posedBounds(doc, "g", 500)).toEqual(boundsIn(doc, "g"));
  });

  it("add a translate in the parent's space, with groups above posed too", () => {
    let doc = withGroup(emptyDoc(), "g", { transform: { x: 100, y: 0 } });
    doc = withShape(doc, "s", { parent: "g", transform: { x: 10, y: 10 } });
    doc = animate(doc, "s", [hold("translate", { x: 50, y: 0 })]);
    doc = animate(doc, "g", [hold("translate", { x: 0, y: 200 })]);
    const rest = boundsIn(doc, "s")!;
    const posed = posedBounds(doc, "s", 500)!;
    expect(posed.x - rest.x).toBeCloseTo(50);
    expect(posed.y - rest.y).toBeCloseTo(200);
    expect(posed.width).toBeCloseTo(rest.width);
  });

  it("rotate and scale about the center, on top of the resting pose", () => {
    let doc = withShape(emptyDoc(), "s", { transform: { x: 40, y: 40, rotation: 30 } });
    doc = animate(doc, "s", [hold("rotate", 60), hold("scale", { x: 2, y: 2 })]);
    const rest = boundsIn(doc, "s")!;
    const posed = posedBounds(doc, "s", 500)!;
    // Center kept; a 90° turn and twice the size.
    expect(posed.x + posed.width / 2).toBeCloseTo(rest.x + rest.width / 2);
    expect(posed.y + posed.height / 2).toBeCloseTo(rest.y + rest.height / 2);
    const turned = withShape(emptyDoc(), "t", { transform: { x: 40, y: 40, rotation: 90 } });
    const t = boundsIn(turned, "t")!;
    expect(posed.width).toBeCloseTo(t.width * 2);
    expect(posed.height).toBeCloseTo(t.height * 2);
  });
});
