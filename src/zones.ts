// Zones (#530): labelled boxes around groups of nodes, drawn by the panel.
//
// A fit zone wraps the drawn boxes of its member nodes plus padding, so it
// follows them when they move. A fixed zone is an area in map coordinates.
// Everything here is worked out on each render from the saved zone and the
// drawn nodes and links; nothing is saved back.
import { colorManipulator, DataFrame, GrafanaTheme2 } from '@grafana/data';
import { DrawnLink, DrawnNode, Node, Weathermap, Zone } from './types';
import { MapOnScreen } from './mapOnScreen';
import {
  Box,
  finitePosition,
  measureText,
  nodeDrawnBoxes,
  nodeStatus,
  resolveTooltipTextColor,
  safeCssColor,
  sanitizeUrl,
  TimeAxisMemo,
} from './utils';
import { StatusOptions } from './missingData';
import { isA11yLinkStart, linkChainFrom } from './components/MapA11yLayer';

export const ZONE_PADDING = 24;
// From the box's edge to its label, and between the label and its ✕.
export const ZONE_LABEL_INSET = 8;
export const ZONE_BADGE_GAP = 6;
export const ZONE_STROKE_WIDTH = 2;
export const ZONE_CORNER_RADIUS = 6;
// The same default as a down link's.
export const ZONE_DOWN_COLOR = '#d32f2f';
// The default outline and label colors: a light grey for dark maps and a dark
// grey for light ones. Both read at 6:1 or better on Grafana's own dark and
// light backgrounds.
export const ZONE_COLOR_ON_DARK = '#9aa3b5';
export const ZONE_COLOR_ON_LIGHT = '#5a6273';
// Labels are medium weight, but measureText has no weight: allow for the
// slightly wider glyphs.
const MEDIUM_WIDTH = 1.05;
export const ZONE_LABEL_WEIGHT = 500;
// The background chip behind a label, so a link or fill behind it doesn't cut
// through the text.
export const ZONE_CHIP_PAD_X = 4;
export const ZONE_CHIP_PAD_Y = 2;
// Space kept between a label and another label, a node or a value label.
const LABEL_CLEARANCE = 2;
// How many lines a label may be stacked out of the way when every corner is taken.
const MAX_STACK = 8;

export type ZoneLine = NonNullable<NonNullable<Zone['style']>['line']>;
export type ZoneLabelPosition = NonNullable<NonNullable<Zone['style']>['labelPosition']>;
export const ZONE_LINES: ZoneLine[] = ['dashed', 'dotted', 'solid'];
export const ZONE_LABEL_POSITIONS: ZoneLabelPosition[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

// Dashes and dots as the stroke draws them. Dots are short dashes with round
// caps.
export const zoneDash = (line: ZoneLine): { dasharray?: string; linecap?: 'round' } =>
  line === 'solid' ? {} : line === 'dotted' ? { dasharray: '1 5', linecap: 'round' } : { dasharray: '8 6' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** The saved zones that can be drawn at all: objects with a string id. */
export const readZones = (wm: Weathermap | undefined | null): Zone[] =>
  Array.isArray(wm?.zones) ? wm!.zones.filter((z): z is Zone => isRecord(z) && typeof z.id === 'string') : [];

/** A zone's node ids, as saved (unknown ids included). */
export const zoneNodeIds = (zone: Zone): string[] =>
  Array.isArray(zone.nodes) ? zone.nodes.filter((id): id is string => typeof id === 'string') : [];

/** A zone's fixed area, when it has a usable one. */
export const zoneArea = (zone: Zone): Box | null => {
  const a = zone.area as unknown;
  if (!isRecord(a)) {
    return null;
  }
  const { x, y, width, height } = a as Record<string, number>;
  if (![x, y, width, height].every((v) => typeof v === 'number' && Number.isFinite(v)) || width <= 0 || height <= 0) {
    return null;
  }
  return { x1: x, y1: y, x2: x + width, y2: y + height };
};

/** Fixed zones are the ones without nodes; `area` is used only then. */
export const isFixedZone = (zone: Zone): boolean => zoneNodeIds(zone).length === 0;

export const zonePadding = (zone: Zone): number =>
  typeof zone.padding === 'number' && Number.isFinite(zone.padding) && zone.padding >= 0 ? zone.padding : ZONE_PADDING;

export const zoneLine = (zone: Zone): ZoneLine =>
  ZONE_LINES.includes(zone.style?.line as ZoneLine) ? (zone.style!.line as ZoneLine) : 'dashed';

export const zoneLabelPosition = (zone: Zone): ZoneLabelPosition =>
  ZONE_LABEL_POSITIONS.includes(zone.style?.labelPosition as ZoneLabelPosition)
    ? (zone.style!.labelPosition as ZoneLabelPosition)
    : 'top-left';

/** Zone labels are one step up from the node labels, at medium weight. */
export const zoneFontSize = (wm: Weathermap): number => Math.max(12, (wm.settings?.fontSizing?.node ?? 10) + 2);

/**
 * The default outline and label color: the grey that reads on the map's
 * background color. The light/dark call is the panel's own rule for text on
 * a color (the tooltip text uses it), so a transparent or named background is
 * judged the same way. A background image can't be seen from here: maps that
 * draw zones over a picture can set a color.
 */
export const zoneDefaultColor = (wm: Weathermap, theme: GrafanaTheme2): string => {
  const raw = wm.settings?.panel?.backgroundColor ?? '';
  const bg = raw.startsWith('image') ? raw.split('|', 3)[1] : raw;
  const text = resolveTooltipTextColor({ backgroundColor: bg }, theme);
  return colorManipulator.getLuminance(text) > 0.5 ? ZONE_COLOR_ON_DARK : ZONE_COLOR_ON_LIGHT;
};

/**
 * The map's background behind zone labels, as it shows: its background color,
 * laid over the panel's when it is partly see-through (an 8-digit hex such as
 * the picker's Transparent, `#00000000`, or an rgba() with alpha below 1), or
 * the panel's when the map's is transparent or not a color.
 */
export const zoneChipColor = (wm: Weathermap, theme: GrafanaTheme2): string => {
  const raw = wm.settings?.panel?.backgroundColor ?? '';
  const bg = (raw.startsWith('image') ? raw.split('|', 3)[1] : raw) ?? '';
  const safe = safeCssColor(bg, '').trim();
  const panel = theme.colors.background.primary;
  if (safe === '' || safe.toLowerCase() === 'transparent') {
    return panel;
  }
  const alpha = toRgba(safe)?.[3] ?? 1;
  return alpha <= 0 ? panel : alpha < 1 ? colorOver(safe, panel) : safe;
};

/**
 * A node as the panel draws it, for code that only has the saved node (the
 * editor). Template variables are left as written.
 */
export const toDrawnNode = (
  node: Node,
  index: number,
  wm: Weathermap,
  interpolate: (s: string) => string = (s) => s
): DrawnNode => {
  const [x, y] = finitePosition(node.position);
  // Resolved as the panel draws it (generateDrawnNode).
  const label = node.label !== undefined ? interpolate(node.label) : undefined;
  return {
    ...node,
    label,
    index,
    x,
    y,
    width: 0,
    height: 0,
    filledLinks: 0,
    labelWidth: measureText(label ?? '', node.fontSize ?? wm.settings.fontSizing.node).width,
  };
};

/** A zone's members: its nodes that exist on the map and are devices (not VIA points). */
export const zoneMembers = (zone: Zone, nodes: DrawnNode[]): DrawnNode[] => {
  const ids = new Set(zoneNodeIds(zone));
  return nodes.filter((n) => ids.has(n.id) && !n.isConnection);
};

/**
 * Whether a zone with status roll-up reads as down: a member node is down
 * (the same rule that gives a node its ✕, under the map's Missing Data Shows
 * As, so a node shown unknown (#568) doesn't make its zone down), or a link
 * with both ends in the zone is down (the drawn link's isDown). A link through
 * VIA points counts once, by its real ends, like it does for screen readers.
 * A link with one end outside the zone is not the zone's.
 */
export const zoneIsDown = (
  members: DrawnNode[],
  nodes: DrawnNode[],
  links: DrawnLink[],
  series: DataFrame[],
  scrubTimeMs: number | null,
  statusOptions?: StatusOptions,
  // The time-axis memo of the data snapshot `series` comes from (#707).
  timeAxis?: TimeAxisMemo
): boolean => {
  if (members.some((n) => nodeStatus(n, series, scrubTimeMs, { ...statusOptions, memo: timeAxis }).state === 'down')) {
    return true;
  }
  const ids = new Set(members.map((n) => n.id));
  return links.some((link) => {
    if (!isA11yLinkStart(link, nodes)) {
      return false;
    }
    const chain = linkChainFrom(link, links, nodes);
    const end = chain[chain.length - 1];
    return ids.has(link.source.id) && ids.has(end.target.id) && chain.some((l) => l.isDown);
  });
};

// The panel lays zones out on every render, hovering included. Its drawn links
// are rebuilt whenever the data, the timeline position, the options or the
// nodes change, which is everything a zone's state depends on besides its
// members, so they key the answers.
const downCache = new WeakMap<DrawnLink[], Map<string, boolean>>();
const cachedZoneIsDown = (members: DrawnNode[], ctx: LayoutContext): boolean => {
  let answers = downCache.get(ctx.links);
  if (!answers) {
    answers = new Map();
    downCache.set(ctx.links, answers);
  }
  const key = members.map((n) => n.id).join('\u0000');
  let down = answers.get(key);
  if (down === undefined) {
    down = zoneIsDown(members, ctx.nodes, ctx.links, ctx.series, ctx.scrubTimeMs, ctx.statusOptions, ctx.timeAxis);
    answers.set(key, down);
  }
  return down;
};

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** A zone's accessible name, e.g. "Zone FTTH, 3 nodes, down". */
export const zoneName = (label: string, memberCount: number, fixed: boolean, down: boolean): string => {
  let name = clean(label) ? `Zone ${clean(label)}` : 'Unlabelled zone';
  if (!fixed) {
    name += `, ${memberCount} ${memberCount === 1 ? 'node' : 'nodes'}`;
  }
  return down ? `${name}, down` : name;
};

export interface DrawnZone {
  id: string;
  // The full label, and the text drawn: cut short with an ellipsis when the
  // label is wider than its room (labelTruncated), or not drawn at all when
  // a crowded fixed area has no room for a few letters of it (labelHidden).
  // Either way the full label stays the zone's title and in its name.
  label: string;
  labelText: string;
  labelTruncated: boolean;
  labelHidden: boolean;
  name: string;
  fixed: boolean;
  memberCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  fill: string;
  line: ZoneLine;
  fontSize: number;
  labelX: number;
  labelY: number;
  labelAnchor: 'start' | 'end';
  // The label's background chip, text and ✕ together; null with neither.
  labelBox: Box | null;
  // The chip's color: the map background, with the fill of every zone under
  // the label laid over it, so the chip doesn't show as a hole in a tint.
  chipColor: string;
  showStatus: boolean;
  down: boolean;
  downColor: string;
  // Where the ✕ goes, next to the label. Set whenever status roll-up is on,
  // so a fit zone keeps the same size whether or not it is down.
  badge: { cx: number; cy: number; r: number } | null;
  // Sanitized; empty when the zone has no usable link.
  link: string;
  openInSameTab: boolean;
}

interface LayoutContext {
  wm: Weathermap;
  nodes: DrawnNode[];
  links: DrawnLink[];
  // A node's boxes as drawn (the panel's, which knows about grid snapping).
  boxesOf: (n: DrawnNode) => Box[];
  series: DataFrame[];
  // The time-axis memo of the data snapshot `series` comes from (#707).
  timeAxis?: TimeAxisMemo;
  scrubTimeMs: number | null;
  // How node status reads missing data (#568), as the drawn nodes read it.
  statusOptions?: StatusOptions;
  interpolate: (s: string) => string;
  defaultColor: string;
}

/**
 * The height a label takes inside its edge of a zone: the inset, the text (or
 * the ✕, if taller), and the inset again before the nodes start.
 */
export const zoneLabelLine = (fontSize: number, showStatus: boolean): number =>
  ZONE_LABEL_INSET * 2 + Math.max(fontSize, showStatus ? zoneBadgeRadius(fontSize) * 2 : 0);

// The ✕ badge's radius, sized like a node's from the text beside it.
export const zoneBadgeRadius = (fontSize: number): number => Math.max(5, fontSize * 0.5);

const textWidth = (text: string, fontSize: number) => (text ? measureText(text, fontSize).width * MEDIUM_WIDTH : 0);

// The longest start of `label` that fits `room` with an ellipsis after it.
const truncate = (label: string, fontSize: number, room: number): string => {
  const chars = Array.from(label);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(`${chars.slice(0, mid).join('').trimEnd()}…`, fontSize) <= room) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return `${chars.slice(0, lo).join('').trimEnd()}…`;
};

interface LabelPlacement {
  // Overrides the zone's own corner.
  labelPosition?: ZoneLabelPosition;
  // Lines to move the label out of another label's way: outward on a fit
  // zone (its box grows on that side), inward on a fixed one.
  stack?: number;
  // A crowded fixed area: the label starts here, on its corner's row, and is
  // cut short to this much room (squeezeLabel), or isn't drawn at all.
  labelX?: number;
  room?: number;
  hideText?: boolean;
}

/**
 * Lays out one zone, or returns null when it can't be drawn: a fit zone with
 * no member that is drawn, or a fixed zone without a usable area.
 *
 * A fit zone is the union of its members' boxes plus padding on every side.
 * On the label's side the padding is at least the label's line, so the label
 * never covers a member node, and the box is widened when the label (and its
 * ✕) would not fit. A fixed zone is exactly its area; its label sits inside
 * the corner, cut short with an ellipsis when it is wider than the area.
 */
export const layoutZone = (zone: Zone, ctx: LayoutContext, placement: LabelPlacement = {}): DrawnZone | null => {
  const fixed = isFixedZone(zone);
  const members = fixed ? [] : zoneMembers(zone, ctx.nodes);
  const label = ctx.interpolate(typeof zone.label === 'string' ? zone.label : '');
  const fontSize = zoneFontSize(ctx.wm);
  const position = placement.labelPosition ?? zoneLabelPosition(zone);
  const top = position.startsWith('top');
  const left = position.endsWith('left');
  const showStatus = zone.showStatus === true && !fixed;
  const fullWidth = textWidth(label, fontSize);
  const badgeR = zoneBadgeRadius(fontSize);
  const badgeSpace = showStatus ? (label ? ZONE_BADGE_GAP : 0) + badgeR * 2 : 0;
  const lineHeight = Math.max(fontSize, showStatus ? badgeR * 2 : 0);
  const stackOffset = (placement.stack ?? 0) * (lineHeight + ZONE_CHIP_PAD_Y * 2 + LABEL_CLEARANCE);

  let box: Box | null;
  if (fixed) {
    box = zoneArea(zone);
  } else {
    const boxes = members.flatMap((n) => ctx.boxesOf(n));
    if (boxes.length === 0) {
      box = null;
    } else {
      const pad = zonePadding(zone);
      box = {
        x1: Math.min(...boxes.map((b) => b.x1)) - pad,
        y1: Math.min(...boxes.map((b) => b.y1)) - pad,
        x2: Math.max(...boxes.map((b) => b.x2)) + pad,
        y2: Math.max(...boxes.map((b) => b.y2)) + pad,
      };
      if (label || showStatus) {
        const extra = Math.max(0, zoneLabelLine(fontSize, showStatus) - pad) + stackOffset;
        if (top) {
          box.y1 -= extra;
        } else {
          box.y2 += extra;
        }
        const needed = ZONE_LABEL_INSET * 2 + fullWidth + badgeSpace;
        if (box.x2 - box.x1 < needed) {
          if (left) {
            box.x2 = box.x1 + needed;
          } else {
            box.x1 = box.x2 - needed;
          }
        }
      }
    }
  }
  if (!box) {
    return null;
  }

  // A label wider than its box (a fixed area) is cut short, never drawn past
  // the outline.
  const room = placement.room ?? Math.max(0, box.x2 - box.x1 - ZONE_LABEL_INSET * 2 - badgeSpace);
  const labelHidden = placement.hideText === true && label !== '';
  const labelTruncated = label !== '' && (labelHidden || fullWidth > room);
  const labelText = labelHidden ? '' : labelTruncated ? truncate(label, fontSize, room) : label;
  const shownWidth = labelText === '' ? 0 : labelTruncated ? textWidth(labelText, fontSize) : fullWidth;

  // Squeezed into a gap, the label reads from the gap's start.
  const fromStart = placement.labelX !== undefined || left;
  const labelX = placement.labelX ?? (left ? box.x1 + ZONE_LABEL_INSET : box.x2 - ZONE_LABEL_INSET);
  // On a fixed zone a stacked label moves inward; on a fit zone the box has
  // already grown outward by the same amount.
  const inward = fixed ? stackOffset : 0;
  const labelY = top
    ? box.y1 + ZONE_LABEL_INSET + lineHeight / 2 + inward
    : box.y2 - ZONE_LABEL_INSET - lineHeight / 2 - inward;
  const badgeOffset = (labelText ? shownWidth + ZONE_BADGE_GAP : 0) + badgeR;
  const badge = showStatus
    ? { cx: fromStart ? labelX + badgeOffset : labelX - badgeOffset, cy: labelY, r: badgeR }
    : null;
  const contentWidth = shownWidth + badgeSpace;
  const labelBox: Box | null =
    labelText || badge
      ? {
          x1: (fromStart ? labelX : labelX - contentWidth) - ZONE_CHIP_PAD_X,
          x2: (fromStart ? labelX + contentWidth : labelX) + ZONE_CHIP_PAD_X,
          y1: labelY - lineHeight / 2 - ZONE_CHIP_PAD_Y,
          y2: labelY + lineHeight / 2 + ZONE_CHIP_PAD_Y,
        }
      : null;
  const down = showStatus && cachedZoneIsDown(members, ctx);
  const link = sanitizeUrl(ctx.interpolate(typeof zone.dashboardLink === 'string' ? zone.dashboardLink : ''));

  return {
    id: zone.id,
    label,
    labelText,
    labelTruncated,
    labelHidden,
    name: zoneName(label, members.length, fixed, down),
    fixed,
    memberCount: members.length,
    x: box.x1,
    y: box.y1,
    width: box.x2 - box.x1,
    height: box.y2 - box.y1,
    color: safeCssColor(zone.style?.color, ctx.defaultColor),
    fill: safeCssColor(zone.style?.fill, 'none'),
    line: zoneLine(zone),
    fontSize,
    labelX,
    labelY,
    labelAnchor: fromStart ? 'start' : 'end',
    labelBox,
    chipColor: '',
    showStatus,
    down,
    downColor: safeCssColor(zone.statusDownColor, ZONE_DOWN_COLOR),
    badge,
    link,
    openInSameTab: zone.openInSameTab === true,
  };
};

const boxesMeet = (a: Box, b: Box) =>
  a.x1 < b.x2 + LABEL_CLEARANCE &&
  b.x1 < a.x2 + LABEL_CLEARANCE &&
  a.y1 < b.y2 + LABEL_CLEARANCE &&
  b.y1 < a.y2 + LABEL_CLEARANCE;

// A fixed zone's label that comes out of its area.
const leavesArea = (d: DrawnZone) =>
  d.fixed &&
  d.labelBox !== null &&
  (d.labelBox.x1 < d.x || d.labelBox.y1 < d.y || d.labelBox.x2 > d.x + d.width || d.labelBox.y2 > d.y + d.height);

/**
 * A fixed zone's label in the widest free gap on its corner's row, clear of
 * `blockers`: cut short with an ellipsis to fit, or, when the gap holds less
 * than two letters and the ellipsis, not drawn at all. The outline stays, and
 * the full label stays the zone's title and in its name. (A fixed zone has no
 * status roll-up, so there is no ✕ to make room for.)
 */
const squeezeLabel = (zone: Zone, first: DrawnZone, ctx: LayoutContext, blockers: Box[]): DrawnZone => {
  const row = first.labelBox!;
  const start = first.x + ZONE_LABEL_INSET - ZONE_CHIP_PAD_X;
  const end = first.x + first.width - ZONE_LABEL_INSET + ZONE_CHIP_PAD_X;
  // What is already on the row, with the clearance a chip keeps, in order.
  const taken = blockers
    .filter((b) => b.y1 < row.y2 + LABEL_CLEARANCE && row.y1 < b.y2 + LABEL_CLEARANCE)
    .map((b) => [b.x1 - LABEL_CLEARANCE, b.x2 + LABEL_CLEARANCE])
    .sort((a, b) => a[0] - b[0]);
  let gap = [start, start];
  let from = start;
  for (const [x1, x2] of [...taken, [end, end]]) {
    const to = Math.min(x1, end);
    if (to - from > gap[1] - gap[0]) {
      gap = [from, to];
    }
    from = Math.max(from, x2);
  }
  const room = gap[1] - gap[0] - ZONE_CHIP_PAD_X * 2;
  const fontSize = zoneFontSize(ctx.wm);
  const label = first.label;
  const chars = Array.from(label);
  const least = chars.length > 2 ? textWidth(`${chars.slice(0, 2).join('')}…`, fontSize) : textWidth(label, fontSize);
  const placement: LabelPlacement =
    room >= least
      ? { labelPosition: zoneLabelPosition(zone), labelX: gap[0] + ZONE_CHIP_PAD_X, room }
      : { labelPosition: zoneLabelPosition(zone), hideText: true };
  return layoutZone(zone, ctx, placement) ?? first;
};

/**
 * Every drawable zone of the map, in saved order.
 *
 * Labels keep clear of each other, and of what `obstacles` returns (the
 * panel's nodes, value and port labels, ✕ badges and legends). A label that
 * would meet one moves to the zone's next free corner; when every corner is
 * taken it is stacked a line further out (a fit zone grows on that side, so
 * its nodes stay uncovered) or, on a fixed zone, a line further in, as far as
 * the area has room: at its own corner first, then at the others. With no
 * clear spot at all, the least covered one is used, except over an earlier
 * label: a fixed zone's label is then cut short into a free gap on its row, or
 * not drawn (squeezeLabel). A zone listed earlier keeps its place, so adding a
 * zone never moves the labels before it.
 */
export const layoutZones = (
  ctx: Omit<LayoutContext, 'defaultColor'> & { theme: GrafanaTheme2; obstacles?: () => Box[] }
): DrawnZone[] => {
  const zones = readZones(ctx.wm);
  if (zones.length === 0) {
    return [];
  }
  const withColor = { ...ctx, defaultColor: zoneDefaultColor(ctx.wm, ctx.theme) };
  // Worked out only when a map has zones.
  let obstacles: Box[] | null = null;
  const placed: Box[] = [];
  // How much of a label is covered: 0 when it is clear.
  const covered = (d: DrawnZone) => {
    if (!d.labelBox) {
      return 0;
    }
    obstacles ??= ctx.obstacles?.() ?? [];
    const l = d.labelBox;
    return [...placed, ...obstacles]
      .filter((b) => boxesMeet(b, l))
      .reduce(
        (sum, b) =>
          sum +
          (Math.min(l.x2, b.x2) - Math.max(l.x1, b.x1) + LABEL_CLEARANCE) *
            (Math.min(l.y2, b.y2) - Math.max(l.y1, b.y1) + LABEL_CLEARANCE),
        0
      );
  };
  const out: DrawnZone[] = [];
  for (const zone of zones) {
    const preferred = zoneLabelPosition(zone);
    const first = layoutZone(zone, withColor);
    if (!first) {
      continue;
    }
    let drawn: DrawnZone = first;
    let cover = covered(first);
    if (cover > 0) {
      const others = ZONE_LABEL_POSITIONS.filter((p) => p !== preferred);
      const candidates: LabelPlacement[] = [
        ...others.map((labelPosition) => ({ labelPosition })),
        ...Array.from({ length: MAX_STACK }, (_, i) => ({ labelPosition: preferred, stack: i + 1 })),
        // Then stacked at the other corners, nearest line first. They come
        // last, so a label with a clear spot above keeps it.
        ...Array.from({ length: MAX_STACK }, (_, i) =>
          others.map((labelPosition) => ({ labelPosition, stack: i + 1 }))
        ).flat(),
      ];
      // The first clear spot; on a map too crowded for one (a small panel
      // with a large legend), the least covered. A fixed zone doesn't grow,
      // so a label stacked past its far edge is no spot at all.
      for (const placement of candidates) {
        const next = layoutZone(zone, withColor, placement);
        const nextCover = next && !(placement.stack && leavesArea(next)) ? covered(next) : Infinity;
        if (next && nextCover < cover) {
          drawn = next;
          cover = nextCover;
        }
        if (cover === 0) {
          break;
        }
      }
      // A fixed zone can't grow, so on a crowded area the least covered spot
      // may still be on an earlier label. A label never covers an earlier one:
      // it is cut short into the widest free gap on its own row instead.
      const onLabel = drawn.labelBox;
      if (cover > 0 && drawn.fixed && onLabel && placed.some((b) => boxesMeet(b, onLabel))) {
        drawn = squeezeLabel(zone, first, withColor, [...placed, ...(obstacles ?? [])]);
      }
    }
    if (drawn.labelBox) {
      placed.push(drawn.labelBox);
    }
    out.push(drawn);
  }
  // Each chip takes the background with the fills of the zones it sits in,
  // in drawing order.
  const background = zoneChipColor(ctx.wm, ctx.theme);
  return out.map((d) => {
    if (!d.labelBox) {
      return { ...d, chipColor: background };
    }
    const cx = (d.labelBox.x1 + d.labelBox.x2) / 2;
    const cy = (d.labelBox.y1 + d.labelBox.y2) / 2;
    const chipColor = out
      .filter((z) => z.fill !== 'none' && cx >= z.x && cx <= z.x + z.width && cy >= z.y && cy <= z.y + z.height)
      .reduce((under, z) => colorOver(z.fill, under), background);
    return { ...d, chipColor };
  });
};

type Rgba = [number, number, number, number];
// #rgb, #rgba, #rrggbb and #rrggbbaa, read here: the alpha digits are what
// the color picker saves for Transparent, and not every canvas keeps them.
const hexToRgba = (color: string): Rgba | null => {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim());
  if (!m) {
    return null;
  }
  const hex = m[1].length <= 4 ? Array.from(m[1], (c) => c + c).join('') : m[1];
  const byte = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [byte(0), byte(2), byte(4), hex.length === 8 ? byte(6) / 255 : 1];
};
let colorContext: CanvasRenderingContext2D | null | undefined;
// A CSS color as RGBA: hex directly, anything else through the canvas, which
// knows every CSS color syntax.
const toRgba = (color: string): Rgba | null => {
  const hex = hexToRgba(color);
  if (hex) {
    return hex;
  }
  colorContext ??= document.createElement('canvas').getContext('2d');
  if (!colorContext) {
    return null;
  }
  colorContext.fillStyle = '#000000';
  colorContext.fillStyle = color;
  const parsed = String(colorContext.fillStyle).trim();
  const fromHex = hexToRgba(parsed);
  if (fromHex) {
    return fromHex;
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(parsed);
  if (!fn) {
    return null;
  }
  const [r, g, b, a = 1] = fn[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return [r, g, b, a].every(Number.isFinite) ? [r, g, b, a] : null;
};

/**
 * `top` painted over `under`, as one color: rgb() when the result is opaque
 * (always, when `under` is), rgba() when both let something through.
 */
export const colorOver = (top: string, under: string): string => {
  const t = toRgba(top);
  const u = toRgba(under);
  if (!t || !u) {
    return under;
  }
  const alpha = t[3] + u[3] * (1 - t[3]);
  if (alpha <= 0) {
    return 'rgba(0, 0, 0, 0)';
  }
  const [r, g, b] = [0, 1, 2].map((i) => Math.round((t[i] * t[3] + u[i] * u[3] * (1 - t[3])) / alpha));
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`;
};

/**
 * The map rectangles, in map coordinates, of the legends drawn over the map
 * (the color scale, the status legend and the animation legend), as they are
 * rendered right now. Zone labels keep clear of them. `map` is where the map
 * is on screen (mapOnScreen), which converts the boxes. Not the zones layer's
 * getScreenCTM: Firefox's leaves out an ancestor's CSS zoom, and put a
 * legend's box well away from the legend there, so a label could stay under it.
 *
 * Color scale blocks stacked in one column (scale profiles) count as the
 * column: it keeps its place and size while its blocks scroll inside it, and
 * a block scrolled out of it covers nothing. Blocks outside a column count
 * one by one.
 */
const LEGEND_STACK_SELECTOR = '[data-testid="color-scale-stack"]';
export const OVERLAY_SELECTOR = [
  LEGEND_STACK_SELECTOR,
  '[data-testid="color-scale"]',
  '[data-testid="status-legend"]',
  '[data-testid="animation-legend"]',
].join(', ');
export const overlayMapBoxes = (container: Element | null, map: MapOnScreen | null): Box[] => {
  if (!container || !map) {
    return [];
  }
  const overlays = Array.from(container.querySelectorAll(OVERLAY_SELECTOR)).filter(
    (el) => !el.parentElement?.closest(LEGEND_STACK_SELECTOR)
  );
  return overlays.flatMap((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      return [];
    }
    const xs = [(r.left - map.e) / map.a, (r.right - map.e) / map.a];
    const ys = [(r.top - map.f) / map.d, (r.bottom - map.f) / map.d];
    return [{ x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) }];
  });
};

// The zones as the panel last drew them, by map id: labels moved to another
// corner or stacked outward included. The panel registers them in edit mode,
// so the editor's Fixed Area keeps exactly the drawn box.
const drawnByMap = new Map<string, DrawnZone[]>();
export const registerDrawnZones = (mapId: string, zones: DrawnZone[]) => {
  drawnByMap.set(mapId, zones);
};
// Removes the entry only while it is still this panel's.
export const unregisterDrawnZones = (mapId: string, zones: DrawnZone[]) => {
  if (drawnByMap.get(mapId) === zones) {
    drawnByMap.delete(mapId);
  }
};
export const drawnZonesOf = (mapId: string): DrawnZone[] | undefined => drawnByMap.get(mapId);

const roundedBox = (d: DrawnZone) => ({
  x: Math.round(d.x),
  y: Math.round(d.y),
  width: Math.round(d.width),
  height: Math.round(d.height),
});

/**
 * The box the editor turns into a fixed area, rounded to whole pixels: the
 * one the panel drew, or, with no panel to ask, the same layout worked out
 * here, every zone of the map included, so a label that moved corner or was
 * stacked out of another's way keeps its room. Labels go through
 * `interpolate` first, as the panel draws them. The value labels and legends
 * the panel also keeps clear of are only known to the panel.
 */
export const editorZoneBox = (
  zone: Zone,
  wm: Weathermap,
  theme: GrafanaTheme2,
  interpolate: (s: string) => string = (s) => s
): { x: number; y: number; width: number; height: number } | null => {
  const shown = drawnZonesOf(wm.id)?.find((d) => d.id === zone.id);
  if (shown) {
    return roundedBox(shown);
  }
  const nodes = wm.nodes.map((n, i) => toDrawnNode(n, i, wm, interpolate));
  const boxesOf = (n: DrawnNode) => nodeDrawnBoxes(n, wm);
  // This zone as given, among the map's others.
  const others = readZones(wm);
  const zones = others.some((o) => o.id === zone.id)
    ? others.map((o) => (o.id === zone.id ? zone : o))
    : [...others, zone];
  const drawn = layoutZones({
    wm: { ...wm, zones },
    nodes,
    links: [],
    boxesOf,
    series: [],
    scrubTimeMs: null,
    interpolate,
    theme,
    obstacles: () => nodes.flatMap(boxesOf),
  }).find((d) => d.id === zone.id);
  return drawn ? roundedBox(drawn) : null;
};
