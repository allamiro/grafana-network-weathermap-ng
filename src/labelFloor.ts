// A minimum on-screen size for node and link labels (#545).
//
// The map is an SVG fitted to the panel, so its labels are drawn at their
// font size times the map's scale on screen. A 600 x 600 map in a default
// 12 x 8 panel is drawn at about 0.4, its 10 px node labels at 4 px (#720).
// With Minimum Label Size set, a label that the scale would draw smaller than
// that may be drawn in a larger font, in map units, up to the one that draws
// it that size on screen (the floor, here); its pill and its node's box grow
// with it. How far each grows, without covering anything, is labelGrowth's.
// A label the scale already draws at that size or larger is left exactly as
// it is.
//
// Saved maps without the setting (every map saved before 1.8.3) have no
// floor: they render as they always have. New maps save
// NEW_MAP_MIN_LABEL_SIZE (forms/WeathermapBuilder.tsx).

/** What a new map saves as settings.fontSizing.minOnScreen. */
export const NEW_MAP_MIN_LABEL_SIZE = 9;

/** The editor's range for the setting, in screen pixels. 0 is off. */
export const MIN_LABEL_SIZE_MAX = 16;

/**
 * The saved setting as a floor in screen pixels: 0 (off) when absent, not a
 * finite number or not above 0, as a hand-edited map may hold. A value above
 * the editor's range is kept to it.
 */
export const minLabelSize = (setting: unknown): number =>
  typeof setting === 'number' && Number.isFinite(setting) && setting > 0 ? Math.min(setting, MIN_LABEL_SIZE_MAX) : 0;

/**
 * Screen pixels (CSS pixels of the panel) per map unit: the map's Viewbox,
 * zoomed by `zoom`, fitted whole into the panel's map area, as the svg's
 * default preserveAspectRatio draws it. 0 when any size is not positive.
 */
export const mapScale = (
  view: { width: number; height: number },
  zoom: number,
  panel: { width: number; height: number }
): number => {
  const w = view.width * zoom;
  const h = view.height * zoom;
  if (!(w > 0 && h > 0 && panel.width > 0 && panel.height > 0)) {
    return 0;
  }
  const scale = Math.min(panel.width / w, panel.height / h);
  return Number.isFinite(scale) ? scale : 0;
};

/**
 * The floor is worked out in steps of this many map units, rounded up, so a
 * panel being resized or a map being zoomed changes it only every few
 * percent, not on every pixel. Rounded up, a label at the floor is never
 * drawn below the minimum.
 */
export const FLOOR_STEP = 0.25;

/**
 * The smallest font, in map units, a label is drawn in at `scale`: the one
 * drawn `minPx` screen pixels high, rounded up to FLOOR_STEP. 0 (no floor)
 * when the floor is off or the scale is not known.
 */
export const labelFloor = (minPx: number, scale: number): number => {
  if (!(minPx > 0) || !(scale > 0) || !Number.isFinite(scale)) {
    return 0;
  }
  // The small allowance keeps a quotient that lands on a step, give or take
  // the division's rounding error, on that step.
  return Math.ceil(minPx / scale / FLOOR_STEP - 1e-9) * FLOOR_STEP;
};

/**
 * A label's font size as drawn: its own size, or the floor when that is
 * larger. A size that is not a number is left as it is, for the code that
 * draws it to handle as it always has.
 */
export const flooredFont = (font: number, floor: number): number =>
  floor > 0 && typeof font === 'number' && floor > font ? floor : font;
