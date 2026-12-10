import { escapeXml, num } from "./format";
import type { SvgNode } from "./ir";

const formatValue = (v: string | number): string => (typeof v === "number" ? num(v) : v);

/**
 * SVG markup for an IR node, indented with 2 spaces. Attributes keep their
 * IR order; values and text are XML-escaped. `nodeId` is not serialized.
 */
export function serializeSvg(node: SvgNode, depth = 0): string {
  const pad = "  ".repeat(depth);
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(formatValue(v))}"`)
    .join("");
  if (node.text !== undefined)
    return `${pad}<${node.tag}${attrs}>${escapeXml(node.text)}</${node.tag}>`;
  if (node.children.length === 0) return `${pad}<${node.tag}${attrs}/>`;
  const inner = node.children.map((c) => serializeSvg(c, depth + 1)).join("\n");
  return `${pad}<${node.tag}${attrs}>\n${inner}\n${pad}</${node.tag}>`;
}
