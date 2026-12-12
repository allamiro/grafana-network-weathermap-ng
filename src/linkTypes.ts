import { Link, LINK_LINE_STYLES, LINK_TYPES, LinkLineStyle, LinkPresentation, LinkType } from 'types';

// Link types (#268): an optional label on a link saying what kind of
// connection it is (fiber, a power feed, a management cable...). It is for
// the eye only: nothing checks cabling. A type lends a link defaults; it never
// overrides what the link sets itself, and it is never copied into the link,
// so a later change to a type's defaults reaches every link of that type.
//
// Precedence, for each thing a type has a default for:
//   1. the link's own setting (Line Style, Value Labels, Single Direction);
//   2. the type's default (the table below);
//   3. what a link without a type does (solid, labels shown, two-way).
// The line's color and width are never the type's: color is the link's
// status and utilization, and every link saves its own width. A down or
// Unknown link keeps its status dash whatever its line style.

export interface LinkTypeDefaults {
  // What the editor, the tooltip, the legend and screen readers call it.
  name: string;
  lineStyle: LinkLineStyle;
  singleDirection: boolean;
  valueLabels: boolean;
  // The letter or two in the link's marker and its legend row.
  marker: string;
}

export const LINK_TYPE_DEFAULTS: Record<LinkType, LinkTypeDefaults> = {
  network: { name: 'Network', lineStyle: 'solid', singleDirection: false, valueLabels: true, marker: 'N' },
  fiber: { name: 'Fiber', lineStyle: 'dashed', singleDirection: false, valueLabels: true, marker: 'F' },
  copper: { name: 'Copper', lineStyle: 'solid', singleDirection: false, valueLabels: true, marker: 'Cu' },
  // A power feed flows one way, from the A side (the outlet) into Z.
  power: { name: 'Power', lineStyle: 'solid', singleDirection: true, valueLabels: true, marker: 'P' },
  // Out-of-band management cables rarely carry traffic worth reading, so
  // their value labels are off: the line, marker and tooltip still show.
  management: { name: 'Management', lineStyle: 'solid', singleDirection: false, valueLabels: false, marker: 'M' },
  storage: { name: 'Storage', lineStyle: 'dash-dot', singleDirection: false, valueLabels: true, marker: 'S' },
  logical: { name: 'Logical', lineStyle: 'dotted', singleDirection: false, valueLabels: true, marker: 'L' },
  custom: { name: 'Custom', lineStyle: 'solid', singleDirection: false, valueLabels: true, marker: 'C' },
};

export const LINE_STYLE_NAMES: Record<LinkLineStyle, string> = {
  solid: 'Solid',
  dashed: 'Dashed',
  dotted: 'Dotted',
  'dash-dot': 'Dash-dot',
};

// Saved JSON is hand-editable: anything but a known name is no type (and no
// line style), so such a link draws as it did before types.
export const isLinkType = (value: unknown): value is LinkType =>
  typeof value === 'string' && (LINK_TYPES as readonly string[]).includes(value);
export const isLinkLineStyle = (value: unknown): value is LinkLineStyle =>
  typeof value === 'string' && (LINK_LINE_STYLES as readonly string[]).includes(value);

const customName = (label: unknown): string | undefined =>
  typeof label === 'string' && label.trim() !== '' ? label.replace(/\s+/g, ' ').trim() : undefined;

/** What a link's type is called: "Fiber", a custom type's own name, or undefined without a type. */
export const linkTypeName = (link: Pick<Link, 'type' | 'typeLabel'>): string | undefined => {
  if (!isLinkType(link.type)) {
    return undefined;
  }
  return (link.type === 'custom' ? customName(link.typeLabel) : undefined) ?? LINK_TYPE_DEFAULTS[link.type].name;
};

/**
 * What a link's type and its own settings resolve to (#268). Pure and render
 * time only: the editor never writes a type's defaults into the link.
 * A link without a type (or with an unknown one) and none of its own type
 * settings resolves to a solid line with its labels shown and its Single
 * Direction left as saved, which is how every link drew before types.
 */
export const getLinkPresentation = (
  link: Pick<Link, 'type' | 'typeLabel' | 'lineStyle' | 'valueLabels' | 'singleDirection'>
): LinkPresentation => {
  const type = isLinkType(link.type) ? link.type : undefined;
  const defaults = type ? LINK_TYPE_DEFAULTS[type] : undefined;
  const name = type ? linkTypeName(link) : undefined;
  return {
    type,
    name,
    // A custom type's marker is the first letter of its own name.
    marker: defaults && name ? (type === 'custom' ? Array.from(name)[0].toUpperCase() : defaults.marker) : undefined,
    lineStyle: isLinkLineStyle(link.lineStyle) ? link.lineStyle : (defaults?.lineStyle ?? 'solid'),
    valueLabels: typeof link.valueLabels === 'boolean' ? link.valueLabels : (defaults?.valueLabels ?? true),
    // Only a boolean is the link's own choice; the type fills in the rest.
    singleDirection: defaults && typeof link.singleDirection !== 'boolean' ? defaults.singleDirection : undefined,
  };
};

/**
 * The SVG dash of a line style, scaled to the line's width so it reads the
 * same on a thin cord and a thick trunk. Solid has none. Dots and the dot of
 * dash-dot are zero-length dashes, which round caps draw as dots.
 */
export const lineStyleDash = (
  style: LinkLineStyle,
  width: number
): { strokeDasharray?: string; strokeLinecap?: 'round' } => {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const n = (v: number) => `${Math.round(v * 100) / 100}`;
  switch (style) {
    case 'dashed':
      return { strokeDasharray: `${n(3 * w)} ${n(2 * w)}` };
    case 'dotted':
      return { strokeDasharray: `0 ${n(2 * w)}`, strokeLinecap: 'round' };
    case 'dash-dot':
      return { strokeDasharray: `${n(3 * w)} ${n(1.5 * w)} 0 ${n(1.5 * w)}`, strokeLinecap: 'round' };
    default:
      return {};
  }
};

/** One legend row per type a map's links use (#268), in LINK_TYPES order; a custom type per name. */
export const linkTypeLegendRows = (
  presentations: Array<LinkPresentation | undefined>
): Array<{ key: string; name: string; marker: string; lineStyle: LinkLineStyle; singleDirection: boolean }> => {
  const rows = new Map<string, { key: string; name: string; marker: string; type: LinkType }>();
  for (const p of presentations) {
    if (p?.type && p.name && p.marker) {
      const key = p.type === 'custom' ? `custom:${p.name}` : p.type;
      if (!rows.has(key)) {
        rows.set(key, { key, name: p.name, marker: p.marker, type: p.type });
      }
    }
  }
  return Array.from(rows.values())
    .sort((a, b) => LINK_TYPES.indexOf(a.type) - LINK_TYPES.indexOf(b.type) || a.name.localeCompare(b.name))
    .map(({ key, name, marker, type }) => ({
      key,
      name,
      marker,
      lineStyle: LINK_TYPE_DEFAULTS[type].lineStyle,
      singleDirection: LINK_TYPE_DEFAULTS[type].singleDirection,
    }));
};
