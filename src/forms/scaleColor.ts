// Colors for a new color scale value (#722), worked out in OKLab, where equal
// steps look equal: a blend of two neighbours sits between them in hue and in
// lightness, so a scale that runs from cool to hot still does.

export interface Oklab {
  L: number;
  a: number;
  b: number;
  alpha: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// sRGB channel (0..1) to linear light and back.
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** A #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() or rgba() color as 0..1 channels. */
export const parseColor = (color: string): { r: number; g: number; b: number; alpha: number } | undefined => {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((ch) => ch + ch).join('') : hex;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
    return { r: at(0), g: at(2), b: at(4), alpha: full.length === 8 ? at(6) : 1 };
  }
  const fn = /^rgba?\(\s*([^)]*)\)$/i.exec(c)?.[1];
  if (fn) {
    const parts = fn.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) {
      return undefined;
    }
    const channel = (p: string) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255);
    const alpha =
      parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    const rgb = parts.slice(0, 3).map(channel);
    if ([...rgb, alpha].some((v) => !Number.isFinite(v))) {
      return undefined;
    }
    return { r: clamp01(rgb[0]), g: clamp01(rgb[1]), b: clamp01(rgb[2]), alpha: clamp01(alpha) };
  }
  return undefined;
};

/** A color in OKLab (Björn Ottosson's), or undefined when it can't be read. */
export const toOklab = (color: string): Oklab | undefined => {
  const rgb = parseColor(color);
  if (!rgb) {
    return undefined;
  }
  const [r, g, b] = [rgb.r, rgb.g, rgb.b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    alpha: rgb.alpha,
  };
};

/** An OKLab color as #RRGGBB, or #RRGGBBAA when it is not opaque. */
export const fromOklab = ({ L, a, b, alpha }: Oklab): string => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => clamp01(fromLinear(clamp01(v))));
  const hex = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${rgb.map(hex).join('')}${alpha < 1 ? hex(alpha) : ''}`;
};

/** The color `t` of the way from `from` to `to` (0..1), blended in OKLab. */
export const mixOklab = (from: Oklab, to: Oklab, t: number): Oklab => ({
  L: from.L + (to.L - from.L) * t,
  a: from.a + (to.a - from.a) * t,
  b: from.b + (to.b - from.b) * t,
  alpha: from.alpha + (to.alpha - from.alpha) * t,
});

/** The same color, `by` lighter in OKLab lightness (darker when negative). */
export const shiftLightness = (color: Oklab, by: number): Oklab => ({ ...color, L: clamp01(color.L + by) });

/** Two colors that draw the same, as #RRGGBB(AA). */
export const sameColor = (x: string, y: string) => {
  const [a, b] = [toOklab(x), toOklab(y)];
  return a !== undefined && b !== undefined
    ? fromOklab(a) === fromOklab(b)
    : x.trim().toLowerCase() === y.trim().toLowerCase();
};
