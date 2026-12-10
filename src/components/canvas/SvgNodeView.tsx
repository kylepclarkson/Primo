import { createElement, type ReactNode } from "react";
import type { SvgNode } from "@/core/export/ir";
import { formatAttr } from "@/core/export/serialize-svg";

/** React's name for an SVG attribute: `class` → `className`, `stroke-width` → `strokeWidth`. */
export function reactPropName(attr: string): string {
  if (attr === "class") return "className";
  if (attr.startsWith("data-") || attr.startsWith("aria-")) return attr;
  return attr.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/**
 * Renders the export IR as React elements: the editor shows exactly what gets
 * exported (a test checks the markup matches `serializeSvg`). The only
 * addition is `data-node-id` on each node's element, for hit testing.
 */
export function SvgNodeView({
  node,
  nodeIds = true,
}: {
  node: SvgNode;
  /** Add `data-node-id` attributes (off for parity checks). */
  nodeIds?: boolean;
}): ReactNode {
  const props: Record<string, string> = {};
  for (const [name, value] of Object.entries(node.attrs)) {
    props[reactPropName(name)] = formatAttr(value);
  }
  if (nodeIds && node.nodeId) props["data-node-id"] = node.nodeId;
  const children =
    node.text !== undefined
      ? node.text
      : node.children.map((child, i) => (
          <SvgNodeView key={child.nodeId ?? i} node={child} nodeIds={nodeIds} />
        ));
  return createElement(node.tag, props, children);
}
