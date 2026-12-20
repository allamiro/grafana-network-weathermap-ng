// Missing data shows as (#568): how a reading that isn't there is drawn.
//
// A reading is missing when the query behind it failed, when it returned no
// series for the binding, or when the bound series has no real (finite)
// sample for the moment shown. The panel option picks what that looks like:
// Unknown (a third state, neither up nor down), Down (the behaviour of maps
// saved before the option) or Lowest threshold. A link or node can override it.
//
// Nothing here reads the saved map's other settings or the data's values, so
// the rule is the same for nodes (utils.nodeStatus), links (the panel's
// generateDrawnLink), the accessible names and the status legend.
import { colorManipulator, DataFrame, DataQueryError, GrafanaTheme2 } from '@grafana/data';
import { MissingDataMode } from './types';
import { normalizeColor } from './cssColor';

export const MISSING_DATA_MODES: Array<{ label: string; value: MissingDataMode; description: string }> = [
  {
    label: 'Unknown',
    value: 'unknown',
    description: 'Grey and short-dashed, "no data" on links and "?" on nodes: neither up nor down',
  },
  {
    label: 'Down',
    value: 'down',
    description: 'A missing status reads DOWN, and a missing value takes the color scale (maps saved before 1.8.0)',
  },
  {
    label: 'Lowest threshold',
    value: 'lowestThreshold',
    description: "A missing value takes the lowest threshold's color, and a missing status reads up",
  },
];

// Saved options are hand-editable: anything other than a known choice means
// "not set".
export const isMissingDataMode = (value: unknown): value is MissingDataMode =>
  MISSING_DATA_MODES.some((m) => m.value === value);

export const missingDataLabel = (mode: MissingDataMode): string =>
  (MISSING_DATA_MODES.find((m) => m.value === mode) ?? MISSING_DATA_MODES[1]).label;

/**
 * The panel's choice. Absent (every map saved before the option) is Down, so
 * those maps render exactly as they always have and nothing is written back.
 */
export const panelMissingData = (setting: unknown): MissingDataMode => (isMissingDataMode(setting) ? setting : 'down');

/**
 * What the panel draws a missing reading as, given whether its queries
 * returned nothing at all (#722). On a map saved before the option, a query
 * that failed, came back empty or with empty frames said nothing about the
 * network, yet every link was drawn down: then a missing reading is Unknown.
 * Whenever data comes back, nulls and text included, and on a map that chose
 * Down, it is Down, as it always was.
 */
export const drawnMissingData = (setting: unknown, returnedNothing: boolean): MissingDataMode =>
  isMissingDataMode(setting) ? setting : returnedNothing ? 'unknown' : 'down';

/**
 * Whether a query response holds no data at all (#722): no frame, or only
 * frames with no field or no row, as a failed query, an empty response or an
 * empty frame leaves. A frame with rows holds data, whatever their values.
 */
export const returnedNothing = (series: ReadonlyArray<{ length: number; fields: readonly unknown[] }>): boolean =>
  !series.some((frame) => frame.length > 0 && frame.fields.length > 0);

// The choices of a link's or node's own Missing Data Shows As: "Panel
// default" (no saved field), named after what it resolves to, or a choice.
// Given the panel's saved setting: on a map saved before the option, Panel
// default is Down only while the queries return data (drawnMissingData), and
// says so.
export const MISSING_DATA_PANEL_DEFAULT = 'panel-default';
export const missingDataOverrideOptions = (
  setting: unknown
): Array<{ label: string; value: string; description: string }> => [
  {
    label: `Panel default (${missingDataLabel(panelMissingData(setting))})`,
    value: MISSING_DATA_PANEL_DEFAULT,
    description: isMissingDataMode(setting)
      ? 'Follow Panel Options → Missing Data Shows As'
      : 'Follow Panel Options → Missing Data Shows As: Down, or Unknown when the queries return no data',
  },
  ...MISSING_DATA_MODES,
];

/** A link's or node's own choice when it has one, else the panel's. */
export const resolveMissingData = (override: unknown, panel: MissingDataMode): MissingDataMode =>
  isMissingDataMode(override) ? override : panel;

/**
 * The queries whose request failed, by refId: the panel data's errors, and
 * the older single `error`. An error without a refId names no query, so it
 * marks no frame; a failed query usually returns no frames anyway.
 */
export const failedRefIds = (data: { error?: DataQueryError; errors?: DataQueryError[] }): Set<string> => {
  const ids = new Set<string>();
  [data.error, ...(Array.isArray(data.errors) ? data.errors : [])].forEach((e) => {
    if (e && typeof e.refId === 'string' && e.refId !== '') {
      ids.add(e.refId);
    }
  });
  return ids;
};

/**
 * Whether a frame came from a failed query: its refId failed, or the data
 * source attached an error notice to it. Such a frame can still carry samples
 * (partial results, a cached response), but they aren't a reading of now.
 */
export const isFailedFrame = (frame: DataFrame, failed: ReadonlySet<string>): boolean =>
  (typeof frame.refId === 'string' && failed.has(frame.refId)) ||
  Boolean(frame.meta?.notices?.some((n) => n?.severity === 'error'));

/** What node status needs besides the node and the data (#568). */
export interface StatusOptions {
  /** The panel's Missing data shows as. A node's own choice wins. */
  missingData: MissingDataMode;
  /** refIds whose query failed (failedRefIds). */
  failedRefIds: ReadonlySet<string>;
}

export const DOWN_DASH = '8 4';
// Shorter than DOWN's, so the two can't be mistaken for each other even where
// the colors are hard to tell apart.
export const UNKNOWN_DASH = '4 4';
export const UNKNOWN_TEXT = 'no data';

// WCAG's minimum for graphical objects: an unknown line must read against
// the map behind it.
export const UNKNOWN_MIN_CONTRAST = 3;

const UNKNOWN_COLOR_CACHE = new Map<string, string>();

// Grafana's disabled-text colors in its light and dark themes.
const LIGHT_MAP_GREY = 'rgba(36, 41, 46, 0.64)';
const DARK_MAP_GREY = 'rgba(204, 204, 220, 0.6)';

type Rgba = [number, number, number, number];

// A CSS color as RGBA, as Grafana's color helpers read it, or null when they
// can't (a named color, space-separated rgb(), `color(...)`).
const toRgba = (color: string | undefined): Rgba | null => {
  if (!color) {
    return null;
  }
  try {
    let c = colorManipulator.decomposeColor(color.trim());
    if (c.type.startsWith('hsl')) {
      c = colorManipulator.decomposeColor(colorManipulator.hslToRgb(color.trim()));
    }
    const [r, g, b, a = 1] = c.values;
    if (!c.type.startsWith('rgb') || ![r, g, b, a].every((v) => Number.isFinite(v))) {
      return null;
    }
    return [r, g, b, a];
  } catch (e) {
    return null;
  }
};

// `fg` drawn over an opaque `bg`, as one opaque color.
const over = (fg: Rgba, bg: Rgba): Rgba => [
  Math.round(bg[0] + (fg[0] - bg[0]) * fg[3]),
  Math.round(bg[1] + (fg[1] - bg[1]) * fg[3]),
  Math.round(bg[2] + (fg[2] - bg[2]) * fg[3]),
  1,
];

const rgb = (c: Rgba) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

/**
 * The map's background as one opaque color: the color part of an
 * "image|color|url" background, laid over the theme's panel color when it is
 * see-through. A color Grafana's helpers can't read (a named color such as
 * `gray`, space-separated rgb(), `transparent`) is read as the browser draws
 * it, through normalizeColor, as the saved-background contrast helpers do
 * (#574). Only a background that is no color at all is taken as the panel
 * color.
 */
const mapBackgroundRgba = (raw: string | undefined, theme: GrafanaTheme2): Rgba => {
  const panel = toRgba(theme.colors.background.primary) ?? [0, 0, 0, 1];
  const opaquePanel = over(panel, [255, 255, 255, 1]);
  const value = raw?.startsWith('image') ? raw.split('|', 3)[1] : raw;
  const bg = toRgba(value) ?? toRgba(normalizeColor(value));
  return bg ? over(bg, opaquePanel) : opaquePanel;
};

/**
 * The map's background as one opaque color: its own color over the panel's,
 * or the panel's where the map has none (transparent, an image). What a
 * degraded link's outline is set off from its line with (#557).
 */
export const mapBackgroundColor = (theme: GrafanaTheme2, mapBackground: string | undefined): string =>
  rgb(mapBackgroundRgba(mapBackground, theme));

/**
 * A fill as it shows on the map, as one opaque color: its own color, laid
 * over the map's background (mapBackgroundColor) where it is see-through.
 * Null for a fill that is no color at all or fully transparent, where the map
 * shows through. What an icon drawn inside a node's box sits on (#722).
 */
export const fillOnMapColor = (
  theme: GrafanaTheme2,
  fill: string | undefined,
  mapBackground: string | undefined
): string | null => {
  const c = toRgba(fill) ?? toRgba(normalizeColor(fill));
  return c && c[3] > 0 ? rgb(over(c, mapBackgroundRgba(mapBackground, theme))) : null;
};

/**
 * The grey unknown links, nodes and the legend row are drawn in: the theme's
 * disabled-text color over the map background. Where that doesn't reach 3:1
 * against the background (a dark map in the light theme, say), the disabled
 * grey of the theme that matches the background is tried, then the theme's
 * secondary text, then the background's own contrast text, so the line
 * always reads.
 */
export const unknownColor = (theme: GrafanaTheme2, mapBackground: string | undefined): string => {
  const key = `${theme.colors.text.disabled}|${theme.colors.text.secondary}|${theme.colors.background.primary}|${mapBackground}`;
  const cached = UNKNOWN_COLOR_CACHE.get(key);
  if (cached) {
    return cached;
  }
  const bg = mapBackgroundRgba(mapBackground, theme);
  // A map keeps its colors when the dashboard theme changes, so a dark map
  // can be shown in the light theme: then the other theme's grey is the one
  // that reads.
  const greyForBackground = colorManipulator.getLuminance(rgb(bg)) > 0.5 ? LIGHT_MAP_GREY : DARK_MAP_GREY;
  let picked = theme.colors.getContrastText(rgb(bg));
  for (const candidate of [theme.colors.text.disabled, greyForBackground, theme.colors.text.secondary]) {
    const fg = toRgba(candidate);
    if (fg && colorManipulator.getContrastRatio(rgb(over(fg, bg)), rgb(bg)) >= UNKNOWN_MIN_CONTRAST) {
      picked = rgb(over(fg, bg));
      break;
    }
  }
  UNKNOWN_COLOR_CACHE.set(key, picked);
  return picked;
};

/**
 * A sample that came back but is no reading (#568, #669): text that is no
 * status word, NaN or ±Infinity. The tooltip says what it is rather than "no
 * data". Long text is cut short.
 */
export const unrecognizedText = (sample: unknown): string => {
  if (typeof sample === 'string') {
    const text = sample.replace(/\s+/g, ' ').trim();
    return `unrecognized value "${text.length > 40 ? `${text.slice(0, 39)}…` : text}"`;
  }
  return `unrecognized value ${String(sample)}`;
};

/**
 * The status row of an unknown link's or node's tooltip: when the binding
 * last had a real sample, or that it had none in the range.
 * - `lastMs`: the last real sample at or before the moment shown, if any;
 * - `firstMs`: the first real sample after it (scrubbing to before a series
 *   starts), if any.
 */
export const noDataText = (
  lastMs: number | undefined,
  firstMs: number | undefined,
  format: (ms: number) => string
): string => {
  if (lastMs !== undefined) {
    return `No data since ${format(lastMs)}`;
  }
  if (firstMs !== undefined) {
    return `No data before ${format(firstMs)}`;
  }
  return 'No data in the selected range';
};
