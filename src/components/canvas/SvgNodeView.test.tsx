// @vitest-environment jsdom
/**
 * Preview = export: for every export fixture, the editor's React rendering
 * of the IR has the same elements, attributes and text as the exported SVG.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildIR, serializeSvg } from "@/core/export";
import { EXPORT_FIXTURES } from "@/core/export/fixtures";
import { updateNode } from "@/core/model/tree";
import { emptyDoc, withShape } from "@/core/testing";
import { reactPropName, SvgNodeView } from "./SvgNodeView";

interface Canonical {
  tag: string;
  attrs: [string, string][];
  text: string | null;
  children: Canonical[];
}

/** Element tree with attributes sorted, ignoring whitespace-only text. */
function canonical(el: Element): Canonical {
  const children = [...el.children].map(canonical);
  const ownText = [...el.childNodes]
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent)
    .join("")
    .trim();
  return {
    tag: el.tagName,
    attrs: [...el.attributes]
      .map((a): [string, string] => [a.name, a.value])
      .sort(([a], [b]) => a.localeCompare(b)),
    text: ownText || null,
    children,
  };
}

describe.each(EXPORT_FIXTURES.map((f) => [f.name, f] as const))("fixture %s", (_name, fixture) => {
  const ir = buildIR(fixture.doc());

  it("SvgNodeView renders the same markup as serializeSvg", () => {
    const exported = new DOMParser().parseFromString(serializeSvg(ir.svg), "image/svg+xml");
    const { container } = render(<SvgNodeView node={ir.svg} nodeIds={false} />);
    expect(canonical(container.firstElementChild!)).toEqual(canonical(exported.documentElement));
  });

  it("adds data-node-id to each node's own element", () => {
    const { container } = render(<SvgNodeView node={ir.svg} />);
    const ids = [...container.querySelectorAll("[data-node-id]")].map((el) =>
      el.getAttribute("data-node-id"),
    );
    const doc = fixture.doc();
    const visible = Object.values(doc.nodes).filter((n) => {
      for (
        let cur: typeof n | undefined = n;
        cur;
        cur = cur.parent ? doc.nodes[cur.parent] : undefined
      ) {
        if (!cur.visible) return false;
      }
      return true;
    });
    expect(ids.sort()).toEqual(visible.map((n) => n.id).sort());
  });
});

describe("number formatting", () => {
  it("matches export for values that need rounding", () => {
    const doc = updateNode(
      withShape(emptyDoc(), "a", { transform: { x: 100 / 3, y: 0.1 + 0.2, rotation: 1 / 7 } }),
      "a",
      {
        style: { strokeWidth: 1 / 3, opacity: 2 / 3 },
        geometry: { width: 100 / 3, height: 20, rx: 0 },
      },
    );
    const ir = buildIR(doc);
    const exported = new DOMParser().parseFromString(serializeSvg(ir.svg), "image/svg+xml");
    const { container } = render(<SvgNodeView node={ir.svg} nodeIds={false} />);
    expect(canonical(container.firstElementChild!)).toEqual(canonical(exported.documentElement));
    expect(container.innerHTML).toContain('stroke-width="0.333"');
  });
});

describe("reactPropName", () => {
  it.each([
    ["class", "className"],
    ["stroke-width", "strokeWidth"],
    ["stroke-dasharray", "strokeDasharray"],
    ["pathLength", "pathLength"],
    ["viewBox", "viewBox"],
    ["data-node-id", "data-node-id"],
    ["aria-label", "aria-label"],
  ])("%s → %s", (attr, prop) => expect(reactPropName(attr)).toBe(prop));
});
