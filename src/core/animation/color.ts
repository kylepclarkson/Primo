/**
 * Color blending for keyframe sampling, matching how browsers animate
 * `fill` and `stroke` between legacy CSS colors: in sRGB, with premultiplied
 * alpha. Colors the editor can't resolve (`none`, `currentcolor`, unknown
 * names) can't be blended; like the browser, they switch half-way.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

// The CSS named colors, as name:rrggbb.
const NAMED = Object.fromEntries(
  (
    "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc " +
    "bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a " +
    "burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 " +
    "cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b " +
    "darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 " +
    "darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc " +
    "darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f " +
    "darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff " +
    "dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 " +
    "forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 " +
    "goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 " +
    "hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa " +
    "lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 " +
    "lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 " +
    "lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa " +
    "lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 " +
    "lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 " +
    "mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db " +
    "mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a " +
    "mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa " +
    "mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 " +
    "olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa " +
    "palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 " +
    "peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 " +
    "rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 " +
    "salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 " +
    "skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa " +
    "springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 " +
    "turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 " +
    "yellowgreen:9acd32"
  )
    .split(" ")
    .map((pair) => pair.split(":") as [string, string]),
);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function fromHex(hex: string): Rgba | null {
  const h = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

/** A number, or a percentage of `full`. */
function channel(text: string, full: number): number {
  return text.endsWith("%") ? (parseFloat(text) / 100) * full : parseFloat(text);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  // CSS Color 4's hsl-to-rgb.
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** Parse a color the export accepts into sRGB 0–255 channels, or null if it can't be resolved. */
export function parseColor(text: string): Rgba | null {
  const value = text.trim().toLowerCase();
  if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (value.startsWith("#")) return fromHex(value.slice(1));
  if (value in NAMED) return fromHex(NAMED[value]);
  const fn = /^(rgba?|hsla?)\((.*)\)$/.exec(value);
  if (!fn) return null;
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const alpha = parts[3] === undefined ? 1 : clamp(channel(parts[3], 1), 0, 1);
  let rgb: [number, number, number];
  if (fn[1].startsWith("rgb")) {
    rgb = [0, 1, 2].map((i) => clamp(channel(parts[i], 255), 0, 255)) as [number, number, number];
  } else {
    const hue = ((parseFloat(parts[0]) % 360) + 360) % 360;
    rgb = hslToRgb(
      hue,
      clamp(parseFloat(parts[1]) / 100, 0, 1),
      clamp(parseFloat(parts[2]) / 100, 0, 1),
    );
  }
  if ([...rgb, alpha].some((n) => !Number.isFinite(n))) return null;
  return { r: rgb[0], g: rgb[1], b: rgb[2], a: alpha };
}

const hex2 = (n: number) =>
  Math.round(clamp(n, 0, 255))
    .toString(16)
    .padStart(2, "0");

/** A color as `#rrggbb`, or `rgba(r, g, b, a)` if it isn't opaque. */
export function formatColor({ r, g, b, a }: Rgba): string {
  if (a >= 1) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  const c = (n: number) => Math.round(clamp(n, 0, 255));
  return `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${Math.round(a * 1000) / 1000})`;
}

/**
 * The color `t` of the way from `a` to `b` (t may overshoot with a bouncy
 * easing; channels are clamped). Unresolvable colors switch at t = 0.5.
 */
export function mixColors(a: string, b: string, t: number): string {
  const from = parseColor(a);
  const to = parseColor(b);
  if (!from || !to) return t < 0.5 ? a : b;
  const alpha = from.a + (to.a - from.a) * t;
  if (alpha <= 0) return "rgba(0, 0, 0, 0)";
  // Premultiplied: a transparent end doesn't drag the color toward black.
  const mix = (x: number, y: number) => (x * from.a + (y * to.a - x * from.a) * t) / alpha;
  return formatColor({
    r: mix(from.r, to.r),
    g: mix(from.g, to.g),
    b: mix(from.b, to.b),
    a: clamp(alpha, 0, 1),
  });
}
