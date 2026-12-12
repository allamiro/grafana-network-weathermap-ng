// Link status states (#557): up, degraded or down, read from a link's Status
// Query through its own Status Mappings.
//
// A link without mappings reads as it always has: a value under 1 is down,
// anything else up. A reading that isn't there never reaches these helpers:
// Missing Data Shows As decides it first (#568).
import { colorManipulator } from '@grafana/data';
import { LinkRole, LinkStatusMapping, LinkStatusState } from './types';

export const LINK_STATUS_STATES: Array<{ label: string; value: LinkStatusState }> = [
  { label: 'Up', value: 'up' },
  { label: 'Degraded', value: 'degraded' },
  { label: 'Down', value: 'down' },
];

export const isLinkStatusState = (value: unknown): value is LinkStatusState =>
  LINK_STATUS_STATES.some((s) => s.value === value);

// The default outline color of a degraded link: Grafana's orange, apart from
// DOWN's red and Unknown's grey.
export const DEGRADED_COLOR = '#FF9830';

// A degraded link's badge glyph: like DOWN's ✕, a shape that says the state
// without its color.
export const DEGRADED_GLYPH = '!';

// How far apart two colors must be (CIE76 ΔE) for an outline or halo to read
// as a different color from the line it is drawn around. 30 keeps the default
// amber for the default scale's green, yellow and reds (44 or more) but not
// for its orange, on a dark map or, darkened to read on white, a light one
// (0 and 26).
export const MIN_LINE_DISTANCE = 30;
// WCAG 1.4.11: a graphical object against what is next to it.
export const MIN_GRAPHIC_CONTRAST = 3;

type Rgb = [number, number, number];

// A CSS color as RGB, or null for one Grafana's helpers can't read (a named
// color, url(#gradient)).
const rgbOf = (color: string | undefined): Rgb | null => {
  if (!color) {
    return null;
  }
  try {
    let c = colorManipulator.decomposeColor(color.trim());
    if (c.type.startsWith('hsl')) {
      c = colorManipulator.decomposeColor(colorManipulator.hslToRgb(color.trim()));
    }
    const [r, g, b] = c.values;
    return c.type.startsWith('rgb') && [r, g, b].every((v) => Number.isFinite(v)) ? [r, g, b] : null;
  } catch (e) {
    return null;
  }
};

// sRGB to CIELAB (D65).
const lab = ([r, g, b]: Rgb): Rgb => {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const fy = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const fz = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

/** CIE76 ΔE between two colors; Infinity when either can't be read. */
export const colorDistance = (a: string | undefined, b: string | undefined): number => {
  const A = rgbOf(a);
  const B = rgbOf(b);
  if (!A || !B) {
    return Infinity;
  }
  const [l1, a1, b1] = lab(A);
  const [l2, a2, b2] = lab(B);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

const contrast = (a: string, b: string): number => {
  try {
    return colorManipulator.getContrastRatio(a, b);
  } catch (e) {
    return Infinity;
  }
};

const isDark = (color: string): boolean => {
  try {
    return colorManipulator.getLuminance(color) < 0.5;
  } catch (e) {
    return true;
  }
};

/**
 * `color`, darkened on a light background or lightened on a dark one until it
 * has 3:1 against it, so it keeps its hue and still reads: the default amber
 * is 2:1 on white.
 */
export const readableOn = (color: string, background: string): string => {
  if (!rgbOf(color) || !rgbOf(background)) {
    return color;
  }
  const dark = isDark(background);
  let c = colorManipulator.asHexString(color);
  for (let i = 0; i < 10 && contrast(c, background) < MIN_GRAPHIC_CONTRAST; i++) {
    c = colorManipulator.asHexString(dark ? colorManipulator.lighten(c, 0.15) : colorManipulator.darken(c, 0.15));
  }
  return c;
};

/** Near-white on a dark map, near-black on a light one. */
export const mapContrastColor = (background: string): string => (isDark(background) ? '#F4F5F5' : '#111217');

/**
 * The color of a degraded link's outline (#557): its Degraded Color, made to
 * read against the map (readableOn), unless that is too close to the line it
 * goes around (an orange line at 60-80 % on the default scale): then the
 * map's contrast color, which reads against the map and differs from any
 * scale color. The ! badges carry the state either way.
 */
export const degradedOutlineColor = (degraded: string, lineColors: string[], background: string): string => {
  const c = readableOn(degraded, background);
  return lineColors.every((line) => colorDistance(c, line) >= MIN_LINE_DISTANCE) ? c : mapContrastColor(background);
};

/**
 * The halo of a backup carrying traffic (#557): its blue, unless the line is
 * blue too (a scale profile can be), then the map's contrast color.
 */
export const activeBackupHaloColor = (lineColors: string[], background: string): string =>
  lineColors.every((line) => colorDistance(ACTIVE_BACKUP_COLOR, line) >= MIN_LINE_DISTANCE)
    ? ACTIVE_BACKUP_COLOR
    : mapContrastColor(background);

/**
 * The mappings a link applies, lowest threshold first. Saved JSON is
 * hand-editable, so an entry without a finite threshold or a known state is
 * left out; a link left with none reads by the default rule.
 */
export const linkStatusMappings = (mappings: unknown): LinkStatusMapping[] =>
  Array.isArray(mappings)
    ? mappings
        .filter(
          (m): m is LinkStatusMapping =>
            Boolean(m) && typeof m.value === 'number' && Number.isFinite(m.value) && isLinkStatusState(m.state)
        )
        .sort((a, b) => a.value - b.value)
    : [];

/**
 * A status reading's state. With mappings, the highest one at or below the
 * reading wins and a reading below every one is down. Without, a value under
 * 1 is down, as before mappings existed.
 */
export const linkStatusState = (reading: number, mappings: LinkStatusMapping[]): LinkStatusState => {
  if (mappings.length === 0) {
    return reading < 1 ? 'down' : 'up';
  }
  let state: LinkStatusState = 'down';
  for (const m of mappings) {
    if (m.value <= reading) {
      state = m.state;
    }
  }
  return state;
};

export const linkStatusLabel = (state: LinkStatusState): string =>
  (LINK_STATUS_STATES.find((s) => s.value === state) ?? LINK_STATUS_STATES[0]).label;

// Link roles (#557).
export const LINK_ROLES: Array<{ label: string; value: LinkRole }> = [
  { label: 'Primary', value: 'primary' },
  { label: 'Backup', value: 'backup' },
];

export const isLinkRole = (value: unknown): value is LinkRole => LINK_ROLES.some((r) => r.value === value);

// An idle backup is drawn at this opacity: there, but out of the way.
export const IDLE_BACKUP_OPACITY = 0.4;
// The halo of a backup that carries traffic: Grafana's blue, apart from the
// scale's greens to reds, DOWN's red, degraded's orange and Unknown's grey.
export const ACTIVE_BACKUP_COLOR = '#5794F2';

/**
 * Whether a backup link carries traffic: either side's value (only A's on a
 * single-direction link) is greater than its Active Above, 0 when unset or
 * not a finite number. A side with no reading carries nothing.
 */
export const backupCarriesTraffic = (
  sides: Array<{ currentValue: number; hasValue?: boolean }>,
  activeAbove: unknown
): boolean => {
  const threshold = typeof activeAbove === 'number' && Number.isFinite(activeAbove) ? activeAbove : 0;
  return sides.some((s) => s.hasValue === true && Number.isFinite(s.currentValue) && s.currentValue > threshold);
};

/**
 * A link's role in words: "Primary", "Backup, carrying traffic" or "Backup,
 * idle". A backup that is down or unknown is just "Backup": its status says
 * the rest.
 */
export const linkRoleText = (role: LinkRole, backupActive: boolean | undefined): string =>
  role === 'primary'
    ? 'Primary'
    : backupActive === undefined
      ? 'Backup'
      : backupActive
        ? 'Backup, carrying traffic'
        : 'Backup, idle';
