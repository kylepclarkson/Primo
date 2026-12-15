import { z } from "zod";
import { centeredRect } from "../geometry/bbox";
import { round3 } from "../geometry/num";
import type { Vec2 } from "../geometry/vec";
import { defineShape } from "./types";

/** The fonts text can use: generic families, which every viewer has. Stored in project files. */
export const FONT_FAMILIES = ["sans-serif", "serif", "monospace", "system-ui"] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];

/** The `font-family` value for each family. */
export const FONT_STACKS: Readonly<Record<FontFamily, string>> = {
  "sans-serif": "sans-serif",
  serif: "serif",
  monospace: "monospace",
  "system-ui": "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
};

export const FONT_WEIGHTS = ["normal", "bold"] as const;
export type FontWeight = (typeof FONT_WEIGHTS)[number];

/** Which end of the text stays put when it changes (SVG's `text-anchor`). */
export const TEXT_ANCHORS = ["start", "middle", "end"] as const;
export type TextAnchor = (typeof TEXT_ANCHORS)[number];

/** Longest text content, in characters. */
export const TEXT_MAX = 500;
export const FONT_SIZE_MAX = 10000;

/** Smallest font size a drag makes; a flatter drag sizes the text by its width, or not at all. */
const MIN_DRAG_SIZE = 8;

/**
 * One line of text, centered on (0,0). `width`, `ascent` and `descent` are
 * its size as measured when it was last edited (see `TextMetrics`). They're
 * stored, not measured each time it's drawn, so the anchored end and the
 * baseline stay where they were put in any browser and in exports made
 * without one, even where the fonts measure differently.
 */
export interface TextGeometry extends TextMetrics {
  content: string;
  fontSize: number;
  fontFamily: FontFamily;
  fontWeight: FontWeight;
  anchor: TextAnchor;
}

/** What a text's size depends on. */
export type TextFont = Pick<TextGeometry, "content" | "fontFamily" | "fontWeight" | "fontSize">;

/**
 * The size of a line of text: its width, and the font's ascent (baseline to
 * top) and descent (baseline to bottom), as a browser's `getBBox` gives
 * them. Not quite proportional to the font size: a browser rounds the
 * ascent and descent at the size it draws.
 */
export interface TextMetrics {
  width: number;
  ascent: number;
  descent: number;
}

export type TextMeasurer = (font: TextFont) => TextMetrics;

/** Average character width at font size 1, for the estimate. */
const CHAR_WIDTH: Readonly<Record<FontFamily, number>> = {
  "sans-serif": 0.55,
  serif: 0.5,
  monospace: 0.6,
  "system-ui": 0.55,
};

/**
 * SVG collapses runs of XML whitespace (space, tab, line breaks) and drops
 * them at the ends. Other spaces, such as a non-breaking one, are kept.
 */
export const collapseSpaces = (content: string): string =>
  content.replace(/[ \t\r\n]+/g, " ").replace(/^ | $/g, "");

/** Characters XML can't hold (so an exported SVG wouldn't load), including unpaired surrogates. */
const XML_INVALID =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * A rough size from the number of characters, used where there's no browser
 * to measure with (tests, the server render, exports run in Node).
 */
export const estimateText: TextMeasurer = ({ content, fontFamily, fontWeight, fontSize }) => ({
  width:
    [...collapseSpaces(content)].length *
    CHAR_WIDTH[fontFamily] *
    (fontWeight === "bold" ? 1.1 : 1) *
    fontSize,
  ascent: 0.9 * fontSize,
  descent: 0.22 * fontSize,
});

let measurer: TextMeasurer = estimateText;

/**
 * Measure text with `m` from now on (the editor measures with the browser),
 * or with the estimate again for null. Text already placed keeps its stored
 * size until it's next edited.
 */
export function setTextMeasurer(m: TextMeasurer | null): void {
  measurer = m ?? estimateText;
}

/** `g` with its size measured now. */
export function measureText<G extends TextFont>(g: G): G & TextMetrics {
  const { width, ascent, descent } = measurer(g);
  return { ...g, width, ascent, descent };
}

/** Where the anchor and the baseline are, in the shape's centered frame. */
function anchorPoint(g: TextGeometry): Vec2 {
  const { width, ascent, descent } = g;
  const x = g.anchor === "start" ? -width / 2 : g.anchor === "end" ? width / 2 : 0;
  return { x, y: ascent - (ascent + descent) / 2 };
}

/** Font size that fits `g`'s text inside `width × height`, scaling from its stored size. */
function fitFontSize(g: TextGeometry, width: number, height: number): number {
  const byHeight = height / (g.ascent + g.descent);
  return g.fontSize * (g.width > 0 ? Math.min(width / g.width, byHeight) : byHeight);
}

/** Text a drag of `width × height` makes: fitting the box, or as wide as a flat drag. */
function dragged(width: number, height: number): TextGeometry {
  const placed = defaultText();
  let size = fitFontSize(placed, width, height);
  if (size < MIN_DRAG_SIZE && placed.width > 0) size = (placed.fontSize * width) / placed.width;
  if (size < MIN_DRAG_SIZE) return placed;
  return measureText({ ...placed, fontSize: Math.min(size, FONT_SIZE_MAX) });
}

const defaultText = (): TextGeometry =>
  measureText({
    content: "Text",
    fontFamily: "sans-serif",
    fontWeight: "normal",
    fontSize: 32,
    anchor: "middle",
  });

const metric = () => z.number().finite().nonnegative();

const option = <T extends string>(value: T, label: string) => ({ value, label });

export const text = defineShape<TextGeometry>({
  type: "text",
  label: "Text",
  icon: "M5 5h14v3h-2V7h-4v10h2v2H9v-2h2V7H7v1H5z",
  schema: z.strictObject({
    content: z
      .string()
      .max(TEXT_MAX)
      .refine((s) => collapseSpaces(s) !== "", { message: "must not be empty" })
      .refine((s) => !/[\n\r]/.test(s), { message: "must be one line" })
      .refine((s) => !XML_INVALID.test(s), { message: "has characters SVG can't hold" }),
    fontSize: z.number().finite().positive().max(FONT_SIZE_MAX),
    fontFamily: z.enum(FONT_FAMILIES),
    fontWeight: z.enum(FONT_WEIGHTS),
    anchor: z.enum(TEXT_ANCHORS),
    width: metric(),
    ascent: metric(),
    descent: metric(),
  }),
  tools: [{ id: "text", label: "Text", shortcut: "t" }],
  // Resizing scales the font, so the text keeps its proportions.
  fixedAspect: true,
  example: defaultText,
  // A drag sets the size of the text, to fit the box.
  fromDrag: (dx, dy) => dragged(Math.abs(dx), Math.abs(dy)),
  bounds: (g) => centeredRect(g.width, g.ascent + g.descent),
  resize: (g, width, height) => measureText({ ...g, fontSize: fitFontSize(g, width, height) }),
  refresh: measureText,
  toElement: (g) => {
    const { x, y } = anchorPoint(g);
    const attrs: Record<string, string | number> = {
      x: round3(x),
      y: round3(y),
      "font-family": FONT_STACKS[g.fontFamily],
      "font-size": round3(g.fontSize),
    };
    if (g.fontWeight !== "normal") attrs["font-weight"] = g.fontWeight;
    if (g.anchor !== "start") attrs["text-anchor"] = g.anchor;
    return { tag: "text", attrs, text: g.content };
  },
  // Dashes drawn along each glyph's outline don't read as writing.
  supportsDraw: false,
  defaultStyle: () => ({ stroke: "none" }),
  sizeFields: false,
  hitBounds: true,
  params: [
    { kind: "text", key: "content", label: "Text", maxLength: TEXT_MAX },
    { key: "fontSize", label: "Font size", min: 1, max: FONT_SIZE_MAX, step: 1 },
    {
      kind: "choice",
      key: "fontFamily",
      label: "Font",
      options: [
        option("sans-serif", "Sans serif"),
        option("serif", "Serif"),
        option("monospace", "Monospace"),
        option("system-ui", "System UI"),
      ],
    },
    {
      kind: "choice",
      key: "fontWeight",
      label: "Weight",
      options: [option("normal", "Normal"), option("bold", "Bold")],
    },
    {
      kind: "choice",
      key: "anchor",
      label: "Anchor",
      options: [option("start", "Start"), option("middle", "Middle"), option("end", "End")],
    },
  ],
  // The anchor and the baseline stay where they were (both geometries are measured).
  editShift: (before, after) => {
    const a = anchorPoint(before);
    const b = anchorPoint({ ...after, anchor: before.anchor });
    return { x: a.x - b.x, y: a.y - b.y };
  },
  textParam: "content",
});
