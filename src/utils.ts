import {
  colorManipulator,
  DataFrame,
  dateMath,
  dateTime,
  Field,
  FieldType,
  FormattedValue,
  formattedValueToString,
  GrafanaTheme2,
  getFieldDisplayName,
  getValueFormat,
  PanelData,
  toFixedUnit,
  ValueFormatter,
} from '@grafana/data';
import merge from 'lodash.merge';
import {
  Anchor,
  DrawnLinkSide,
  DrawnNode,
  LayerVisibility,
  Link,
  Node,
  Position,
  ResolvedScale,
  ScaleProfile,
  Threshold,
  ValueMappingMode,
  Weathermap,
} from 'types';
import { isNewestFirst, readsAsEpochMs, reversed } from 'timeAxis';
import { v4 as uuidv4 } from 'uuid';
import { isValueMappingMode } from 'valueDisplayModes';
import { isFailedFrame, resolveMissingData, StatusOptions } from 'missingData';
import { normalizeColor } from './cssColor';

export { normalizeColor };

export const CURRENT_VERSION = 14;

let colorsCalculatedCache: { [colors: string]: string } = {};

/**
 * The colour a saved colour is drawn in over the panel background.
 *
 * Only an rgb()/rgba() colour with an alpha is flattened, as it always was:
 * blended over the panel background into a solid rgb(). Every other saved
 * colour is drawn exactly as saved, including 8-digit hex (the colour picker's
 * translucent colours), named colours and `transparent`, and the browser
 * blends it over whatever is really behind it, lines included.
 *
 * A background that is not opaque (transparent, #00000000, rgba(…, 0.5)) or
 * not a colour at all has no solid colour to blend over: blending over its rgb
 * alone drew translucent colours dark (#615) and made rgb(NaN, …) (#574). The
 * colour is then drawn as saved too, so the browser blends it over what shows
 * through the panel.
 * @param fg foreground color
 * @param bg background color
 * @returns the colour to draw
 */
export function getSolidFromAlphaColor(fg: string, bg: string): string {
  if (bg.startsWith('image')) {
    return getSolidFromAlphaColor(fg, bg.split('|', 3)[1]);
  }

  if (colorsCalculatedCache[fg + bg]) {
    return colorsCalculatedCache[fg + bg];
  }

  let fgColor = parseColor(fg.toUpperCase());
  if (fgColor.length < 4) {
    return fg;
  }

  let bgColor = readColor(bg);
  if (bgColor.length < 3 || (bgColor.length > 3 && bgColor[3] < 1)) {
    return fg;
  }

  let finalColor = [
    bgColor[0] + (fgColor[0] - bgColor[0]) * fgColor[3],
    bgColor[1] + (fgColor[1] - bgColor[1]) * fgColor[3],
    bgColor[2] + (fgColor[2] - bgColor[2]) * fgColor[3],
  ];

  colorsCalculatedCache[fg + bg] = `rgb(${finalColor.join(',')})`;
  return `rgb(${finalColor.join(',')})`;
}

/**
 * Parses the colours this plugin has always read, exactly as it read them:
 * #rgb and #rrggbb hex, and rgb()/rgba() with comma-separated numbers, as
 * [r, g, b] or [r, g, b, a]. Anything else gives [] instead of throwing or
 * reading as NaN (#574); readColor reads every other colour.
 * @param input an upper-cased rgb or hex css string
 * @returns color as rgb array
 */
function parseColor(input: string): number[] {
  let values: number[];
  if (input.substring(0, 1) === '#') {
    let collen = (input.length - 1) / 3;
    let factors = [17, 1, 0.062272];
    let fact = factors[collen - 1];
    values = [
      Math.round(parseInt(input.substring(1, 1 + collen), 16) * fact),
      Math.round(parseInt(input.substring(1 + collen, 1 + 2 * collen), 16) * fact),
      Math.round(parseInt(input.substring(1 + 2 * collen), 16) * fact),
    ];
  } else {
    const inner = input.split('(')[1];
    if (inner === undefined) {
      return [];
    }
    values = inner
      .split(')')[0]
      .split(',')
      .map((x) => +x);
  }
  return values.every(Number.isFinite) ? values : [];
}

/**
 * Any saved colour as [r, g, b] or [r, g, b, a] (#574): the colours parseColor
 * reads, 4 and 8-digit hex with their alpha, and every other CSS colour the
 * browser reads (named colours, `transparent`, hsl(), space-separated rgb()).
 * [] for anything that is not a colour.
 */
function readColor(input: string): number[] {
  const parsed = parseColor(input.toUpperCase());
  if (parsed.length >= 3) {
    return parsed;
  }
  const hex = /^#([0-9a-f]{4}|[0-9a-f]{8})$/i.exec(input.trim())?.[1];
  if (hex !== undefined) {
    const size = hex.length / 4;
    const max = size === 1 ? 15 : 255;
    const [r, g, b, a] = [0, 1, 2, 3].map((i) => parseInt(hex.substring(i * size, (i + 1) * size), 16));
    return [r * (255 / max), g * (255 / max), b * (255 / max), a / max];
  }
  const canonical = normalizeColor(input);
  return canonical === undefined ? [] : parseColor(canonical.toUpperCase());
}

/**
 * The text colour that reads on a saved panel background (#574): Grafana's
 * contrast text for it. Grafana's helper reads a translucent background over
 * the panel colour (background.primary), which the map sits on. A colour
 * Grafana's own parser reads is handed over as saved, exactly as before, so
 * its text colour is unchanged to the last rounding step (Grafana rounds an
 * 8-digit hex alpha to 3 decimals). Any other colour (named colours, which
 * Grafana rejects, `transparent`, space-separated rgb()) is handed over
 * normalized, and one that is not a colour at all counts as the panel colour.
 * An image background uses its colour part.
 */
export function contrastTextOn(background: unknown, theme: GrafanaTheme2): string {
  const raw =
    typeof background === 'string' && background.startsWith('image') ? background.split('|', 3)[1] : background;
  return theme.colors.getContrastText(readByGrafana(raw) ?? normalizeColor(raw) ?? theme.colors.background.primary);
}

// A saved colour as saved, when Grafana's own colour parser reads it to
// finite numbers; undefined when it throws on it or reads NaN.
export function readByGrafana(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  try {
    const { values } = colorManipulator.decomposeColor(value);
    const channels: unknown[] = Array.from(values);
    return channels.length >= 3 && channels.every((v) => Number.isFinite(Number(v))) ? value : undefined;
  } catch {
    return undefined;
  }
}

// The font family every map label is drawn in (the SVG's font-family). Text
// is measured in the same family, so label pills and collision boxes fit the
// text as drawn. Measuring in a different family than the one drawn made them
// a few pixels too wide or too narrow.
export const MAP_FONT_FAMILY = 'sans-serif';

// Taken from https://github.com/grafana/grafana/blob/main/packages/grafana-ui/src/utils/measureText.ts
// I want to ensure this function remains available regardless of Grafana version
let context: CanvasRenderingContext2D;
const cache = new Map<string, TextMetrics>();
const cacheLimit = 500;
let ctxFontStyle = '';

function getCanvasContext() {
  if (!context) {
    context = document.createElement('canvas').getContext('2d')!;
  }
  return context;
}

export function measureText(text: string, fontSize: number): TextMetrics {
  const fontStyle = `${fontSize}px ${MAP_FONT_FAMILY}`;
  // The font first: text + font ran the two together, so "1" at 19.25 px
  // and "11" at 9.25 px were one entry ("119.25px sans-serif"), and a label
  // took the width of whichever was measured first, on this map or another
  // drawn before it. Minimum Label Size (#545) measures at quarter sizes,
  // where these meet (#722). The font ends in the family, which no number
  // contains, so the two can't run together this way.
  const cacheKey = `${fontStyle}|${text}`;
  const fromCache = cache.get(cacheKey);

  if (fromCache) {
    return fromCache;
  }

  const context = getCanvasContext();

  if (ctxFontStyle !== fontStyle) {
    context.font = ctxFontStyle = fontStyle;
  }

  const metrics = context.measureText(text);

  if (cache.size === cacheLimit) {
    cache.clear();
  }

  cache.set(cacheKey, metrics);

  return metrics;
}

// Find the nearest place to snap to on the grid
export function nearestMultiple(input: number, grid: number): number {
  return Math.ceil(input / grid) * grid;
}

const LINK_ANCHORS: Anchor[] = [Anchor.Center, Anchor.Top, Anchor.Bottom, Anchor.Left, Anchor.Right];

/**
 * A link the panel can draw and lay out: both endpoints with an id and both
 * sides with a valid anchor. Hand-edited or partially provisioned dashboards
 * can save links missing any of these (#392); drawing, sizing and hover
 * chains use only drawable links, while the saved options keep them so the
 * link editor can repair or remove them.
 */
export const isDrawableLink = (l: Link | null | undefined): l is Link =>
  !!l &&
  !!l.nodes?.[0]?.id &&
  !!l.nodes?.[1]?.id &&
  LINK_ANCHORS.includes(l.sides?.A?.anchor as Anchor) &&
  LINK_ANCHORS.includes(l.sides?.Z?.anchor as Anchor);

// The widest stroke of a node's links at each anchor, Anchor.Center to
// Anchor.Right: of its drawable links that use that anchor at either end
// (-Infinity when none does). Worked out for every node in one pass over the
// links, once per links array (#722). Each node's size and each link end's
// position read it, and scanning every link for each of them made a render
// of a 1,000-node, 2,000-link map read the links millions of times. The
// editor and the panel replace a map's links array whenever they change a
// link, never edit it in place, so an array's strokes never go stale.
const anchorStrokeIndexes = new WeakMap<Link[], Map<string, number[]>>();
const NO_STROKES: readonly number[] = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity];

export function nodeAnchorStrokes(wm: Weathermap, nodeId: string): readonly number[] {
  let index = anchorStrokeIndexes.get(wm.links);
  if (!index) {
    index = new Map();
    for (const l of wm.links) {
      if (!isDrawableLink(l)) {
        continue;
      }
      // Math.max one stroke at a time is Math.max over all of them, NaN and
      // all, as the scans this replaces worked it out.
      const ends = l.nodes[0].id === l.nodes[1].id ? [l.nodes[0].id] : [l.nodes[0].id, l.nodes[1].id];
      for (const id of ends) {
        let strokes = index.get(id);
        if (!strokes) {
          strokes = [...NO_STROKES];
          index.set(id, strokes);
        }
        strokes[l.sides.A.anchor] = Math.max(strokes[l.sides.A.anchor], l.stroke);
        if (l.sides.Z.anchor !== l.sides.A.anchor) {
          strokes[l.sides.Z.anchor] = Math.max(strokes[l.sides.Z.anchor], l.stroke);
        }
      }
    }
    anchorStrokeIndexes.set(wm.links, index);
  }
  return index.get(nodeId) ?? NO_STROKES;
}

// Calculate the automatically determined widths for nodes with multiple links.
export function calculateRectangleAutoWidth(d: DrawnNode, wm: Weathermap): number {
  const widerSideLinks = Math.max(d.anchors[Anchor.Top].numLinks, d.anchors[Anchor.Bottom].numLinks);
  // Gets the maximum width of any link associated with this node.
  const strokes = nodeAnchorStrokes(wm, d.id);
  const maxLinkHeight = Math.max(strokes[Anchor.Bottom], strokes[Anchor.Top], 0);

  const maxWidth =
    maxLinkHeight * (widerSideLinks - 1) +
    wm.settings.link.spacing.horizontal * (widerSideLinks - 1) +
    d.padding.horizontal * 2;

  let final = 0;
  if (d.label !== undefined) {
    const labeledWidth = d.labelWidth + d.padding.horizontal * 2;
    if (!d.useConstantSpacing) {
      final = labeledWidth;
    } else {
      final = Math.max(labeledWidth, maxWidth);
    }
  } else {
    final = 0;
  }

  if (
    d.nodeIcon?.drawInside &&
    final < d.nodeIcon.padding.horizontal + d.nodeIcon.size.width + d.padding.horizontal * 2
  ) {
    final += d.nodeIcon.padding.horizontal + d.nodeIcon.size.width + d.padding.horizontal * 2 - final;
  }
  return final;
}

// Calculate the auto-determined height of a node's rectangle
export function calculateRectangleAutoHeight(d: DrawnNode, wm: Weathermap): number {
  const numLinks = Math.max(1, Math.max(d.anchors[Anchor.Left].numLinks, d.anchors[Anchor.Right].numLinks));
  // Gets the maximum height of any link associated with this node.
  const strokes = nodeAnchorStrokes(wm, d.id);
  const maxLinkHeight = Math.max(strokes[Anchor.Left], strokes[Anchor.Right]);
  const nodeFontSize = d.fontSize ?? wm.settings.fontSizing.node;
  let minHeight = nodeFontSize + 2 * d.padding.vertical; // fontSize + padding

  if (d.nodeIcon?.drawInside) {
    minHeight += d.nodeIcon.size.height + 2 * d.nodeIcon.padding.vertical;
  }

  if (d.nodeIcon && d.label === '') {
    minHeight -= nodeFontSize;
  }

  const linkHeight = maxLinkHeight + wm.settings.link.spacing.vertical + 2 * d.padding.vertical;
  const fullHeight = linkHeight * numLinks - wm.settings.link.spacing.vertical;
  let final = !d.compactVerticalLinks && fullHeight > minHeight ? fullHeight : minHeight;

  return final;
}

// Node geometry, relative to the node's center (d.x, d.y). MapNode draws with
// these, and link labels keep clear of the same boxes (#476).

// The y of the node label's text baseline line.
export function calculateTextY(d: DrawnNode): number {
  return d.nodeIcon?.drawInside ? d.nodeIcon.size.height / 2 + d.nodeIcon.padding.vertical : 0;
}

// Top-left x of the node's rectangle.
export function calculateRectX(d: DrawnNode, wm: Weathermap): number {
  return Math.min(
    -calculateRectangleAutoWidth(d, wm) / 2,
    d.label !== undefined
      ? -(measureText(d.label, d.fontSize ?? wm.settings.fontSizing.node).width / 2 + d.padding.horizontal)
      : 0
  );
}

// Top-left y of the node's rectangle.
export function calculateRectY(d: DrawnNode, wm: Weathermap): number {
  return -calculateRectangleAutoHeight(d, wm) / 2;
}

// Top y of the node's icon: inside the rectangle, above it, or centered when
// the node has no label.
export function calculateIconY(d: DrawnNode, wm: Weathermap): number {
  if (!d.nodeIcon) {
    return 0;
  }
  if (d.nodeIcon.drawInside) {
    return d.label!.length > 0
      ? -(
          d.nodeIcon.size.height +
          d.nodeIcon.padding.vertical +
          measureText(d.label!, d.fontSize ?? wm.settings.fontSizing.node).actualBoundingBoxAscent
        ) / 2
      : -d.nodeIcon.size.height / 2;
  }
  return d.label!.length > 0
    ? calculateTextY(d) -
        d.nodeIcon.size.height -
        calculateRectangleAutoHeight(d, wm) / 2 -
        1 -
        d.nodeIcon.padding.vertical
    : -d.nodeIcon.size.height / 2;
}

export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

// The boxes a node covers on the map, in panel coordinates: its rectangle
// (when drawn) and its icon (when it has one). VIA connection points cover
// nothing, so labels are never pushed away from them.
export function nodeDrawnBoxes(d: DrawnNode, wm: Weathermap): Box[] {
  if (d.isConnection || d.label === undefined) {
    return [];
  }
  const boxes: Box[] = [];
  if (d.label !== '' || d.nodeIcon?.drawInside) {
    const x1 = d.x + calculateRectX(d, wm);
    const y1 = d.y + calculateRectY(d, wm);
    boxes.push({
      x1,
      y1,
      x2: x1 + calculateRectangleAutoWidth(d, wm),
      y2: y1 + calculateRectangleAutoHeight(d, wm),
    });
  }
  if (d.nodeIcon && sanitizeUrl(d.nodeIcon.src) !== '') {
    const y1 = d.y + calculateIconY(d, wm);
    boxes.push({
      x1: d.x - d.nodeIcon.size.width / 2,
      y1,
      x2: d.x + d.nodeIcon.size.width / 2,
      y2: y1 + d.nodeIcon.size.height,
    });
  }
  return boxes;
}

// A label's rectangle by its half-size: hw along its text, hh across it. The
// text runs along `u` (a unit vector); without one it is horizontal.
export interface LabelHalf {
  hw: number;
  hh: number;
  u?: Position;
}

// Looked up once: see labelGrowth.ts.
const { abs, max, min } = Math;

// The range of t over which a label centered at origin + t * dir overlaps the
// box, or null if it never does. Separating axes: the label and the box
// overlap only where they overlap along all four of their edge directions.
function overlapRange(origin: Position, dir: Position, half: LabelHalf, b: Box): [number, number] | null {
  const ux = half.u ? half.u.x : 1;
  const uy = half.u ? half.u.y : 0;
  const [vx, vy] = [-uy, ux];
  const cx = (b.x1 + b.x2) / 2;
  const cy = (b.y1 + b.y2) / 2;
  let tNear = -Infinity;
  let tFar = Infinity;
  // The axes: x, y, along the text, across it. No list of them is made: this
  // runs many thousand times as the labels are laid out and grow (#722).
  for (let axis = 0; axis < 4; axis++) {
    const ax = axis === 0 ? 1 : axis === 1 ? 0 : axis === 2 ? ux : vx;
    const ay = axis === 0 ? 0 : axis === 1 ? 1 : axis === 2 ? uy : vy;
    const reach =
      half.hw * abs(ux * ax + uy * ay) +
      half.hh * abs(vx * ax + vy * ay) +
      ((b.x2 - b.x1) / 2) * abs(ax) +
      ((b.y2 - b.y1) / 2) * abs(ay);
    const p = (origin.x - cx) * ax + (origin.y - cy) * ay;
    const d = dir.x * ax + dir.y * ay;
    if (abs(d) < 1e-9) {
      if (abs(p) >= reach) {
        return null; // apart along this axis wherever the label is
      }
      continue;
    }
    const t1 = (-reach - p) / d;
    const t2 = (reach - p) / d;
    tNear = max(tNear, min(t1, t2));
    tFar = min(tFar, max(t1, t2));
    if (!(tNear < tFar)) {
      return null; // the other axes only narrow it
    }
  }
  return tNear < tFar ? [tNear, tFar] : null;
}

// Whether a label centered at `center` overlaps any of the boxes.
// The label's own reach along x and along y are overlapRange's first two
// separating axes, worked out once here (#722): most boxes are far away, and
// are ruled out by them without building the four axes for each. Only a box
// whose size and center are finite is ruled out early; any other box (a NaN
// or infinite edge, or a size that overflows) is decided by overlapRange
// alone, exactly as before.
export function labelHitsBoxes(center: Position, half: LabelHalf, boxes: Box[]): boolean {
  const { rx, ry } = halfReach(half);
  return boxes.some((b) => {
    const w = b.x2 - b.x1;
    const h = b.y2 - b.y1;
    const cx = (b.x1 + b.x2) / 2;
    const cy = (b.y1 + b.y2) / 2;
    if (
      [w, h, cx, cy].every(Number.isFinite) &&
      (Math.abs(center.x - cx) >= rx + w / 2 || Math.abs(center.y - cy) >= ry + h / 2)
    ) {
      return false;
    }
    return overlapRange(center, { x: 0, y: 0 }, half, b) !== null;
  });
}

const halfReach = (half: LabelHalf) => {
  const ux = Math.abs(half.u?.x ?? 1);
  const uy = Math.abs(half.u?.y ?? 0);
  return { rx: half.hw * ux + half.hh * uy, ry: half.hw * uy + half.hh * ux };
};

// The level box around a label centered at `center` (#722): a box it can
// overlap meets this one, so it is what to look up in a BoxIndex.
export function labelReach(center: Position, half: LabelHalf): Box {
  const { rx, ry } = halfReach(half);
  return { x1: center.x - rx, y1: center.y - ry, x2: center.x + rx, y2: center.y + ry };
}

// The smallest distance t >= from at which a label (see LabelHalf) centered
// at origin + t * dir (dir a unit vector) overlaps none of the boxes. Never
// more than maxT: a link too short to clear its node keeps the label on the
// link rather than pushing it past the far end.
export function clearOfBoxes(
  origin: Position,
  dir: Position,
  from: number,
  half: LabelHalf,
  boxes: Box[],
  maxT: number
): number {
  const gap = 2;
  const ranges: Array<[number, number]> = [];
  for (const b of boxes) {
    const r = overlapRange(origin, dir, half, b);
    if (r) {
      ranges.push(r);
    }
  }
  let t = from;
  // Step past each range the label is inside; ranges can chain (label box,
  // then the icon above it), so repeat until nothing moves it.
  for (let pass = 0; pass <= ranges.length; pass++) {
    let moved = false;
    for (const [tNear, tFar] of ranges) {
      if (t > tNear && t < tFar + gap) {
        t = tFar + gap;
        moved = true;
      }
    }
    if (!moved) {
      break;
    }
  }
  return Math.min(t, Math.max(from, maxT));
}

// Generate a basic Node at a certain position and with a certain label.
export function generateBasicNode(label: string, position: [number, number], theme: GrafanaTheme2): Node {
  return {
    id: uuidv4(),
    position,
    label,
    anchors: {
      0: { numLinks: 0, numFilledLinks: 0 },
      1: { numLinks: 0, numFilledLinks: 0 },
      2: { numLinks: 0, numFilledLinks: 0 },
      3: { numLinks: 0, numFilledLinks: 0 },
      4: { numLinks: 0, numFilledLinks: 0 },
    },
    useConstantSpacing: false,
    compactVerticalLinks: false,
    padding: {
      vertical: 4,
      horizontal: 10,
    },
    colors: {
      font: theme.colors.secondary.contrastText,
      background: theme.colors.secondary.main,
      border: theme.colors.secondary.border,
      statusDown: '#ff0000',
    },
    nodeIcon: {
      src: '',
      name: '',
      size: {
        width: 0,
        height: 0,
      },
      padding: {
        vertical: 0,
        horizontal: 0,
      },
      drawInside: false,
    },
    isConnection: false,
  };
}

export function generateBasicLink(nodes?: [Node, Node]): Link {
  return {
    id: uuidv4(),
    nodes: nodes ? nodes : ([] as unknown as [Node, Node]),
    sides: {
      A: {
        bandwidth: 0,
        bandwidthQuery: undefined,
        query: undefined,
        labelOffset: 55,
        anchor: Anchor.Right,
        dashboardLink: '',
      },
      Z: {
        bandwidth: 0,
        bandwidthQuery: undefined,
        query: undefined,
        labelOffset: 55,
        anchor: Anchor.Left,
        dashboardLink: '',
      },
    },
    units: undefined,
    arrows: {
      width: 8,
      height: 10,
      offset: 2,
    },
    stroke: 8,
    showThroughputPercentage: false,
  };
}

// Handle file uploading errors consistently
export function handleFileUploadErrors(files: FileList | null): void {
  if (files && files[0]) {
    if (files[0].size > 1000000) {
      throw new Error('File must be less than 1MB in size.');
    }
    if (!files[0].type.startsWith('image')) {
      throw new Error('File type must be an image format.');
    }
  }
}

/**
 * Every string in a saved value that can hold a Grafana template variable
 * (`$var`, `${var}`, `[[var]]`), in a stable order (#566). The panel resolves
 * these on each render Grafana asks for (not on its own hover renders) and
 * rebuilds what it drew from them when the result changes, so a variable
 * change is shown even when the host keeps the same options, data and
 * replaceVariables function. Collected once per options change; strings
 * without a variable never need resolving again.
 */
export function templatedStrings(value: unknown, out: string[] = [], depth = 0): string[] {
  if (typeof value === 'string') {
    if (value.includes('$') || value.includes('[[')) {
      out.push(value);
    }
  } else if (value && typeof value === 'object' && depth < 8) {
    for (const v of Array.isArray(value) ? value : Object.values(value)) {
      templatedStrings(v, out, depth + 1);
    }
  }
  return out;
}

/**
 * Is a display layer visible? (#269) Absent settings, an absent block, and an
 * absent field all mean VISIBLE, so a saved map without any layer config —
 * i.e. every map that existed before this feature — renders unchanged.
 * Centralised so the "absent means visible" default cannot drift between the
 * render sites and the editor.
 */
export function isLayerVisible(wm: Weathermap | undefined | null, layer: keyof LayerVisibility): boolean {
  return wm?.settings?.layers?.[layer] !== false;
}

/**
 * The color scales of a map (#469): the default scale, read from today's
 * panel-wide fields exactly as the panel has always read them, and each
 * extra scale profile by id. The one place the "absent means today" rule for
 * scales lives, so the links, the legend and the editor cannot disagree.
 *
 * - The default keeps the saved threshold order unless Signed Values is on
 *   (#461), so existing maps resolve colors exactly as before.
 * - A profile always sorts its thresholds: it has no saved behavior to keep.
 * - Saved options are hand-editable: a non-array `scaleProfiles`, entries
 *   that aren't objects, and entries without a non-empty string id are
 *   ignored. On duplicate ids the first one wins, as for duplicate series
 *   names (#204).
 */
export interface MapScales {
  fallback: ResolvedScale;
  byId: Map<string, ResolvedScale>;
}

export function resolveScales(wm: Weathermap | undefined | null): MapScales {
  const signed = wm?.settings?.link?.signedValues === true;
  const fallback: ResolvedScale = {
    key: undefined,
    thresholds: signed ? sortThresholds(wm?.scale) : (wm?.scale ?? []),
    mode: wm?.settings?.colorScaleMode === 'value' ? 'value' : 'percent',
    unit: wm?.settings?.scale?.scaleUnit,
    signed,
    title: wm?.settings?.scale?.title ?? '',
    showLegend: true,
  };
  const byId = new Map<string, ResolvedScale>();
  savedScaleProfiles(wm).forEach((p) => {
    const name = typeof p.name === 'string' ? p.name : '';
    const legend: Partial<NonNullable<ScaleProfile['legend']>> =
      p.legend && typeof p.legend === 'object' ? p.legend : {};
    byId.set(p.id, {
      key: p.id,
      thresholds: sortThresholds(p.thresholds),
      mode: p.mode === 'value' ? 'value' : 'percent',
      unit: typeof p.unit === 'string' && p.unit !== '' ? p.unit : undefined,
      signed: p.signedValues === true,
      title: typeof legend.title === 'string' && legend.title.trim() !== '' ? legend.title : name,
      showLegend: legend.show !== false,
    });
  });
  return { fallback, byId };
}

/**
 * The saved scale profiles a map can use (#469), in saved order: entries
 * that are objects with a non-empty string id, the first of each id. Other
 * fields are as saved; read them defensively (resolveScales does).
 */
export function savedScaleProfiles(wm: Pick<Weathermap, 'scaleProfiles'> | undefined | null): ScaleProfile[] {
  const profiles: unknown = wm?.scaleProfiles;
  if (!Array.isArray(profiles)) {
    return [];
  }
  const seen = new Set<string>();
  return profiles.filter((p: Partial<ScaleProfile> | null | undefined): p is ScaleProfile => {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || p.id === '' || seen.has(p.id)) {
      return false;
    }
    seen.add(p.id);
    return true;
  });
}

/**
 * The scale a link uses (#469): its profile, or the default when it has none
 * or names a profile that doesn't exist.
 */
export function scaleForLink(scales: MapScales, link: Pick<Link, 'scaleProfile'> | undefined | null): ResolvedScale {
  const id: unknown = link?.scaleProfile;
  return (typeof id === 'string' && scales.byId.get(id)) || scales.fallback;
}

/**
 * A color made opaque over a base color (#469): a color with alpha below 1
 * (`#00000000`, `rgba(…, 0.5)`, `transparent`) is blended over `base`, so a
 * backing drawn in it really hides what is under it. Opaque colors, and
 * anything that doesn't read as a color with alpha, pass through unchanged
 * (callers validate colors first, e.g. with safeCssColor).
 */
export function opaqueOver(color: string, base: string): string {
  try {
    const [r, g, b, a = 1] = colorManipulator.decomposeColor(colorManipulator.asRgbString(color)).values;
    if (a >= 1) {
      return color;
    }
    const [br, bg, bb] = colorManipulator.decomposeColor(colorManipulator.asRgbString(base)).values;
    const mix = (f: number, k: number) => Math.round(k + (f - k) * Math.max(0, a));
    return `rgb(${mix(r, br)}, ${mix(g, bg)}, ${mix(b, bb)})`;
  } catch {
    return base;
  }
}

/**
 * Fits the stack of legend blocks into its panel (#469). Run on the DOM after
 * each commit, with no React state, so it never costs a second render.
 *
 * - The stack ends `gap` px above the panel bottom, or above any bottom
 *   overlay it would cover or be covered by (the timeline bar, and the
 *   `overlays` passed in: the corner timestamp, the animation legend) when
 *   that overlay is under it horizontally. An overlay is an element, read
 *   where it shows, or a box in the panel's CSS pixels, such as where the
 *   animation legend or the timestamp is being placed (legendPlacement.ts
 *   fits the stack while it places them, #711, #544).
 * - It ends `gap` px before the right edge.
 * - When the legend position leaves less room than its first block, the
 *   stack moves up (and left) far enough to show that block in full, never
 *   past the panel's top or left edge.
 *
 * All of it in the panel's CSS pixels, the pixels the stack's size and
 * translate are given in. The boxes the browser reports are on screen:
 * `scale` is the panel's scale on screen (screenScaleOf), which a scaled
 * ancestor (transform: scale(), zoom) makes other than 1, and they are
 * divided by it.
 *
 * A panel with no size (no layout yet, or jsdom) is left alone.
 */
export function fitLegendStack(
  stack: HTMLElement,
  panel: HTMLElement,
  topPercent: number,
  leftPercent: number,
  gap: number,
  overlays: Array<Element | { left: number; top: number; width: number; height: number } | null | undefined> = [],
  scale: { x: number; y: number } = { x: 1, y: 1 }
): void {
  const box = panel.getBoundingClientRect();
  if (!box.width || !box.height) {
    return;
  }
  const width = box.width / scale.x;
  const height = box.height / scale.y;
  const topPx = (height * Math.min(100, Math.max(0, topPercent))) / 100;
  const leftPx = (width * Math.min(100, Math.max(0, leftPercent))) / 100;
  const first = stack.firstElementChild as HTMLElement | null;
  const minHeight = first?.offsetHeight ?? 0;
  const minWidth = first?.offsetWidth ?? 0;
  // Horizontal first: which overlays are under the stack depends on where
  // it ends up. From the panel's left edge.
  const roomWidth = width - leftPx - gap;
  const shiftX = roomWidth < minWidth ? Math.min(leftPx, minWidth - roomWidth) : 0;
  const stackLeft = leftPx - shiftX;
  const stackRight = stackLeft + Math.max(stack.offsetWidth, minWidth);
  // An element is read on screen, from the panel's top-left corner, in CSS
  // pixels; a box is in them already.
  const inPanel = (r: DOMRect) => ({
    left: (r.left - box.left) / scale.x,
    top: (r.top - box.top) / scale.y,
    width: r.width / scale.x,
    height: r.height / scale.y,
  });
  let reserve = 0;
  [...Array.from(panel.querySelectorAll('[data-testid="weathermap-timeline"]')), ...overlays].forEach((overlay) => {
    const o = overlay instanceof Element ? inPanel(overlay.getBoundingClientRect()) : overlay;
    if (!o || o.width <= 0 || o.height <= 0) {
      return;
    }
    if (o.left + o.width > stackLeft && o.left < stackRight) {
      reserve = Math.max(reserve, height - o.top);
    }
  });
  const roomHeight = height - topPx - reserve - gap;
  const shiftY = roomHeight < minHeight ? Math.min(topPx, minHeight - roomHeight) : 0;
  stack.style.maxHeight = `${Math.max(0, roomHeight + shiftY)}px`;
  stack.style.maxWidth = `${Math.max(0, roomWidth + shiftX)}px`;
  stack.style.transform = shiftX || shiftY ? `translate(${-shiftX}px, ${-shiftY}px)` : '';
}

/**
 * The unit a scale lends to links without Link Units of their own (#469):
 * a value-mode profile's Scale Unit. The default scale and percent-mode
 * profiles lend none, so links on them keep today's unit chain.
 */
export function profileLinkUnit(scale: ResolvedScale): string | undefined {
  return scale.key !== undefined && scale.mode === 'value' ? scale.unit : undefined;
}

/**
 * The unit a link's values are written in, everywhere they are written:
 * value labels, tooltip rows and the tooltip graph (#469). Link Units, else
 * the unit its profile lends, else the panel's Default Link Units, else bps.
 * For a link on the default scale this is exactly the chain used before
 * profiles.
 */
export function linkUnits(
  link: Pick<Link, 'units' | 'scaleProfile'> | undefined | null,
  scales: MapScales,
  defaultUnits: string | undefined
): string {
  return link?.units || profileLinkUnit(scaleForLink(scales, link)) || defaultUnits || 'bps';
}

/**
 * The opacity a value label's second reading (#470) is drawn at, in the
 * label's own font color over the pill: 0.7, or more, up to 1, as far as it
 * takes to keep at least 4.5:1 contrast (WCAG AA) against the pill. A font
 * that is already below 4.5:1 is not dimmed at all. Colors are the map's
 * saved label colors, read as drawn: a translucent pill (8-digit hex,
 * rgba(), `transparent`) over `behind`, the panel background, and a
 * translucent font over the pill. A panel background that is itself
 * translucent is read over `beneath`, the color under the map (Grafana's panel
 * color, background.primary, as its own contrast helper uses), not over
 * black. Named colors count too. A string that is not a color, or a map
 * without them, gets 0.8.
 */
export function secondReadingOpacity(font: string, pill: string, behind?: string, beneath?: string): number {
  try {
    // `top` drawn over `base`, as rgb: a translucent color blends into what
    // is under it.
    const over = (top: number[], base: number[] | undefined) =>
      [0, 1, 2].map((i) => (base ? base[i] + (top[i] - base[i]) * top[3] : top[i]));
    const p = colorChannels(pill);
    const ground = beneath !== undefined && beneath !== '' ? [...colorChannels(beneath).slice(0, 3), 1] : undefined;
    // A translucent pill is drawn over the panel background (its color part
    // when the panel has a background image), and a translucent panel over
    // the color under the map.
    const panel =
      behind !== undefined && behind !== ''
        ? colorChannels(behind.startsWith('image') ? behind.split('|', 3)[1] : behind)
        : undefined;
    const under = panel ? [...over(panel, ground), 1] : ground;
    const bg = over(p, under);
    const fg = colorChannels(font);
    // The font as drawn on the pill, then dimmed further toward the pill.
    const solid = [0, 1, 2].map((i) => bg[i] + (fg[i] - bg[i]) * fg[3]);
    const pillRgb = `rgb(${bg.join(',')})`;
    for (let step = 70; step < 100; step += 5) {
      const dimmed = solid.map((v, i) => bg[i] + ((v - bg[i]) * step) / 100);
      if (colorManipulator.getContrastRatio(`rgb(${dimmed.join(',')})`, pillRgb) >= 4.5) {
        return step / 100;
      }
    }
    return 1;
  } catch {
    return 0.8;
  }
}

// A CSS color's [r, g, b, alpha]: hex (3, 4, 6 or 8 digits), rgb(a) and
// hsl(a) as Grafana reads them, and anything else the browser reads (named
// colors, `transparent`) through normalizeColor (#574). Throws on a string
// that is not a color.
const colorChannels = (color: string): number[] => {
  if (typeof color !== 'string' || color.trim() === '') {
    throw new Error('no color');
  }
  let parts: ReturnType<typeof colorManipulator.decomposeColor>;
  try {
    parts = colorManipulator.decomposeColor(color);
  } catch {
    const normalized = normalizeColor(color);
    if (normalized === undefined) {
      throw new Error(`not a color: ${color}`);
    }
    parts = colorManipulator.decomposeColor(normalized);
  }
  if (parts.type.startsWith('hsl')) {
    parts = colorManipulator.decomposeColor(colorManipulator.hslToRgb(colorManipulator.recomposeColor(parts)));
  }
  const [r, g, b, a] = parts.values.map(Number);
  if (![r, g, b].every(Number.isFinite)) {
    throw new Error(`not a color: ${color}`);
  }
  return [r, g, b, parts.type.endsWith('a') && Number.isFinite(a) ? a : 1];
};

/**
 * A node label's text colour on its status fill (Color Target = Background or
 * Both):
 * the saved font colour while it reads on the fill (WCAG AA, 4.5:1, for the
 * small label text), else black or white, whichever contrasts more with it.
 * `fill` is the fill as drawn (solid over the panel). A colour that does not
 * parse keeps the font colour, as before.
 */
export function readableTextOnFill(font: string, fill: string): string {
  try {
    const bg = colorChannels(fill);
    const fg = colorChannels(font);
    const fillRgb = `rgb(${bg.slice(0, 3).join(',')})`;
    const drawn = [0, 1, 2].map((i) => bg[i] + (fg[i] - bg[i]) * fg[3]);
    if (colorManipulator.getContrastRatio(`rgb(${drawn.join(',')})`, fillRgb) >= 4.5) {
      return font;
    }
    return colorManipulator.getContrastRatio('#000000', fillRgb) >=
      colorManipulator.getContrastRatio('#ffffff', fillRgb)
      ? '#000000'
      : '#ffffff';
  } catch {
    return font;
  }
}

// Between a side's first and second reading on its label (#470): a comma,
// as the editor joins facts, not a middot.
export const SECOND_READING_SEPARATOR = ', ';

/**
 * A side's label text split into its first reading and, when the side shows
 * one (#470), its second. A DOWN label, and a side without a second reading,
 * are all first reading.
 */
export function splitSecondReading(side: Pick<DrawnLinkSide, 'currentText' | 'secondaryQuery' | 'secondaryText'>): {
  first: string;
  second?: string;
} {
  const text = `${side.currentText}`;
  const run =
    side.secondaryQuery && side.secondaryText !== undefined
      ? `${SECOND_READING_SEPARATOR}${side.secondaryText}`
      : undefined;
  if (run === undefined || !text.endsWith(run)) {
    return { first: text };
  }
  return { first: text.slice(0, text.length - run.length), second: side.secondaryText };
}

/**
 * What a link calls its second reading (#470): its saved label, trimmed, or
 * undefined when it has none (the tooltip then says "Second reading"). Saved
 * options are hand-editable, so anything but a non-blank string is none.
 */
export function secondReadingLabel(link: Pick<Link, 'secondaryLabel'> | undefined | null): string | undefined {
  const label: unknown = link?.secondaryLabel;
  return typeof label === 'string' && label.trim() !== '' ? label.trim() : undefined;
}

/** The most decimal places a Decimals override can ask for (#557). */
export const MAX_DECIMALS = 10;

/**
 * The decimal places a tooltip metric or a link's Bandwidth row is written
 * with (#557): its own override when that is a whole number from 0 to
 * MAX_DECIMALS, else the panel's. Saved options are hand-editable, so any
 * other value is no override.
 */
export function decimalsOrPanel(override: unknown, panel: number | undefined): number | undefined {
  return typeof override === 'number' && Number.isInteger(override) && override >= 0 && override <= MAX_DECIMALS
    ? override
    : panel;
}

/**
 * The text a tooltip metric shows for `value` (#557): the text of its first
 * value mapping whose value equals it, or undefined when none does (the row
 * then shows the number). Saved options are hand-editable, so a mapping
 * without a finite number or a non-blank text string matches nothing.
 */
export function mappedMetricText(value: number, mappings: unknown): string | undefined {
  if (!Array.isArray(mappings)) {
    return undefined;
  }
  for (const m of mappings) {
    if (
      m &&
      typeof m === 'object' &&
      typeof m.value === 'number' &&
      m.value === value &&
      typeof m.text === 'string' &&
      m.text.trim() !== ''
    ) {
      return m.text;
    }
  }
  return undefined;
}

/**
 * Whether a link tooltip metric belongs to the whole link (#557): one row
 * with no side. Only the saved 'link' is; anything else, absent included, is
 * per side, as every metric was before the option.
 */
export function isWholeLinkMetric(metric: { scope?: unknown } | undefined | null): boolean {
  return metric?.scope === 'link';
}

/**
 * A link's name (#557): its saved name, trimmed, or undefined when it has
 * none (it is then named by its ends, "A → Z"). Saved options are
 * hand-editable, so anything but a non-blank string is none.
 */
export function linkDisplayName(link: Pick<Link, 'name'> | undefined | null): string | undefined {
  const name: unknown = link?.name;
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : undefined;
}

/**
 * What a link calls its capacity (#557): its saved capacityLabel, trimmed,
 * or undefined when it has none (the tooltip then says "Bandwidth").
 * Anything but a non-blank string is none.
 */
export function capacityName(link: Pick<Link, 'capacityLabel'> | undefined | null): string | undefined {
  const label: unknown = link?.capacityLabel;
  return typeof label === 'string' && label.trim() !== '' ? label.trim() : undefined;
}

/**
 * The unit a link's second reading (#470) is written in: its own
 * secondaryUnits, else the link's own unit (linkUnits), so it follows the
 * same chain as the link's values. Saved options are hand-editable, so
 * anything but a non-empty string is no unit of its own.
 */
export function secondReadingUnits(
  link: Pick<Link, 'units' | 'scaleProfile' | 'secondaryUnits'> | undefined | null,
  scales: MapScales,
  defaultUnits: string | undefined
): string {
  const own: unknown = link?.secondaryUnits;
  return typeof own === 'string' && own !== '' ? own : linkUnits(link, scales, defaultUnits);
}

/**
 * What a node's status query reports, as MapNode draws it:
 * - 'none': no status query, so the node shows no status;
 * - 'down': (without value mappings) a value below 1, a down status word
 *   included (#669, statusWordReading), or no sample when missing data shows
 *   as Down. The node takes its statusDown color;
 * - 'up': (without value mappings) a value of 1 or more, or no sample when
 *   missing data shows as Lowest threshold. No color change;
 * - 'mapped': a value matched against the node's value mappings; `color` is
 *   the mapping's color, or null when no mapping applies;
 * - 'unknown' (#568): no sample, when missing data shows as Unknown. Neither
 *   up nor down: a grey dashed outline and a "?" badge.
 * No sample means the query failed, returned no series for the binding, or
 * the series has no sample in the window (empty buckets don't count, #539;
 * see lastStatusSample) or, while scrubbed, none at or before that time. A
 * failed query's frames are not read unless missing data shows as Down,
 * which reads them as it always has.
 * The one rule for the node's color and its accessible name, so the two
 * cannot disagree.
 */
export interface NodeStatus {
  state: 'none' | 'down' | 'up' | 'mapped' | 'unknown';
  value?: number;
  color: string | null;
}

/**
 * A live node status sample (#539): the last sample in the window that is not
 * an empty bucket. Elasticsearch date histograms and Graphite often end the
 * window with an empty bucket (null), and reading the raw last sample took
 * that for no data, so the node read DOWN. Skipped: empty buckets (null,
 * undefined and the empty string) and non-finite numbers (#632). A status
 * query that divides by zero ends in NaN or Infinity, which compared as "not
 * below 1" and read up while a link on the same series read down; link status
 * skips them too. Every other sample, text, a blank string or a boolean
 * included, is returned as it is. nodeStatus reads a status word as 1 or 0
 * (#669, statusWordReading) and compares and names any other sample exactly
 * as it always has, so a saved map bound to other text reads as before. A
 * series with nothing else has no sample (undefined).
 */
function lastStatusSample(values: ArrayLike<unknown> | null | undefined): unknown {
  if (!values) {
    return undefined;
  }
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v))) {
      continue;
    }
    return v;
  }
  return undefined;
}

export function nodeStatus(
  node: Pick<DrawnNode, 'statusQuery' | 'statusValueMappings' | 'statusValueMappingMode' | 'colors' | 'missingData'>,
  series: DataFrame[],
  scrubTimeMs?: number | null,
  // How missing data shows (#568; without it, Down, as before the option),
  // and `memo`: the time-axis memo of the data snapshot `series` comes from
  // (timeAxisMemo), so each time axis is worked out once per snapshot (#707),
  // scrubbed or live (#722).
  options?: Partial<StatusOptions> & { memo?: TimeAxisMemo }
): NodeStatus {
  if (!node.statusQuery) {
    return { state: 'none', color: null };
  }
  const scrubAt = scrubTimeMs ?? null;
  const memo = options?.memo;
  // Missing data shows as (#568): the node's own choice, else the panel's.
  // Without options (no panel) the default is Down, as before the option.
  const missingData = resolveMissingData(node.missingData, options?.missingData ?? 'down');
  // A failed query's series hold no reading, except where missing data shows
  // as Down, which reads them as it always has.
  const failedRefIds = missingData !== 'down' ? options?.failedRefIds : undefined;
  const matches: Array<number | null | undefined> = [];
  // Only the frames that hold a series of this name, from an index built
  // once per data snapshot, not every series of every frame for each node
  // (#722). A transient empty or valueless frame (fresh exporter, scrape gap,
  // regex matching nothing) must not take down the whole panel (#178) —
  // series resolution throws for frames without a value field, and the index
  // leaves such frames out. Wide frames carry one bindable series per value
  // field (#260).
  for (const { frame, fields } of framesWithSeries(series, node.statusQuery)) {
    const failed = failedRefIds !== undefined && isFailedFrame(frame, failedRefIds);
    try {
      // The frame's time axis, found once for all its series (#707).
      const time = getTimeField(frame, memo);
      for (const field of fields) {
        if (failed) {
          // No reading, in this series' place: the first series of the name
          // is the binding, as for links and the query picker, so a later
          // series of the same name never stands in for it.
          matches.push(undefined);
          continue;
        }
        // Timeline scrubbing (#201): while scrubbing, node status replays
        // the raw value at the selected time (step-hold like link values,
        // but without their throughput negative-clamp — negative status
        // values are legitimate mapping inputs and must resolve like live
        // mode). A series with no time axis has no history, so it reads as
        // it does live, at every moment: a table with no time column (#676),
        // or a single value field (#665). Under Unknown (#568), a time
        // before the series' first sample has no reading, as it has none
        // when the series starts with empty buckets; Down and Lowest
        // threshold read the first sample there, as they always have.
        const times = scrubAt === null ? undefined : seriesTimes(frame, field, time);
        if (scrubAt !== null && times) {
          matches.push(
            sampleAtTime(times, field.values as Array<number | null | undefined>, scrubAt, {
              strict: missingData === 'unknown',
              memo,
            })
          );
          continue;
        }
        // Live, the series is read in time order: the last sample is the
        // latest, whichever way the rows run (#722).
        const live = inTimeOrder(frame, field, memo, time);
        if (isValueMappingMode(node.statusValueMappingMode)) {
          // A per-node Value Display Mode override.
          matches.push(aggregateFieldValues(live, node.statusValueMappingMode, { preserveNegative: true }));
        } else if (missingData === 'down') {
          // Live mode: the last sample in the window that is not an empty
          // bucket, as it is, except that a status word reads as toReading
          // reads it (#669): a node on "down" read up, as all text did.
          const sample = lastStatusSample(live);
          const word = typeof sample === 'string' ? statusWordReading(sample) : undefined;
          matches.push((word ?? sample) as number | null | undefined);
        } else {
          // Unknown and Lowest threshold (#568): the last sample that is a
          // reading, as link values and the timeline read it. A status word
          // reads as 1 or 0 (#669); a NaN, Infinity or other text sample is
          // no reading here, never an up.
          matches.push(aggregateFieldValues(live, 'last', { preserveNegative: true }));
        }
      }
    } catch (e) {
      continue;
    }
  }

  // A null sample (no data at that instant) is treated as missing.
  const rawValue = matches.length > 0 ? (matches[0] ?? undefined) : undefined;

  if (rawValue === undefined) {
    if (missingData === 'unknown') {
      return { state: 'unknown', color: null };
    }
    if (missingData === 'lowestThreshold') {
      return { state: 'up', color: null };
    }
    return { state: 'down', color: node.colors.statusDown };
  }
  if (node.statusValueMappings && node.statusValueMappings.length > 0) {
    // Threshold matching: apply the highest threshold whose value <= rawValue
    const sorted = [...node.statusValueMappings].sort((a, b) => a.value - b.value);
    const match = sorted.filter((m) => m.value <= rawValue).pop();
    return { state: 'mapped', value: rawValue, color: match ? match.color : null };
  }
  return rawValue < 1
    ? { state: 'down', value: rawValue, color: node.colors.statusDown }
    : { state: 'up', value: rawValue, color: null };
}

/**
 * A node's mapped status in words, for a viewer who can't tell its color: the
 * Status Legend's label for the mapped color, or else the status value,
 * formatted as a unitless number. Null
 * when the node shows no mapped color. Colors match however they are written
 * ("#FF9830", "#ff9830", "rgb(255, 152, 48)").
 */
export function mappedStatusText(
  status: NodeStatus,
  legend: Array<{ color: string; label: string }> | undefined
): string | null {
  if (status.state !== 'mapped' || !status.color) {
    return null;
  }
  const key = (c: string) => {
    try {
      return colorManipulator.asHexString(c).toLowerCase();
    } catch (e) {
      return c.trim().toLowerCase();
    }
  };
  const mine = key(status.color);
  const item = (Array.isArray(legend) ? legend : []).find(
    (i) => i && typeof i.color === 'string' && typeof i.label === 'string' && i.label.trim() && key(i.color) === mine
  );
  if (item) {
    return item.label.trim();
  }
  // The value as Grafana writes a number with no unit, to a sensible number of
  // decimals ("0.123", not "0.123456789"); a whole number as it is.
  return typeof status.value === 'number' && Number.isFinite(status.value)
    ? formatValueText(getUnitFormatter('none')(status.value))
    : String(status.value);
}

/**
 * Numeric <input> handlers receive NaN from valueAsNumber when the field is
 * blank or mid-edit (e.g. "-"). NaN must never reach the saved options — it
 * propagates into SVG geometry and the viewBox. Required numeric fields keep
 * their previous valid value instead; 0 is a valid value.
 */
export function finiteOrFallback(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Color-scale thresholds ordered low to high, as a new array (#461). The color
 * lookup and the legend both assume ascending order, which the editor keeps
 * but hand-edited or provisioned JSON does not guarantee. Signed-value maps
 * use this so a scale like [0, -41, -100, -36] still reads correctly; the
 * saved array is never reordered in place.
 */
export function sortThresholds(scale: Threshold[] | null | undefined): Threshold[] {
  // Saved options are hand-editable: a non-array scale reads as empty, and an
  // entry without a finite numeric threshold is skipped rather than allowed
  // to throw during render or sort unpredictably.
  if (!Array.isArray(scale)) {
    return [];
  }
  return scale
    .filter((t): t is Threshold => !!t && typeof t === 'object' && Number.isFinite(t.percent))
    .sort((a, b) => a.percent - b.percent);
}

/**
 * A node's `[x, y]` as finite numbers (#339).
 *
 * `position` comes straight out of saved `options.weathermap`, which is
 * hand-editable, copy-pasteable between dashboards, and can arrive truncated
 * from a partial import. Reading `position[0]` directly meant a missing or
 * `null` position threw and took down the WHOLE panel, while `[NaN, 300]`,
 * `[Infinity, 300]`, a short array, `[]` or `{}` rendered `NaN` into every
 * coordinate derived from it — link endpoints, polyline points, arrow
 * polygons, gradient axes, label placement.
 *
 * This coerces at the RENDER boundary and never rewrites the saved value: a
 * bad coordinate must not be silently persisted over (`options.weathermap` is
 * user data). A node whose position cannot be read draws at `fallback`, so it
 * stays visible and fixable instead of vanishing or killing the panel.
 *
 * Numeric strings are accepted because they already worked — every consumer
 * put them through arithmetic that coerced them, so rejecting them now would
 * break maps that render fine today.
 */
export function finitePosition(pos: unknown, fallback = 0): [number, number] {
  const arr = Array.isArray(pos) ? pos : [];
  // The fallback is normalized too. A caller passing a non-finite fallback
  // would otherwise reintroduce exactly what this helper exists to remove —
  // finitePosition([NaN, 0], NaN) would hand back [NaN, 0].
  const safeFallback = Number.isFinite(fallback) ? fallback : 0;
  return [finiteOrFallback(Number(arr[0]), safeFallback), finiteOrFallback(Number(arr[1]), safeFallback)];
}

/** Optional numeric fields: blank or unparsable input becomes undefined. */
export function parseOptionalFiniteNumber(raw: string): number | undefined {
  if (raw.trim() === '') {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Whether a saved weathermap was written by a newer plugin release than this
 * one (a rollback, or a mixed fleet sharing dashboards). Such a map is shown
 * as saved and never migrated down or saved back: its version marker and any
 * settings this release doesn't know must survive.
 */
export function isNewerSchema(wm: Weathermap | undefined | null): boolean {
  return typeof wm?.version === 'number' && Number.isFinite(wm.version) && wm.version > CURRENT_VERSION;
}

/**
 * The settings render code reads directly, and the type each must have
 * (#224, #232). needsMigration() asks for every one of them, and
 * handleVersionedStateUpdates() makes sure of every one (#584).
 */
const REQUIRED_SETTINGS: ReadonlyArray<readonly [string[], 'number' | 'string']> = [
  [['link', 'spacing', 'horizontal'], 'number'],
  [['link', 'spacing', 'vertical'], 'number'],
  [['link', 'stroke', 'color'], 'string'],
  [['link', 'label', 'background'], 'string'],
  [['link', 'label', 'border'], 'string'],
  [['link', 'label', 'font'], 'string'],
  [['fontSizing', 'node'], 'number'],
  [['fontSizing', 'link'], 'number'],
  [['panel', 'panelSize', 'width'], 'number'],
  [['panel', 'panelSize', 'height'], 'number'],
  [['panel', 'offset', 'x'], 'number'],
  [['panel', 'offset', 'y'], 'number'],
  [['panel', 'zoomScale'], 'number'],
  [['panel', 'backgroundColor'], 'string'],
  [['tooltip', 'fontSize'], 'number'],
  [['scale', 'position', 'x'], 'number'],
  [['scale', 'position', 'y'], 'number'],
  [['scale', 'size', 'width'], 'number'],
  [['scale', 'size', 'height'], 'number'],
  [['scale', 'fontSizing', 'title'], 'number'],
  [['scale', 'fontSizing', 'threshold'], 'number'],
];

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Whether a saved weathermap needs the defaults deep-merge before render.
 * True for old/missing schema versions AND for current-or-newer maps whose
 * nested settings are incomplete (hand-edited or provisioned JSON) — render
 * code dereferences these shapes directly, so a malformed map must repair
 * through the same migration path (#224). A complete map saved by a newer
 * release needs nothing.
 */
export function needsMigration(wm: Weathermap | undefined | null): boolean {
  if (!wm) {
    return false;
  }
  if (typeof wm.version !== 'number' || !Number.isFinite(wm.version) || wm.version < CURRENT_VERSION) {
    return true;
  }
  const get = (o: unknown, keys: string[]): unknown =>
    keys.reduce(
      (acc: unknown, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined),
      o
    );
  const st = wm.settings as unknown;
  // Validate the leaves render code dereferences — presence of an empty
  // object (e.g. panelSize: {}) must also trigger repair.
  return !(
    st &&
    REQUIRED_SETTINGS.every(([keys, type]) =>
      type === 'number' ? isFiniteNumber(get(st, keys)) : typeof get(st, keys) === 'string'
    ) &&
    get(st, ['panel', 'grid'])
  );
}

/**
 * The map-wide link width and arrow size of a map saved before schema v7 of
 * the original plugin (#585), where they are finite numbers.
 */
function preV7LinkSizes(settings: unknown): {
  oldWidth: number | undefined;
  oldArrows: Partial<Record<'width' | 'height' | 'offset', number>> | undefined;
} {
  const st = (settings && typeof settings === 'object' ? settings : {}) as {
    link?: { stroke?: { width?: unknown } };
    linkArrow?: Record<string, unknown>;
  };
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const width = st.link && typeof st.link === 'object' ? st.link.stroke?.width : undefined;
  const arrow = st.linkArrow && typeof st.linkArrow === 'object' ? st.linkArrow : {};
  const oldArrows = Object.fromEntries(
    (['width', 'height', 'offset'] as const).filter((k) => finite(arrow[k])).map((k) => [k, arrow[k] as number])
  );
  return {
    oldWidth: finite(width) ? width : undefined,
    oldArrows: Object.keys(oldArrows).length > 0 ? oldArrows : undefined,
  };
}

/**
 * Gives every setting in REQUIRED_SETTINGS the type render code needs, in
 * place (#584). Saved JSON can hold a number or a string where a settings
 * block belongs ("fontSizing": "fixed", "stroke": 5), a number saved as a
 * string ("width": "600"), or a value of the wrong type. The defaults merge
 * keeps all of these, because a saved primitive wins over a default object,
 * so the map still needed migrating after it was migrated, and the panel
 * wrote it back again every time Grafana handed it over. A number saved as a
 * string becomes that number; anything else that is not of the right type
 * becomes the default.
 */
function repairRequiredSettings(settings: Record<string, unknown>, defaults: Record<string, unknown>): void {
  for (const [keys, type] of REQUIRED_SETTINGS) {
    let target = settings;
    let fallback = defaults;
    for (const k of keys.slice(0, -1)) {
      if (!isPlainObject(target[k])) {
        target[k] = JSON.parse(JSON.stringify(fallback[k]));
      }
      target = target[k] as Record<string, unknown>;
      fallback = fallback[k] as Record<string, unknown>;
    }
    const leaf = keys[keys.length - 1];
    const value = target[leaf];
    if (type === 'number' && !isFiniteNumber(value)) {
      const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
      target[leaf] = Number.isFinite(parsed) ? parsed : fallback[leaf];
    } else if (type === 'string' && typeof value !== 'string') {
      target[leaf] = fallback[leaf];
    }
  }
}

/**
 * A deep copy of saved options without their `null` properties (#589). This
 * is what Grafana 12 hands a panel: its dashboards drop `null` object
 * properties when they load, while Grafana 11's hand them over as saved.
 * Entries of arrays are kept, `null` ones included, as Grafana keeps them.
 */
export function withoutNullProps<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => withoutNullProps(v)) as T;
  }
  const proto = value && typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (proto === Object.prototype || proto === null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== null) {
        out[k] = withoutNullProps(v);
      }
    }
    return out as T;
  }
  return value;
}

export function handleVersionedStateUpdates(saved: Weathermap, theme: GrafanaTheme2): Weathermap {
  // A saved `null` is a missing value, as it is on Grafana 12 (#589). The
  // defaults below are merged with lodash `merge`, which skips only
  // `undefined`: a `null` colour or size would win over its default and
  // reach the renderer, and the map would still need migrating afterwards.
  // This also works on a copy, so the saved options are never mutated.
  const wm = withoutNullProps(saved);
  const modelWeathermap: Weathermap = {
    version: CURRENT_VERSION,
    id: '',
    nodes: [],
    links: [],
    scale: [],
    settings: {
      link: {
        spacing: {
          horizontal: 10,
          vertical: 5,
        },
        stroke: {
          color: theme.colors.secondary.main,
        },
        label: {
          background: theme.colors.secondary.main,
          border: theme.colors.secondary.border,
          font: theme.colors.secondary.contrastText,
        },
        showAllWithPercentage: false,
        valueMappingMode: 'last',
      },
      fontSizing: {
        node: 10,
        link: 7,
      },
      panel: {
        backgroundColor: theme.colors.background.primary,
        showTimestamp: true,
        panelSize: {
          width: 600,
          height: 600,
        },
        zoomScale: 0,
        offset: {
          x: 0,
          y: 0,
        },
        grid: {
          enabled: false,
          size: 10,
          guidesEnabled: false,
        },
      },
      tooltip: {
        fontSize: 9,
        // No textColor default: a saved map without one gets a text colour
        // worked out from its tooltip background on every render
        // (resolveTooltipTextColor), so migrating never saves one.
        backgroundColor: theme.colors.background.canvas,
        inboundColor: '#00cf00',
        outboundColor: '#fade2a',
        scaleToBandwidth: false,
      },
      scale: {
        position: {
          x: 0,
          y: 0,
        },
        size: {
          width: 50,
          height: 200,
        },
        title: 'Traffic Load',
        fontSizing: {
          title: 16,
          threshold: 12,
        },
      },
    },
  };

  // Work on a shallow copy: this runs during render (panel and editor), so
  // the incoming saved options object must never be mutated.
  const migrated: Weathermap = { ...wm };
  // Never lower the version marker of a map saved by a newer release.
  migrated.version = isNewerSchema(wm) ? wm.version : CURRENT_VERSION;
  const preV7 = !(typeof wm.version === 'number' && wm.version >= 7);
  const { oldWidth, oldArrows } = preV7LinkSizes(wm.settings);
  migrated.nodes = (wm.nodes ?? []).map((n, i) => {
    const node = merge(generateBasicNode('Node A', [200, 300], theme), n);
    // Except a node position: one that can't be read is drawn at a fallback
    // and never written over with a guess (#339), so a saved null stays.
    if (Array.isArray(saved.nodes) && saved.nodes[i]?.position === null) {
      node.position = null as unknown as Node['position'];
    }
    return node;
  });
  migrated.links = (wm.links ?? []).map((l) => {
    const link = merge(generateBasicLink(), l);
    // Before schema v7 of the original plugin one link width and one arrow
    // size served the whole map (settings.link.stroke.width and
    // settings.linkArrow). v7 moved both into each link, and nothing carried
    // them over, so such maps drew every link at the defaults (#585). A link
    // that has its own keeps them (a saved null is none, as Grafana 12 loads
    // it). The old settings stay where they are:
    // nothing reads them once the map is at the current version.
    if (preV7 && l && typeof l === 'object') {
      if ((l.stroke === undefined || l.stroke === null) && oldWidth !== undefined) {
        link.stroke = oldWidth;
      }
      if ((l.arrows === undefined || l.arrows === null) && oldArrows) {
        link.arrows = { ...generateBasicLink().arrows, ...oldArrows };
      }
    }
    return link;
  });
  if (!(migrated.scale instanceof Array)) {
    migrated.scale = scaleFromObject((migrated.scale ?? {}) as unknown as Record<string, string>);
  }
  const defaults = JSON.parse(JSON.stringify(modelWeathermap.settings));
  const out: Weathermap = merge(modelWeathermap, migrated);
  if (!isPlainObject(out.settings)) {
    out.settings = defaults;
  }
  const settings = out.settings as unknown as Record<string, Record<string, unknown>>;
  repairRequiredSettings(settings, defaults);
  if (!settings.panel.grid) {
    settings.panel.grid = defaults.panel.grid;
  }
  return out;
}

/**
 * The color scale in its old object form, `{ "<percent>": "<color>" }` (maps
 * saved before schema v4), as thresholds. The migration converts it, and so
 * does normalizeWeathermap for a current-version map that still has it
 * (#580).
 */
function scaleFromObject(scale: Record<string, string>): Threshold[] {
  return Object.keys(scale).map((key: string) => {
    return {
      percent: Number(key),
      color: scale[key],
    };
  });
}

/**
 * Saved dashboards can carry missing or partial weathermap options
 * (hand-edited JSON, provisioning, interrupted saves). Normalize the shape so
 * render code never dereferences a missing array; a missing weathermap stays
 * undefined and renders the empty state.
 *
 * The panel draws from this copy and the editor's forms read it. Neither
 * writes it back on its own, so the saved map only changes when the user
 * edits it. Its links' ends are the map's nodes (withLiveLinkEnds).
 */
export function normalizeWeathermap(raw: Weathermap | undefined | null): Weathermap | undefined {
  return raw
    ? withLiveLinkEnds({
        ...raw,
        nodes: savedEntries(raw.nodes),
        links: savedEntries(raw.links),
        scale: savedScale(raw.scale),
      })
    : undefined;
}

/**
 * A link keeps a copy of each end node in `link.nodes`, taken when the end
 * was picked. A node edit puts a new node object in `wm.nodes` (#225) and
 * left those copies as they were, so a link could keep a node's old label,
 * position or VIA flag: the link editor named a renamed node's links by the
 * old label, and the saved map kept it. Returns the map with each end that
 * names a node of the map replaced by that node, found by id. An end whose
 * node isn't in the map keeps its copy. A link already in step keeps its
 * object, and a map with nothing to refresh is returned as it is.
 */
export function withLiveLinkEnds(wm: Weathermap): Weathermap {
  const byId = new Map<string, Node>();
  for (const n of wm.nodes ?? []) {
    if (n && typeof n === 'object' && !byId.has(n.id)) {
      byId.set(n.id, n);
    }
  }
  let changed = false;
  const links = (wm.links ?? []).map((l) => {
    if (!l || !Array.isArray(l.nodes)) {
      return l;
    }
    const ends = l.nodes.map((end) => (end && byId.get(end.id)) || end);
    if (ends.every((end, k) => end === l.nodes[k])) {
      return l;
    }
    changed = true;
    return { ...l, nodes: ends as Link['nodes'] };
  });
  return changed ? { ...wm, links } : wm;
}

// The saved nodes or links that are objects. A `null` entry (hand-edited or
// merged JSON, or a template that emits null for a skipped link; Grafana
// keeps null array entries when it loads a dashboard) is neither drawn nor
// listed (#581). An array without one is kept as it is.
function savedEntries<T>(entries: T[] | undefined): T[] {
  const saved = entries ?? [];
  const objects = saved.filter((e) => e !== null && typeof e === 'object' && !Array.isArray(e));
  return objects.length === saved.length ? saved : objects;
}

// The saved color scale, as thresholds. A current-version map can still hold
// the old object form (hand-edited or provisioned JSON, or a tool that bumped
// the version without converting it), which the migration only converts for
// maps saved before v14 (#580): it reads as the migration converts it.
function savedScale(scale: Threshold[] | undefined): Threshold[] {
  const saved: unknown = scale ?? [];
  return saved !== null && typeof saved === 'object' && !Array.isArray(saved)
    ? scaleFromObject(saved as Record<string, string>)
    : (saved as Threshold[]);
}

// Traffic-flow animation mapping (#273). Symbolic scaling, not per-packet:
// sqrt easing keeps low traffic visible without letting high traffic race.
// Constants are referenced by the docs and demo dashboard — keep them named.
export const ANIMATION_BASE_SPEED_PX_S = 20;
export const ANIMATION_SPEED_RANGE_PX_S = 100;
export const ANIMATION_MAX_EXTRA_DOTS = 7;

/** Clamp a utilization ratio into [0, 1]; non-finite resolves to 0. */
export function clampUtilization(utilization: number): number {
  if (!Number.isFinite(utilization) || utilization <= 0) {
    return 0;
  }
  return Math.min(1, utilization);
}

/** Dot speed in px/s for a utilization ratio. 0 = do not animate. */
export function utilizationToSpeed(utilization: number): number {
  const u = clampUtilization(utilization);
  if (u === 0) {
    return 0;
  }
  return ANIMATION_BASE_SPEED_PX_S + Math.sqrt(u) * ANIMATION_SPEED_RANGE_PX_S;
}

/** Number of dots for a utilization ratio. 0 = do not animate. */
export function utilizationToDotCount(utilization: number): number {
  const u = clampUtilization(utilization);
  if (u === 0) {
    return 0;
  }
  return 1 + Math.round(u * ANIMATION_MAX_EXTRA_DOTS);
}

/**
 * Returns the first numeric field in a data frame, falling back to fields[1].
 * Non-standard datasources (Check MK, etc.) may not put the value at index 1 —
 * they may omit the time field, reorder fields, or return table-style frames.
 */
export function getValueField(frame: DataFrame): Field {
  const numeric = frame.fields.find((f) => f.type === FieldType.number);
  if (numeric) {
    return numeric;
  }
  // Fallback: use fields[1] for time-series frames (time at 0, value at 1)
  if (frame.fields.length >= 2) {
    return frame.fields[1];
  }
  throw new Error(`No value field found in frame "${frame.name}"`);
}

/**
 * What the timeline works out from one data update's arrays (see timeAxis),
 * kept while the panel shows that update (#707): whether a number column holds
 * epoch-ms times, and a newest-first column's arrays in time order. While the
 * timeline is scrubbed, each render reads every series three ways (valueAtTime
 * and two sampleAtTime reads), and node status reads its series once per node.
 * Worked out on each read, a 10,000-row table with 200 series cost 14 ms a
 * render, enough to make dragging the slider stutter.
 *
 * A memo belongs to one data snapshot: the PanelData object, which Grafana
 * sends anew with every response, a refresh or a streaming push, even when it
 * reuses the series list and changes its arrays in place. Scrubbing and
 * hovering re-render with the same snapshot, so they work each array out once,
 * and the next snapshot starts over. Without a memo, each call works the
 * arrays out as they are now.
 */
export type TimeAxisMemo = {
  epochMs: WeakMap<object, boolean>;
  inTimeOrder: WeakMap<object, Array<number | null | undefined>>;
};
const timeAxisMemos = new WeakMap<object, TimeAxisMemo>();

/** The memo for one data snapshot (the panel's `data`). */
export function timeAxisMemo(data: Pick<PanelData, 'series'>): TimeAxisMemo {
  let memo = timeAxisMemos.get(data);
  if (!memo) {
    memo = { epochMs: new WeakMap(), inTimeOrder: new WeakMap() };
    timeAxisMemos.set(data, memo);
  }
  return memo;
}

function remembered<T>(cache: WeakMap<object, T> | undefined, key: object, work: () => T): T {
  if (!cache) {
    return work();
  }
  if (cache.has(key)) {
    return cache.get(key) as T;
  }
  const value = work();
  cache.set(key, value);
  return value;
}

// Find the time field of a data frame (used by the timeline slider and the
// tooltip graph). Prefers a FieldType.time field. Without one, it falls back to
// the first field only when it is a number column of epoch-ms timestamps
// (readsAsEpochMs; #364: Infinity and JSONata leave a time column typed as a
// plain number), never to a string/category/unrelated field. A numeric ID
// column first, such as `SELECT ifIndex, up` or an SNMP table, is not a time
// axis (#707).
export function getTimeField(frame: DataFrame, memo?: TimeAxisMemo): Field | undefined {
  const timeField = frame.fields.find((f) => f.type === FieldType.time);
  if (timeField) {
    return timeField;
  }
  const first = frame.fields[0];
  if (
    first &&
    first.type === FieldType.number &&
    remembered(memo?.epochMs, first.values, () => readsAsEpochMs(first.values))
  ) {
    return first;
  }
  return undefined;
}

/**
 * A frame's number-typed time column (#364), for the query pickers to leave
 * out (#670): the field getTimeField falls back to when no field is typed as
 * time. It reads as timestamps (readsAsEpochMs), so a table without a time
 * column whose first field is a value (a one-row `in_bps, out_bps` reading, a
 * per-interface counter table) keeps that field in the pickers, and the
 * pickers and the timeline agree on what the time axis is (#707).
 */
export function numericTimeColumn(frame: DataFrame): Field | undefined {
  const field = getTimeField(frame);
  return field && field.type !== FieldType.time ? field : undefined;
}

/**
 * The timestamps a series is read against while the timeline is scrubbed: its
 * frame's time field, unless the frame has none or that field is the series
 * itself. Then it has no history to step through, and the caller reads it as
 * it does live, at every moment. A table with no time column has none (a
 * Table-format SQL query, an Infinity table with a text and a number column,
 * #676), and in a frame whose only field is a number getTimeField's epoch-ms
 * fallback (#364) is that number (#665).
 */
export function seriesTimes(
  frame: DataFrame,
  field: Field,
  // The frame's time axis, when the caller has found it already: once per
  // frame, for all its series (#707).
  time: Field | undefined = getTimeField(frame)
): Array<number | null | undefined> | undefined {
  return time && time !== field ? (time.values as Array<number | null | undefined>) : undefined;
}

/**
 * A series' samples in time order, to read its live value from (#722). "Last"
 * is the last of these. In a frame whose time axis runs newest first (ORDER
 * BY time DESC, an API that lists the latest sample first) the last row is
 * the oldest sample, so the series is read last row first, as the timeline
 * reads it while scrubbed (#707). A series in time order already, or with no
 * time axis (seriesTimes), is returned as it is. With the panel's memo a
 * newest-first series is put in order once per data update, in the copy the
 * timeline reads too.
 */
export function inTimeOrder(
  frame: DataFrame,
  field: Field,
  memo?: TimeAxisMemo,
  // The frame's time axis, when the caller has found it already.
  time: Field | undefined = getTimeField(frame, memo)
): Array<number | null | undefined> {
  const values = field.values as Array<number | null | undefined>;
  const times = seriesTimes(frame, field, time);
  if (!times || !isNewestFirst(times)) {
    return values;
  }
  return remembered(memo?.inTimeOrder, values, () => reversed(values));
}

/**
 * Resolve the value of a series at a specific point in time (timeline slider).
 * Uses a step-hold: returns the value of the most recent sample at or before
 * `timeMs`. Times run oldest first or newest first (ORDER BY time DESC; read
 * in time order either way). Samples that are not readings (null,
 * NaN, Infinity, text; see toReading) are skipped (walking backwards to the
 * previous valid one), numeric strings and booleans count as numbers, and
 * negatives are clamped to 0, matching
 * the panel's throughput handling. Returns 0 when there is no usable value.
 */
export function valueAtTime(
  times: Array<number | null | undefined> | null | undefined,
  values: Array<number | null | undefined> | null | undefined,
  timeMs: number,
  memo?: TimeAxisMemo
): number {
  const raw = sampleAtTime(times, values, timeMs, { memo });
  return raw === undefined ? 0 : Math.max(0, raw);
}

/**
 * Raw step-hold sample at a point in time: same walk as valueAtTime (most
 * recent valid sample at or before timeMs, samples that are not readings
 * skipped backwards; see toReading) but
 * without the throughput-specific negative clamp and 0 default. Used for
 * node status (#201), where negative values are legitimate mapping inputs
 * and "no usable sample" must stay distinguishable from a real 0.
 * With `{ strict: true }` a time before the first sample is also "no usable
 * sample" (undefined) instead of falling back to the first sample. With a
 * `memo`, a newest-first column is put in time order once per data update.
 */
export function sampleAtTime(
  times: Array<number | null | undefined> | null | undefined,
  values: Array<number | null | undefined> | null | undefined,
  timeMs: number,
  options?: { strict?: boolean; memo?: TimeAxisMemo }
): number | undefined {
  if (!times || !values || times.length === 0) {
    return undefined;
  }
  // A time column sorted newest first (ORDER BY time DESC), which getTimeField
  // accepts as a #364 time axis, is walked in time order (#707).
  if (isNewestFirst(times)) {
    const [newestTimes, newestValues] = [times, values];
    const cache = options?.memo?.inTimeOrder;
    times = remembered(cache, newestTimes, () => reversed(newestTimes));
    values = remembered(cache, newestValues, () => reversed(newestValues));
  }

  // Index of the most recent sample at or before timeMs.
  let idx = -1;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (t == null) {
      continue;
    }
    if (t <= timeMs) {
      idx = i;
    } else {
      break;
    }
  }
  // Before the first sample: fall back to the first available point. Strict
  // callers (signed link values, #461) get undefined instead: no reading had
  // been taken yet at that time, so showing a later one would misreport it.
  if (idx === -1) {
    if (options?.strict) {
      return undefined;
    }
    idx = 0;
  }

  // Samples are read as live values are (#564): numeric strings and booleans
  // from untyped and legacy frames count as their number (toReading).
  for (let i = idx; i >= 0; i--) {
    const v = toReading(values[i]);
    if (v !== undefined) {
      return v;
    }
  }
  return undefined;
}

/**
 * Whether a time range runs up to the present (#619), so the timeline may
 * call its latest values live. `nowMs` is the present: the panel passes the
 * time its data was requested. A relative end that is not before now counts
 * ("now", "now/d", "now+1h"); "now-1h", or an absolute end before now, does
 * not, and neither does a relative end that can't be read. Without a raw end
 * the end time itself decides. A "now" end resolves to a moment that has
 * already passed by the time it is checked, so the raw end is read first.
 */
export function timeRangeEndsNow(range: { to: { valueOf(): number }; raw?: { to?: unknown } }, nowMs: number): boolean {
  const rawTo = range.raw?.to;
  if (typeof rawTo === 'string' && rawTo.trim().startsWith('now')) {
    const end = dateMath.parseDateMath(rawTo.trim().slice(3), dateTime(nowMs), true);
    return end !== undefined && end.valueOf() >= nowMs;
  }
  return range.to.valueOf() >= nowMs;
}

/** What realSampleTimes finds for one series. */
export interface SampleTimes {
  /** The time of its last real sample at or before the moment asked about. */
  last?: number;
  /** The time of its first real sample after that moment. */
  next?: number;
  /**
   * Its last sample at or before that moment that is there but is no
   * reading (text that is no status word, NaN, ±Infinity), when it has no
   * real sample by then.
   */
  other?: unknown;
}

/**
 * When each bound series last had a real sample at or before
 * `untilMs`, and when it next has one after it (#568). The tooltip of an
 * unknown link or node says "No data since" the first, or "No data before"
 * the second while the timeline is scrubbed to before a series starts. A
 * series that came back with samples, none of them a reading, says what it
 * holds instead (`other`). A series with no time axis (a single value field,
 * a table with no time column: #665, #676, #707) has no times to give, and
 * all its samples are at every moment. Duplicate display names keep the
 * first series, as value resolution does. The panel passes its time-axis
 * memo (#707), so a scrubbed render works each time axis out once; a caller
 * without one gets them worked out as they are now.
 */
export function realSampleTimes(series: DataFrame[], untilMs: number, memo?: TimeAxisMemo): Map<string, SampleTimes> {
  const times = new Map<string, SampleTimes>();
  for (const frame of series) {
    try {
      // The frame's time axis, found once for all its series and, with the
      // panel's memo, once per data snapshot (#707).
      const time = getTimeField(frame, memo);
      for (const { name, field } of getValueSeries(frame, series)) {
        if (times.has(name)) {
          continue;
        }
        // The series' own time axis, as the timeline reads it.
        const timeValues = seriesTimes(frame, field, time);
        const found: SampleTimes = {};
        let readingByNow = false;
        let otherAt = -Infinity;
        for (let i = 0; i < field.values.length; i++) {
          const v = field.values[i];
          const t = timeValues ? timeValues[i] : i;
          if (typeof t !== 'number') {
            continue;
          }
          const byNow = !timeValues || t <= untilMs;
          // A real sample is a reading as value resolution counts one (#554).
          if (toReading(v) === undefined) {
            const empty = v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
            if (!empty && byNow && t >= otherAt) {
              found.other = v;
              otherAt = t;
            }
            continue;
          }
          if (byNow) {
            readingByNow = true;
          }
          if (!timeValues) {
            continue;
          }
          if (byNow) {
            found.last = found.last === undefined ? t : Math.max(found.last, t);
          } else {
            found.next = found.next === undefined ? t : Math.min(found.next, t);
          }
        }
        if (readingByNow) {
          delete found.other;
        }
        times.set(name, found);
      }
    } catch (e) {
      continue;
    }
  }
  return times;
}

/**
 * All bindable value series in a frame (#260). Most datasources return one
 * numeric field per frame, but wide frames (Zabbix data alignment, Grafana
 * join transformations, SQL wide mode) carry many named value fields — each
 * one is a bindable series keyed by its own field display name. For
 * single-value frames this yields exactly getDataFrameName's result.
 */
export function getValueSeries(frame: DataFrame, allFrames: DataFrame[]): Array<{ name: string; field: Field }> {
  const numeric = frame.fields.filter((f) => f.type === FieldType.number);
  if (numeric.length === 0) {
    // Same fallback as getValueField: time-series frames carry the value at
    // index 1 even when a non-standard datasource leaves the type unset.
    if (frame.fields.length >= 2) {
      const fallback = frame.fields[1];
      return [{ name: getFieldDisplayName(fallback, frame, allFrames), field: fallback }];
    }
    throw new Error(`No value field found in frame "${frame.name}"`);
  }
  return numeric.map((field) => ({ name: getFieldDisplayName(field, frame, allFrames), field }));
}

// Each data snapshot's series by name (#722), built on first use and kept
// with the series array. Grafana can reuse that array and change it in place
// (see timeAxisMemo, #707): new values in the same fields, which the index
// reads through its Field references, but also a frame appended or replaced,
// or a field added to a frame (a streaming frame that gains a label set).
// So the index also keeps what it was built from, each frame and each
// frame's fields, and is built again when they differ. Comparing them costs
// O(frames + fields); doing that for every node that asks would bring back
// the nodes x series work, so it is checked once per task: a render reads
// every node's status in one synchronous pass, and Grafana changes data in
// a task of its own, never in the middle of one.
interface SeriesIndex {
  frames: DataFrame[];
  fields: Field[][];
  byName: Map<string, Array<{ frame: DataFrame; fields: Field[] }>>;
  // Checked against the array in this task already.
  checked: boolean;
}
const seriesIndexes = new WeakMap<DataFrame[], SeriesIndex>();

const builtFrom = (index: SeriesIndex, series: DataFrame[]) =>
  index.frames.length === series.length &&
  series.every((frame, i) => {
    const fields = index.fields[i];
    return (
      frame === index.frames[i] &&
      frame.fields.length === fields.length &&
      frame.fields.every((field, j) => field === fields[j])
    );
  });

function buildSeriesIndex(series: DataFrame[]): SeriesIndex {
  const byName: SeriesIndex['byName'] = new Map();
  for (const frame of series) {
    let found: Array<{ name: string; field: Field }>;
    try {
      found = getValueSeries(frame, series);
    } catch (e) {
      continue;
    }
    for (const { name: seriesName, field } of found) {
      let frames = byName.get(seriesName);
      if (!frames) {
        frames = [];
        byName.set(seriesName, frames);
      }
      const last = frames[frames.length - 1];
      if (last?.frame === frame) {
        last.fields.push(field);
      } else {
        frames.push({ frame, fields: [field] });
      }
    }
  }
  return { frames: [...series], fields: series.map((f) => [...f.fields]), byName, checked: false };
}

/**
 * The frames of `series` that hold a value series named `name`, in frame
 * order, each with its fields of that name in field order: what a loop over
 * getValueSeries of every frame would find, without working out every
 * display name again for each node that reads one (on a 1,000-node map with
 * 5,000 series, five million display names per render). A frame
 * getValueSeries can't read (no value field) holds no series.
 */
export function framesWithSeries(
  series: DataFrame[],
  name: string | undefined
): Array<{ frame: DataFrame; fields: Field[] }> {
  let index = seriesIndexes.get(series);
  if (!index || (!index.checked && !builtFrom(index, series))) {
    index = buildSeriesIndex(series);
    seriesIndexes.set(series, index);
  }
  if (!index.checked) {
    const checked = index;
    checked.checked = true;
    queueMicrotask(() => (checked.checked = false));
  }
  return (name !== undefined && index.byName.get(name)) || [];
}

// Units Grafana formats with SI prefixes even though they are logarithmic.
// Its dBm unit scales like watts, so -0.5 dBm read "-500 mdBm" and -1200 dBm
// "-1.20 kdBm" (#466). toFixedUnit gives the same text Grafana does wherever it
// doesn't scale, so labels that are right today stay byte-identical. A Map, so
// a unit id such as "constructor" can't resolve to an Object prototype member.
const UNSCALED_UNITS = new Map<string, ValueFormatter>([['dBm', toFixedUnit('dBm')]]);

/**
 * The formatter for a unit id: Grafana's, except that logarithmic units are
 * never SI-scaled (#466). Every place the panel formats a unit goes through
 * this: link labels, tooltip metrics, the legend and the tooltip graph axis.
 */
export const getUnitFormatter = (unit: string): ValueFormatter => UNSCALED_UNITS.get(unit) ?? getValueFormat(unit);

/**
 * The unit id to hand to a Grafana panel, which formats values itself: the
 * tooltip graph is Grafana's time series panel (#450) and has no place for a
 * formatter of ours. An unscaled unit goes as Grafana's custom "suffix:" unit,
 * which never SI-scales and writes the same text as getUnitFormatter. Any
 * other id is Grafana's own and goes as it is.
 */
export const getGrafanaUnitId = (unit: string): string => (UNSCALED_UNITS.has(unit) ? `suffix:${unit}` : unit);

/**
 * A unit's display symbol, as the panel writes it after a value: '°C' for
 * 'celsius', 'dBm', 'b/s' for 'bps', '%' for 'percent' (#469). Falls back to
 * the unit id when the formatter gives no symbol.
 */
export const unitSymbol = (unit: string): string => {
  try {
    const v = getUnitFormatter(unit)(1);
    return `${v.prefix ?? ''}${v.suffix ?? ''}`.trim() || unit;
  } catch {
    return unit;
  }
};

/**
 * Join a Grafana FormattedValue into display text. Grafana leaves prefix and
 * suffix undefined for some units: 'none' (the node tooltip default) has no
 * suffix, and currencies put the symbol in prefix. Joining the parts raw
 * rendered "5 undefined" and dropped "$" (#380).
 */
export const formatValueText = (v: FormattedValue): string => `${v.prefix ?? ''}${v.text} ${v.suffix ?? ''}`.trim();

/**
 * Whether a frame has a series to read: false for a query that matched
 * nothing, which Prometheus returns as a frame with no fields, and for a time
 * column alone. Neither is an error, so callers skip them quietly (#622);
 * getValueField and getValueSeries throw for exactly these frames.
 */
export const hasValueField = (frame: DataFrame): boolean =>
  frame.fields.length >= 2 || frame.fields.some((f) => f.type === FieldType.number);

// A frame that can't be read for another reason is reported once per query and
// error for this page, as broken connection nodes are (#512): the editors build
// their query options on every render, and repeating the warning buries real
// errors (#622).
const reportedFrames = new Set<string>();
export const warnUnreadableFrame = (frame: DataFrame, e: unknown) => {
  const query = frame.refId ?? frame.name ?? '';
  const key = `${query}: ${e instanceof Error ? e.message : String(e)}`;
  if (!reportedFrames.has(key)) {
    reportedFrames.add(key);
    console.warn(
      `Network Weathermap: Error while attempting to access query data${query ? ` (query ${query})` : ''}.`,
      e
    );
  }
};

export const getDataFrameName = (frame: DataFrame, allFrames: DataFrame[]): string => {
  return getFieldDisplayName(getValueField(frame), frame, allFrames);
};

/** A select option for picking one of the panel's query result frames. */
export interface QueryOption {
  value: string;
  label: string;
}

/**
 * Display names at or below this length are shown in dropdowns verbatim —
 * longer Grafana disambiguation strings fall back to a concise form (#49).
 */
const QUERY_LABEL_MAX_VERBATIM = 60;

/**
 * Build the options for the query-picker dropdowns.
 *
 * The stored value is always the frame's full display name (what the panel
 * matches series by), so existing configs keep working. The visible label
 * balances two failure modes:
 *  - Long disambiguation strings made dropdowns unreadable (#49), so long
 *    names are shortened to "refId: fieldName" — but only while that stays
 *    unique.
 *  - One query returning many series gave every frame the same "A: Value"
 *    concise label (#191), so when concise labels collide the full display
 *    name (with its distinguishing label set) is used instead.
 *
 * Frames with fewer than two fields are left out: links and node tooltip
 * metrics read their values from the panel's value map, which skips them
 * (#42, #46). Node status reads every frame (nodeStatus), a Reduce
 * transformation's single field included, so the node editor passes
 * `singleFieldFrames` to keep offering those.
 *
 * A number-typed time column (numericTimeColumn) is the frame's time axis,
 * not a series, so it is left out too (#670). It stays when it is the frame's
 * only series, or when one of `bound`, the map's saved bindings, names it: such
 * a binding still resolves, and its picker shows it.
 */
export const buildQueryOptions = (
  frames: DataFrame[],
  options: { singleFieldFrames?: boolean; bound?: Iterable<string | undefined> } = {}
): QueryOption[] => {
  const bound = new Set(options.bound ?? []);
  const seenNames = new Set<string>();
  const entries: Array<{ value: string; concise: string }> = [];
  for (const d of frames) {
    // With singleFieldFrames, a frame with no value field (a query that
    // matched nothing, a time column alone) is still skipped quietly (#622).
    if (options.singleFieldFrames ? !hasValueField(d) : d.fields.length < 2) {
      continue;
    }
    try {
      // Wide frames carry one bindable series per value field (#260).
      const series = getValueSeries(d, frames);
      const timeColumn = numericTimeColumn(d);
      for (const { name, field } of series) {
        if (field === timeColumn && series.length > 1 && !bound.has(name)) {
          continue;
        }
        if (seenNames.has(name)) {
          continue;
        }
        seenNames.add(name);
        const fieldName = field.name || name;
        const concise = d.refId ? `${d.refId}: ${fieldName}` : fieldName;
        entries.push({ value: name, concise });
      }
    } catch (e) {
      warnUnreadableFrame(d, e);
    }
  }

  const conciseCounts = new Map<string, number>();
  for (const e of entries) {
    conciseCounts.set(e.concise, (conciseCounts.get(e.concise) ?? 0) + 1);
  }

  return entries.map((e) => {
    if (e.value.length <= QUERY_LABEL_MAX_VERBATIM) {
      return { value: e.value, label: e.value };
    }
    const conciseIsUnique = conciseCounts.get(e.concise) === 1;
    return { value: e.value, label: conciseIsUnique ? e.concise : e.value };
  });
};

/**
 * The display name the ORIGINAL knightss27-weathermap-panel stored for a
 * frame: getFieldDisplayName of fields[1], computed without allFrames. This
 * fork changed both parts — the value field is now the first numeric field
 * (getValueField) and allFrames is passed so Grafana disambiguates duplicate
 * names with refId/labels — so query bindings saved by the old plugin no
 * longer match any current name (#331).
 */
export function getLegacyDataFrameName(frame: DataFrame): string | undefined {
  if (frame.fields.length < 2) {
    return undefined;
  }
  return getFieldDisplayName(frame.fields[1], frame);
}

/**
 * Map of legacy (old-plugin) display names -> the current name of the same
 * frame's primary value series (#331). An alias is only produced when it is
 * unambiguous in BOTH directions: the legacy name resolves to exactly one
 * current name, does not collide with any name the current scheme produces
 * (a legacy name that equals a live name must never redirect it), and its
 * target identifies exactly one live series (dataFrameMap resolves duplicate
 * names first-match, so redirecting onto a duplicated name would silently
 * bind a different series than the frame the alias came from).
 */
export function buildLegacyNameAliases(frames: DataFrame[]): Map<string, string> {
  const currentNameCounts = new Map<string, number>();
  const legacyTargets = new Map<string, Set<string>>();

  for (const frame of frames) {
    // A frame whose one field is a number is a series the value map reads
    // (#626), so its name counts when checking a target is unique. The
    // original panel never bound one: getLegacyDataFrameName gives it no
    // legacy name, so it supplies no alias.
    const singleValue = frame.fields.length === 1 && frame.fields[0].type === FieldType.number;
    if (frame.fields.length < 2 && !singleValue) {
      continue;
    }
    try {
      for (const { name } of getValueSeries(frame, frames)) {
        currentNameCounts.set(name, (currentNameCounts.get(name) ?? 0) + 1);
      }
      const legacy = getLegacyDataFrameName(frame);
      if (legacy) {
        const targets = legacyTargets.get(legacy) ?? new Set<string>();
        targets.add(getDataFrameName(frame, frames));
        legacyTargets.set(legacy, targets);
      }
    } catch (e) {
      // Frames without a usable value field can't be bound either way.
    }
  }

  const aliases = new Map<string, string>();
  legacyTargets.forEach((targets, legacy) => {
    if (targets.size !== 1 || currentNameCounts.has(legacy)) {
      return;
    }
    const target = targets.values().next().value!;
    if (currentNameCounts.get(target) === 1) {
      aliases.set(legacy, target);
    }
  });
  return aliases;
}

/** Every query-binding string stored in a weathermap, in a stable order. */
export function collectQueryBindings(wm: Weathermap): Array<string | undefined> {
  const bindings: Array<string | undefined> = [];
  // The editor reads the map as saved, before migration repairs it: a partial
  // saved link (#392) may lack a side, an older map its links or nodes.
  for (const link of wm.links ?? []) {
    for (const side of ['A', 'Z'] as const) {
      const linkSide = link?.sides?.[side];
      if (linkSide) {
        bindings.push(linkSide.query, linkSide.bandwidthQuery, linkSide.secondaryQuery);
      }
    }
    bindings.push(link?.statusQuery);
    for (const metric of link?.tooltipMetrics ?? []) {
      bindings.push(metric?.queryA, metric?.queryZ);
    }
  }
  for (const node of wm.nodes ?? []) {
    bindings.push(node?.statusQuery);
    for (const metric of node?.tooltipMetrics ?? []) {
      bindings.push(metric?.query);
    }
  }
  return bindings;
}

/**
 * Rewrite query bindings saved by the original knightss27 plugin to the names
 * this fork computes for the same frames (#331). Returns a rewritten copy when
 * anything changed, or null when every stored name already resolves (the
 * steady state, and the fast path on every data refresh). Only names that
 * currently resolve to nothing and unambiguously match a legacy name are
 * touched, so template-variable queries and working bindings pass through
 * untouched. The steady state (nothing to rewrite) is detected on the
 * original object — no clone or traversal allocation on ordinary refreshes,
 * even for datasources whose legacy and current names permanently differ.
 */
export function rebindLegacyQueryNames(wm: Weathermap, frames: DataFrame[]): Weathermap | null {
  const aliases = buildLegacyNameAliases(frames);
  if (aliases.size === 0) {
    return null;
  }
  if (!collectQueryBindings(wm).some((stored) => stored !== undefined && aliases.has(stored))) {
    return null;
  }

  const remap = (stored: string | undefined): string | undefined =>
    stored !== undefined && aliases.has(stored) ? aliases.get(stored) : stored;

  const copy: Weathermap = JSON.parse(JSON.stringify(wm));
  for (const link of copy.links) {
    for (const side of ['A', 'Z'] as const) {
      link.sides[side].query = remap(link.sides[side].query);
      link.sides[side].bandwidthQuery = remap(link.sides[side].bandwidthQuery);
      // Optional (#470): rewritten only where saved, so no side gains a key.
      if (link.sides[side].secondaryQuery !== undefined) {
        link.sides[side].secondaryQuery = remap(link.sides[side].secondaryQuery);
      }
    }
    link.statusQuery = remap(link.statusQuery);
    for (const metric of link.tooltipMetrics ?? []) {
      metric.queryA = remap(metric.queryA);
      metric.queryZ = remap(metric.queryZ);
    }
  }
  for (const node of copy.nodes) {
    node.statusQuery = remap(node.statusQuery);
    for (const metric of node.tooltipMetrics ?? []) {
      metric.query = remap(metric.query);
    }
  }
  return copy;
}

/**
 * Schemes that are explicitly unsafe for navigation or resource loading.
 * Any absolute URL must use http:// or https:// — everything else is rejected.
 */
const ALLOWED_ABSOLUTE_SCHEMES = ['http:', 'https:'];

/**
 * Determine whether a user-provided URL is safe to navigate to or render.
 *
 * Safe values are:
 *  - Relative Grafana paths (no scheme), e.g. `/d/abc/my-dashboard` or
 *    `public/plugins/tamirsuliman-weathermap-panel/icons/router.svg`
 *  - Absolute URLs using the http:// or https:// scheme
 *
 * Everything else — including `javascript:`, `data:`, `file:`, `vbscript:`,
 * `blob:`, protocol-relative `//host` URLs, and any other scheme — is rejected.
 *
 * @param raw the user-provided URL
 * @returns true if the value is safe to use
 */
export function isSafeUrl(raw: string | undefined | null): boolean {
  if (raw == null) {
    return false;
  }

  // Strip leading/trailing whitespace and any control characters (including
  // tabs and newlines) that could be used to obfuscate a scheme such as
  // `java\nscript:alert(1)`.
  const value = raw.replace(/[\u0000-\u001F\u007F ]/g, '').trim();

  if (value === '') {
    return false;
  }

  // Reject protocol-relative URLs (`//evil.com`) which inherit the current
  // page scheme and can point anywhere.
  if (value.startsWith('//')) {
    return false;
  }

  // Detect an explicit scheme. A leading scheme looks like `name:` where name
  // starts with a letter followed by letters, digits, `+`, `-`, or `.`.
  const schemeMatch = value.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);

  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase() + ':';
    return ALLOWED_ABSOLUTE_SCHEMES.includes(scheme);
  }

  // No scheme present — treat as a relative Grafana path, which is safe.
  return true;
}

/**
 * Image MIME types accepted as an embedded `data:` background (#344).
 *
 * SVG is included on purpose. A `data:image/svg+xml` source is NOT safe to
 * navigate to — the document could script — but both places this is used load
 * it as an IMAGE (a CSS `background-image` and an SVG `<image href>`), and
 * browsers render images in a non-scripting mode where external references and
 * scripts are inert. SVG is also the format worth encouraging here: vector
 * rack elevations and floor plans embed in tens of KB where a screenshot of the
 * same thing costs megabytes.
 */
const ALLOWED_IMAGE_DATA_TYPES = ['png', 'jpeg', 'jpg', 'gif', 'webp', 'svg+xml'];

/**
 * Size limits for an embedded background (#344), in bytes of the ORIGINAL
 * file. Base64 inflates by ~33% and the result lives in the dashboard JSON,
 * which Grafana stores in its database and re-serializes on every save — so an
 * oversized embed does not just bloat the export, it makes saving slow in a way
 * that is hard to attribute to the image.
 *
 * WARN is advisory (the upload still happens, with a visible note); MAX is
 * refused outright. A vector floor plan or rack elevation lands far under both
 * — the bundled demo rack art is ~53 KiB — so anything approaching these is a
 * screenshot that would be better linked by URL or converted to SVG.
 */
export const BG_IMAGE_WARN_BYTES = 1024 * 1024; // 1 MiB
export const BG_IMAGE_MAX_BYTES = 4 * 1024 * 1024; // 4 MiB

/**
 * A byte size for editor messages ("53 KiB", "4 MiB"), in Grafana's own
 * "bytes(IEC)" unit: the limits above are powers of 1024, so KiB and MiB are
 * the units that state them exactly.
 */
export function formatBytes(bytes: number): string {
  return formattedValueToString(getValueFormat('bytes')(Number.isFinite(bytes) && bytes > 0 ? bytes : 0));
}

/**
 * Sanitize a background-image source (#344). Accepts everything `sanitizeUrl`
 * does, PLUS a `data:image/...;base64,` URI so a map can embed its background
 * instead of depending on an external host staying reachable.
 *
 * Deliberately separate from `sanitizeUrl`: that one also guards NAVIGATION
 * targets (node and link dashboard links), and a `data:` URI that is harmless
 * as an image is a real hazard as a navigation target. Widening the shared
 * helper would silently make every dashboard link accept them too — so this
 * stays image-only and is used exactly where a background is drawn.
 *
 * @param raw the stored background source
 * @returns the trimmed source when safe, otherwise an empty string
 */
export function sanitizeImageSource(raw: string | undefined | null): string {
  if (raw == null) {
    return '';
  }
  const trimmed = raw.trim();
  // Match a base64 image data URI and nothing else — no `data:text/html`, no
  // percent-encoded payloads, no missing base64 marker.
  const normalized = trimmed.replace(/\s+/g, '');
  const dataMatch = /^data:image\/([a-z0-9+.-]+);base64,([a-z0-9+/]+={0,2})$/i.exec(normalized);
  if (dataMatch) {
    // Canonical base64 is a whole number of 4-char groups. Without this a
    // truncated payload passes the sanitizer and only fails later as a broken
    // image, which contradicts what this helper promises its callers.
    const validLength = dataMatch[2].length % 4 === 0;
    return validLength && ALLOWED_IMAGE_DATA_TYPES.includes(dataMatch[1].toLowerCase()) ? normalized : '';
  }
  return sanitizeUrl(trimmed);
}

/**
 * Sanitize a user-provided URL. Returns the cleaned value when it is safe to
 * use, or an empty string when it is not. It is applied at the point of use
 * (navigation or image rendering). The node and link dashboard link and the
 * custom icon source fields save what is typed and mark an unsafe value
 * instead (#722), so the point of use is their only guard.
 *
 * @param raw the user-provided URL
 * @returns the trimmed URL when safe, otherwise an empty string
 */
export function sanitizeUrl(raw: string | undefined | null): string {
  if (raw == null) {
    return '';
  }

  const trimmed = raw.trim();
  return isSafeUrl(trimmed) ? trimmed : '';
}

/**
 * Whether a saved dashboard link is one the panel will open (#722). A link
 * that sanitizeUrl rejects, or none, gets no "Click to see more.", no pointer
 * cursor and no link role: it opens nothing.
 */
export const hasUsableLink = (raw: string | undefined | null): boolean => sanitizeUrl(raw) !== '';

// Color shapes accepted where a saved color is written into an Emotion `css`
// rule. None of them can contain `;`, `{`, `}`, quotes or a comment, so a saved
// value can never close the rule and style the rest of the page.
const CSS_HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const CSS_FUNCTION_COLOR = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\w\s.,%/+-]*\)$/i;
// CSS color keywords (red, transparent, currentColor) and Grafana palette
// names (dark-red). A word that is not a color stays ignored by the browser,
// exactly as before.
const CSS_COLOR_KEYWORD = /^[a-z]+(?:-[a-z]+)*$/i;

/**
 * The tooltip text colour to draw. A saved colour is kept as saved, and an
 * invalid one falls back to white, as for any saved colour. A map saved
 * without one (older maps, hand-written JSON) gets the colour that reads on
 * its tooltip background: black on the light theme's canvas, white on the
 * dark theme's. That colour is worked out on every render and never saved.
 */
export function resolveTooltipTextColor(
  tooltip: { textColor?: unknown; backgroundColor?: unknown } | undefined,
  theme: GrafanaTheme2
): string {
  const saved = tooltip?.textColor;
  if (saved === undefined || saved === null || saved === '') {
    const fallback = theme.colors.background.canvas;
    const ctx = getCanvasContext();
    const previousFill = ctx.fillStyle;
    // Canvas normalizes CSS names to hex/rgb, which Grafana's contrast helper
    // accepts. Invalid names retain the canvas colour; transparent fills are
    // composited over the dashboard canvas before calculating contrast.
    ctx.fillStyle = fallback;
    ctx.fillStyle = safeCssColor(tooltip?.backgroundColor, fallback);
    let background = getSolidFromAlphaColor(String(ctx.fillStyle), fallback);
    ctx.fillStyle = previousFill;
    // Modern CSS functions may retain their syntax (and alpha). Read an
    // opaque sRGB pixel before Grafana 11 calculates their contrast.
    if (!/^(?:#|rgba?\()/i.test(background)) {
      const pixel = document.createElement('canvas').getContext('2d')!;
      pixel.fillStyle = fallback;
      pixel.fillRect(0, 0, 1, 1);
      pixel.fillStyle = safeCssColor(tooltip?.backgroundColor, fallback);
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
      background = `rgb(${r}, ${g}, ${b})`;
    }
    return theme.colors.getContrastText(background);
  }
  return safeCssColor(saved, 'white');
}

/**
 * A saved color that is safe to put in a `css` template: the value itself when
 * it is a hex, rgb()/hsl()-style or named color, otherwise `fallback`.
 */
export function safeCssColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  if (CSS_HEX_COLOR.test(trimmed) || CSS_FUNCTION_COLOR.test(trimmed) || CSS_COLOR_KEYWORD.test(trimmed)) {
    return value;
  }
  return fallback;
}

// A plain number with an optional `px`. Written so that no two parts can match
// the same digits: a long digit run must not make the check backtrack.
const CSS_NUMBER = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:px)?\s*$/i;

/**
 * A saved size or position that is safe to put in a `css` template: a finite
 * number (a numeric string, with or without `px`, is read as its number),
 * otherwise `fallback`.
 */
export function safeCssNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number') {
    return finiteOrFallback(value, fallback);
  }
  if (typeof value === 'string' && CSS_NUMBER.test(value)) {
    return finiteOrFallback(parseFloat(value), fallback);
  }
  return fallback;
}

/**
 * Insert a VIA (intermediate waypoint) into a link by the connection-node
 * mechanism: the link A<->B is split into A<->C and C<->B, where C is a new
 * connection node placed at the link's midpoint. The A-side query/data stays on
 * the first segment and the B-side query/data moves to the second, so metrics
 * are preserved. Returns the (mutated) weathermap; a no-op if the link is
 * missing. The caller can then drag C to reposition the VIA.
 */
export function addViaToLink(wm: Weathermap, linkId: string, theme: GrafanaTheme2): Weathermap {
  const link = wm.links.find((l) => l.id === linkId);
  if (!link) {
    return wm;
  }

  // The VIA goes midway between the ends as drawn. The panel draws a link to
  // its end nodes found by id; the copies in link.nodes go stale once an end
  // is dragged (a drag saves only the node), as Add Waypoint also allows for.
  // A saved position that can't be read (null, missing) is kept as saved
  // (#339, #589) and drawn at its finite copy.
  const drawnAt = (end: Node) => finitePosition((wm.nodes.find((n) => n.id === end.id) ?? end).position);
  const aPos = drawnAt(link.nodes[0]);
  const bPos = drawnAt(link.nodes[1]);
  const midpoint: [number, number] = [Math.round((aPos[0] + bPos[0]) / 2), Math.round((aPos[1] + bPos[1]) / 2)];

  const connCount = wm.nodes.filter((n) => n.isConnection).length;
  const conn: Node = {
    ...generateBasicNode('C' + connCount, midpoint, theme),
    isConnection: true,
    anchors: {
      0: { numLinks: 2, numFilledLinks: 0 },
      1: { numLinks: 0, numFilledLinks: 0 },
      2: { numLinks: 0, numFilledLinks: 0 },
      3: { numLinks: 0, numFilledLinks: 0 },
      4: { numLinks: 0, numFilledLinks: 0 },
    },
  };

  const endNode = link.nodes[1];
  const zSide = link.sides.Z; // carries the B-side query/bandwidth/labels

  const connectionSide = (labelOffset: number): typeof link.sides.A => ({
    bandwidth: 0,
    bandwidthQuery: undefined,
    query: undefined,
    labelOffset,
    anchor: Anchor.Center,
    dashboardLink: '',
  });

  // New link C <-> B keeps all link-level properties (units, arrows, stroke,
  // status, tooltip metrics, etc.) and the original B-side data. It gets its
  // own copies of the nested ones (#679): a shallow `{...link}` would leave
  // both segments holding one `arrows` object and one `tooltipMetrics` list,
  // and the editor's structuredClone keeps that sharing, so an edit to one
  // segment's metric or arrow would also edit the other's. Waypoints
  // (#332) are dropped from BOTH segments: `{...link}` would otherwise copy
  // the full A->Z bend list onto each half, making both retrace every bend.
  // Splitting the list at the VIA is ambiguous (the VIA sits on the straight
  // chord, not the bent path), so inserting a VIA resets polyline routing.
  const newLink: Link = {
    ...structuredClone({ ...link, nodes: undefined, sides: undefined, waypoints: undefined }),
    id: uuidv4(),
    nodes: [conn, endNode],
    sides: {
      A: connectionSide(zSide.labelOffset),
      Z: zSide,
    },
    waypoints: undefined,
  };

  // Original link becomes A <-> C; its A-side data is untouched.
  link.nodes = [link.nodes[0], conn];
  link.sides = {
    A: link.sides.A,
    Z: connectionSide(zSide.labelOffset),
  };
  delete link.waypoints;

  wm.nodes.push(conn);
  const idx = wm.links.findIndex((l) => l.id === linkId);
  wm.links.splice(idx + 1, 0, newLink);
  return wm;
}

/**
 * Remove a VIA connection node, merging its incoming (A<->C) and outgoing
 * (C<->B) links back into a single A<->B link that keeps the endpoint data.
 * No-op unless the node is a connection with exactly one incoming and one
 * outgoing link (so malformed graphs are left untouched).
 */
export function removeVia(wm: Weathermap, connectionNodeId: string): Weathermap {
  const conn = wm.nodes.find((n) => n.id === connectionNodeId && n.isConnection);
  if (!conn) {
    return wm;
  }

  const inLinks = wm.links.filter((l) => l.nodes[1].id === conn.id);
  const outLinks = wm.links.filter((l) => l.nodes[0].id === conn.id);
  // Require exactly one distinct incoming and one distinct outgoing link. A
  // C->C self-loop would satisfy the length check with the same link on both
  // sides, so reject that too and stay a no-op on malformed data.
  if (inLinks.length !== 1 || outLinks.length !== 1 || inLinks[0].id === outLinks[0].id) {
    return wm;
  }

  const inLink = inLinks[0];
  const outLink = outLinks[0];

  // inLink (A<->C) now reaches outLink's target (B), keeping B-side data.
  inLink.nodes = [inLink.nodes[0], outLink.nodes[1]];
  inLink.sides = { A: inLink.sides.A, Z: outLink.sides.Z };
  // A chain's arrows are drawn by its last segment, so the merged link keeps
  // that segment's arrows, Single Direction and Arrow Meeting Point (#679).
  // The other segments' values were never drawn and may be stale. The editor
  // shows the arrow controls only on the last segment; the other two show on
  // every segment but only the last one's take effect. Unset there means the
  // default (two-way, meeting at 50 %), so it is kept unset.
  inLink.arrows = outLink.arrows ?? inLink.arrows;
  for (const key of ['singleDirection', 'arrowMeetPercent'] as const) {
    if (outLink[key] === undefined) {
      delete inLink[key];
    } else {
      (inLink as unknown as Record<string, unknown>)[key] = outLink[key];
    }
  }
  // Link-level settings (#636): the merged link holds one value for each, so
  // the incoming segment keeps its own. Where it has none (unset, null, an
  // empty string or an empty list), the outgoing segment's is carried over,
  // so B's side keeps the Link Units, status query, tooltip metrics and so on
  // that it was drawn with. Every field is treated alike, so a link setting
  // added later (#528's scale profile) is carried without a change here.
  const unset = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  const merged = inLink as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(outLink)) {
    if (!['id', 'nodes', 'sides', 'waypoints'].includes(key) && unset(merged[key]) && !unset(value)) {
      merged[key] = value;
    }
  }
  // Preserve the merged shape (#332): each segment's waypoints concatenate in
  // path order (A->C bends, then C->B bends). Segments without waypoints
  // contribute nothing, so plain VIA removal still straightens as before.
  const mergedWaypoints = [...(inLink.waypoints ?? []), ...(outLink.waypoints ?? [])];
  if (mergedWaypoints.length > 0) {
    inLink.waypoints = mergedWaypoints;
  }

  wm.links = wm.links.filter((l) => l.id !== outLink.id);
  wm.nodes = wm.nodes.filter((n) => n.id !== conn.id);
  return wm;
}

/**
 * One sample as a number (#554), or undefined when it is not a reading.
 * Finite numbers are readings. So are numeric strings and booleans, which
 * untyped and legacy frames carry: getValueSeries binds the second field of a
 * frame without a number-typed one, and so are status words (#669, see
 * statusWordReading). Null, undefined, empty or blank strings, other text,
 * non-finite values and objects are not.
 */
export function toReading(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : statusWordReading(value);
  }
  return undefined;
}

// Status words (#669), compared trimmed and case-insensitively.
const STATUS_UP_WORDS = new Set(['up', 'ok', 'online', 'true', 'yes']);
const STATUS_DOWN_WORDS = new Set(['down', 'offline', 'false', 'no', 'fail', 'failed', 'failure', 'error', 'critical']);

/**
 * A status word as a status reading (#669): 1 for up, ok, online, true and
 * yes; 0 for down, offline, false, no, fail, failed, failure, error and
 * critical; undefined for any other text. SQL VARCHAR columns, InfluxDB
 * string fields, Infinity untyped columns, Zabbix Text and Elasticsearch
 * keywords report status as text. toReading reads these words, so a link and
 * a node on the same series agree, and so do live, scrubbed and overridden
 * reads of a node.
 */
function statusWordReading(text: string): 0 | 1 | undefined {
  const word = text.trim().toLowerCase();
  if (STATUS_UP_WORDS.has(word)) {
    return 1;
  }
  return STATUS_DOWN_WORDS.has(word) ? 0 : undefined;
}

/**
 * Resolve a single display value from a field's data points according to the
 * chosen value-mapping mode. Null, NaN, and non-finite values are skipped;
 * numeric strings and booleans count as their number (toReading).
 * Negative values are clamped to 0 by default (matching how the panel treats
 * throughput). Pass `{ preserveNegative: true }` for tooltip extra metrics,
 * where any finite reading is a real value (#370): RSSI, RSRP, optical power,
 * temperature, deltas, and a genuine 0. With preserveNegative, missing
 * data returns undefined; otherwise it returns 0.
 *
 * - last: the most recent valid value (default, original behaviour)
 * - avg:  arithmetic mean of the valid values
 * - min:  smallest valid value
 * - max:  largest valid value
 * - p95:  95th percentile (nearest-rank) of the valid values
 */
export function aggregateFieldValues(
  values: Array<number | null | undefined> | null | undefined,
  mode: ValueMappingMode | undefined,
  options?: { preserveNegative?: false }
): number;
// eslint-disable-next-line no-redeclare
export function aggregateFieldValues(
  values: Array<number | null | undefined> | null | undefined,
  mode: ValueMappingMode | undefined,
  options: { preserveNegative?: boolean }
): number | undefined;
// eslint-disable-next-line no-redeclare
export function aggregateFieldValues(
  values: Array<number | null | undefined> | null | undefined,
  mode: ValueMappingMode | undefined,
  options?: { preserveNegative?: boolean }
): number | undefined {
  const preserveNegative = options?.preserveNegative === true;
  if (!values || values.length === 0) {
    return preserveNegative ? undefined : 0;
  }
  const valid: number[] = [];
  let lastValid = 0;
  for (let i = 0; i < values.length; i++) {
    const v = toReading(values[i]);
    if (v !== undefined) {
      const resolved = preserveNegative ? v : Math.max(0, v);
      valid.push(resolved);
      lastValid = resolved;
    }
  }

  if (valid.length === 0) {
    return preserveNegative ? undefined : 0;
  }

  switch (mode) {
    case 'avg': {
      let sum = 0;
      for (const v of valid) {
        sum += v;
      }
      return sum / valid.length;
    }
    case 'min': {
      let m = valid[0];
      for (const v of valid) {
        if (v < m) {
          m = v;
        }
      }
      return m;
    }
    case 'max': {
      let m = valid[0];
      for (const v of valid) {
        if (v > m) {
          m = v;
        }
      }
      return m;
    }
    case 'p95': {
      const sorted = [...valid].sort((a, b) => a - b);
      // Nearest-rank method: smallest value >= 95% of the data.
      const rank = Math.ceil(0.95 * sorted.length);
      const idx = Math.min(sorted.length - 1, Math.max(0, rank - 1));
      return sorted[idx];
    }
    case 'last':
    default:
      return lastValid;
  }
}

/**
 * Resolve the full VIA chain a link belongs to (#179): starting from one link,
 * walk backward through connection-node sources and forward through
 * connection-node targets, collecting every segment of the logical link.
 * Returns the set of link ids in the chain (always includes the given link).
 */
export function resolveLinkChain(allLinks: Link[], linkId: string): Set<string> {
  const chain = new Set<string>([linkId]);
  // The walk reads only endpoints; a partial saved link (#392) without both
  // of them cannot be part of a chain.
  const links = allLinks.filter((l) => !!l?.nodes?.[0]?.id && !!l?.nodes?.[1]?.id);
  const byId = new Map(links.map((l) => [l.id, l]));
  const start = byId.get(linkId);
  if (!start) {
    return chain;
  }

  // Index segments by their endpoint node ids once, so each hop of the chain
  // walk is a map lookup instead of a scan (keeps hover-time resolution
  // linear on dense maps).
  const bySourceNode = new Map<string, Link[]>();
  const byTargetNode = new Map<string, Link[]>();
  for (const l of links) {
    if (l.nodes[0]?.id) {
      const list = bySourceNode.get(l.nodes[0].id) ?? [];
      list.push(l);
      bySourceNode.set(l.nodes[0].id, list);
    }
    if (l.nodes[1]?.id) {
      const list = byTargetNode.get(l.nodes[1].id) ?? [];
      list.push(l);
      byTargetNode.set(l.nodes[1].id, list);
    }
  }

  // Walk backward: while the current segment starts at a connection node,
  // include the segment feeding that connection.
  let current: Link | undefined = start;
  for (let guard = 0; guard < links.length && current && current.nodes[0]?.isConnection; guard++) {
    const prev: Link | undefined = (byTargetNode.get(current.nodes[0].id) ?? []).find((l) => l.id !== current!.id);
    if (!prev || chain.has(prev.id)) {
      break;
    }
    chain.add(prev.id);
    current = prev;
  }

  // Walk forward: while the current segment ends at a connection node,
  // include the segment leaving that connection.
  current = start;
  for (let guard = 0; guard < links.length && current && current.nodes[1]?.isConnection; guard++) {
    const next: Link | undefined = (bySourceNode.get(current.nodes[1].id) ?? []).find((l) => l.id !== current!.id);
    if (!next || chain.has(next.id)) {
      break;
    }
    chain.add(next.id);
    current = next;
  }

  return chain;
}

/**
 * The segments a link tooltip reads its two sides from (#627). On a link
 * through VIA (connection) nodes the tooltip shows the whole chain: the A side
 * as the chain's first segment has it and the Z side as its last segment has
 * it, named after their outer nodes. A side that doesn't end at a VIA is read
 * from `link` itself. A side whose VIA doesn't lead to exactly one segment, a
 * broken or branching chain, is null: the tooltip keeps `link`'s own data for
 * it. The panel and the link editor share this walk, so the editor names each
 * side as the tooltip does.
 */
export function chainEndLinks<L, N extends { id: string }>(
  links: readonly L[],
  link: L,
  endsOf: (l: L) => readonly [N | undefined, N | undefined],
  isVia: (node: N) => boolean
): { A: L | null; Z: L | null } {
  const walk = (end: 0 | 1): L | null => {
    const far = end === 0 ? 1 : 0;
    let node = endsOf(link)[end];
    // A chain has fewer hops than there are links; a loop of VIAs is cut off.
    for (let hop = 0; node && isVia(node) && hop < links.length; hop++) {
      const id = node.id;
      const next = links.filter((l) => endsOf(l)[far]?.id === id);
      if (next.length !== 1) {
        return null;
      }
      node = endsOf(next[0])[end];
      if (!node || !isVia(node)) {
        return next[0];
      }
    }
    return node && isVia(node) ? null : link;
  };
  return { A: walk(0), Z: walk(1) };
}

/*
 * Polyline path math (#332). A "path" is an ordered list of >= 2 points: the
 * link's A endpoint, its optional waypoints, and its Z endpoint. All distances
 * are arc lengths along the polyline, so every consumer that used to lerp on
 * the straight A->Z chord (meet point, labels, markers, animation) lands ON
 * the drawn line regardless of bends. For a two-point path these degrade to
 * exactly the old straight-line math.
 */

/**
 * Boundary guard for persisted waypoints (#332): dashboard JSON can be
 * hand-edited, partial, or hostile. Returns only well-formed points with
 * finite numeric x/y; anything else (non-array, junk entries, NaN/Infinity
 * coordinates) is dropped so downstream arc-length math never sees it.
 */
export function sanitizeWaypoints(input: unknown): Position[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const result: Position[] = [];
  for (const p of input) {
    if (
      p !== null &&
      typeof p === 'object' &&
      Number.isFinite((p as Position).x) &&
      Number.isFinite((p as Position).y)
    ) {
      result.push({ x: (p as Position).x, y: (p as Position).y });
    }
  }
  return result;
}

/** Total arc length of a polyline. 0 for fewer than two points. */
export function pathTotalLength(pts: Position[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return total;
}

/**
 * A polyline as the line it draws: its two ends and, between them, only the
 * points where it turns. A point on the straight line between its neighbours
 * is no bend, and nothing drawn changes there (a waypoint dropped on a
 * straight link, #722); a point that repeats the one before it is none
 * either. A piece that turns straight back on itself keeps its point. Each
 * piece is told by the direction it sets out in, so a long run of points
 * cannot drift round a curve unseen.
 */
export function pathBends(pts: Position[]): Position[] {
  if (pts.length < 3) {
    return pts;
  }
  const out: Position[] = [pts[0]];
  // The direction of the piece being walked, from the point it starts at.
  let dir: Position | null = null;
  let last = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - last.x, pts[i].y - last.y);
    if (!(len > 0)) {
      continue;
    }
    const next = { x: (pts[i].x - last.x) / len, y: (pts[i].y - last.y) / len };
    if (dir && !(dir.x * next.x + dir.y * next.y > 1 - 1e-12)) {
      out.push(last);
      dir = next;
    }
    dir ??= next;
    last = pts[i];
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Point at arc distance `dist` along the polyline, clamped to [0, length]. */
export function pointAtPathLength(pts: Position[], dist: number): Position {
  if (pts.length === 0) {
    return { x: 0, y: 0 };
  }
  let remaining = Math.max(0, dist);
  for (let i = 1; i < pts.length; i++) {
    const segLen = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (remaining <= segLen) {
      const t = segLen === 0 ? 0 : remaining / segLen;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
      };
    }
    remaining -= segLen;
  }
  return { ...pts[pts.length - 1] };
}

/** Point at `pct` (0..1) of the total arc length. */
export function pointAtPathPercent(pts: Position[], pct: number): Position {
  return pointAtPathLength(pts, pathTotalLength(pts) * Math.min(1, Math.max(0, pct)));
}

/**
 * Unit direction vector of the segment containing arc distance `dist`.
 * Zero-length segments are skipped; a degenerate path falls back to +x so
 * arrow math never receives NaN (mirrors getArrowPolygon's guard).
 */
export function directionAtPathLength(pts: Position[], dist: number): Position {
  let remaining = Math.max(0, dist);
  let lastDir: Position | null = null;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const segLen = Math.hypot(dx, dy);
    if (segLen > 0) {
      lastDir = { x: dx / segLen, y: dy / segLen };
      if (remaining <= segLen) {
        return lastDir;
      }
    }
    remaining -= segLen;
  }
  return lastDir ?? { x: 1, y: 0 };
}

/**
 * The sub-polyline between arc distances `fromDist` and `toDist` (clamped,
 * fromDist <= toDist), with interpolated points at both cuts. Interior
 * points falling inside the range are preserved, so rendering the result
 * keeps every bend.
 */
export function subPath(pts: Position[], fromDist: number, toDist: number): Position[] {
  const total = pathTotalLength(pts);
  const from = Math.min(Math.max(0, fromDist), total);
  const to = Math.min(Math.max(from, toDist), total);
  const result: Position[] = [pointAtPathLength(pts, from)];
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    walked += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (walked > from && walked < to) {
      result.push({ ...pts[i] });
    }
  }
  result.push(pointAtPathLength(pts, to));
  return result;
}

/** How many steps back lastFitBefore takes at most, before it takes the rest at once. */
const MOST_STEPS_BACK = 500;

/**
 * The largest number below `from`, and no less than `least`, that `fits`,
 * where `from` does not: looked for back from `from` a `step` at a time, then
 * narrowed down inside that step. Not by halving the whole way: what fits
 * may do so in several stretches, and that can end in any of them, where
 * this ends in the last one a step long or more (#722). `least` where none
 * fits. The steps are bounded: from a number so large that
 * a step back is lost to rounding, they would get nowhere.
 */
export function lastFitBefore(from: number, least: number, step: number, fits: (at: number) => boolean): number {
  const by = step > 0 ? step : 1;
  let [lo, hi] = [Math.max(least, from - by), from];
  for (let n = 2; lo > least && !fits(lo); n++) {
    [lo, hi] = [n <= MOST_STEPS_BACK ? Math.max(least, from - n * by) : least, lo];
  }
  // To well under a pixel.
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    [lo, hi] = fits(mid) ? [mid, hi] : [lo, mid];
  }
  return lo;
}

/**
 * The area of a polygon (an arrowhead) inside a box: the polygon clipped to
 * the box's four edges (Sutherland-Hodgman), then its area. 0 when they
 * don't meet, or for a box with an edge that is not a finite number. How
 * much of a one-way link's arrowhead its Z node covers (#722).
 */
export function polygonAreaInBox(polygon: Position[], box: Box): number {
  if (![box.x1, box.y1, box.x2, box.y2].every(Number.isFinite)) {
    return 0;
  }
  const edges: Array<['x' | 'y', number, number]> = [
    ['x', box.x1, 1],
    ['x', box.x2, -1],
    ['y', box.y1, 1],
    ['y', box.y2, -1],
  ];
  let poly = polygon;
  for (const [axis, at, sign] of edges) {
    const inside = (p: Position) => sign * (p[axis] - at) >= 0;
    const next: Position[] = [];
    poly.forEach((p, k) => {
      const q = poly[(k + 1) % poly.length];
      if (inside(p)) {
        next.push(p);
      }
      if (inside(p) !== inside(q)) {
        const t = (at - p[axis]) / (q[axis] - p[axis]);
        next.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    });
    poly = next;
  }
  let twice = 0;
  poly.forEach((p, k) => {
    const q = poly[(k + 1) % poly.length];
    twice += p.x * q.y - q.x * p.y;
  });
  return poly.length < 3 ? 0 : Math.abs(twice) / 2;
}

/**
 * Rounded polyline corners (#336): replace each interior bend with a
 * flattened quadratic Bézier (entry/exit points `radius` px along the
 * adjacent segments, control point at the bend). Returns a plain point list,
 * so every arc-length consumer (arrows, labels, animation, collision) works
 * unchanged — this is the "flatten curves to a dense polyline" extension
 * contract. radius <= 0 or a path without bends returns the input untouched.
 * The radius is clamped to half of each adjacent segment so neighboring
 * corners never overlap.
 */
export function roundPathCorners(pts: Position[], radius: number): Position[] {
  if (radius <= 0 || pts.length < 3) {
    return pts;
  }
  const STEPS = 6;
  const out: Position[] = [{ ...pts[0] }];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const inLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const outLen = Math.hypot(next.x - cur.x, next.y - cur.y);
    if (inLen === 0 || outLen === 0) {
      out.push({ ...cur });
      continue;
    }
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const pIn = { x: cur.x - ((cur.x - prev.x) / inLen) * r, y: cur.y - ((cur.y - prev.y) / inLen) * r };
    const pOut = { x: cur.x + ((next.x - cur.x) / outLen) * r, y: cur.y + ((next.y - cur.y) / outLen) * r };
    for (let s = 0; s <= STEPS; s++) {
      const t = s / STEPS;
      const a = (1 - t) * (1 - t);
      const b = 2 * (1 - t) * t;
      const c = t * t;
      out.push({ x: a * pIn.x + b * cur.x + c * pOut.x, y: a * pIn.y + b * cur.y + c * pOut.y });
    }
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

/**
 * Perpendicular offset vector for a link, taken from its A->Z chord (#336).
 *
 * `linkOffset` spreads parallel links between the same node pair apart. On a
 * polyline the whole path is TRANSLATED by this vector rather than offset
 * per-segment with miter joins, and that choice is deliberate:
 *
 *   - A translation is an isometry, so it cannot introduce a self-intersection
 *     that the drawn path did not already have. True per-segment offsetting
 *     inverts wherever the offset exceeds the local radius of curvature, which
 *     for a rounded bend IS the corner radius — a cornerRadius of 18 with a
 *     linkOffset of 18 self-intersects, and there is no safe sign to pick
 *     because a route that turns both ways has an inner bend either way.
 *   - It preserves arc length exactly, so `arrowMeetPercent`, value labels,
 *     collision spreading and animation duration land at the same place on
 *     every link of a parallel bundle. Per-segment offsetting reparametrizes
 *     the path and silently drifts them apart — the opposite of what the
 *     option exists to do.
 *
 * The chord is measured between the UNOFFSET endpoints so every link in a
 * bundle shifts along the same axis. Returns a zero vector for a zero/absent
 * offset or coincident endpoints, so callers need no special-casing.
 */
export function chordNormalOffset(from: Position, to: Position, offset: number | undefined): Position {
  if (!offset || !Number.isFinite(offset)) {
    return { x: 0, y: 0 };
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  // Non-finite as well as zero. The pre-#336 straight-link code guarded this
  // with `if (dist > 0)`, which is false for NaN and so produced no shift from
  // corrupted node coordinates. `dist === 0` alone is TRUE-skipping for NaN, so
  // it would return {NaN, NaN} — and the caller's `x !== 0 || y !== 0` check
  // reads that as a real offset, letting NaN reach the rendered SVG. This keeps
  // the old safety semantics.
  if (!Number.isFinite(dist) || dist === 0) {
    return { x: 0, y: 0 };
  }
  // `+ 0` normalizes negative zero, which -dy produces on a horizontal chord.
  // Purely so the value is canonical: JavaScript already stringifies -0 as "0",
  // so it could never have surfaced in an SVG attribute, and -0 === 0 leaves
  // the caller's zero-check unaffected either way.
  return { x: (-dy / dist) * offset + 0, y: (dx / dist) * offset + 0 };
}

/** A point shifted by `delta`. Fresh object; never mutates the input. */
export function translatePoint(p: Position, delta: Position): Position {
  return { x: p.x + delta.x, y: p.y + delta.y };
}

/** Every point of a path shifted by `delta`. Fresh objects. */
export function translatePath(pts: Position[], delta: Position): Position[] {
  return pts.map((p) => translatePoint(p, delta));
}

export interface GradientStop {
  /** Position along the gradient axis, 0..1, non-decreasing. */
  offset: number;
  color: string;
}

/** rgb/rgba string for a linear blend of two parsed colors. Alpha-aware. */
function blendRgb(a: number[], b: number[], f: number): string {
  const t = Math.min(1, Math.max(0, f));
  const ch = (i: number) => Math.round(a[i] + (b[i] - a[i]) * t);
  const alphaA = a.length > 3 ? a[3] : 1;
  const alphaZ = b.length > 3 ? b[3] : 1;
  const alpha = alphaA + (alphaZ - alphaA) * t;
  return alpha >= 1
    ? `rgb(${ch(0)},${ch(1)},${ch(2)})`
    : `rgba(${ch(0)},${ch(1)},${ch(2)},${Math.round(alpha * 1000) / 1000})`;
}

/** parseColor, but returns null instead of throwing on formats it can't read. */
function tryParseColor(input: string): number[] | null {
  try {
    const parsed = parseColor(input.toUpperCase());
    return Array.isArray(parsed) && parsed.length >= 3 && parsed.every((n) => Number.isFinite(n)) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Stops for a link's color gradient, placed so the A->Z ramp follows the DRAWN
 * path by ARC LENGTH rather than the straight A->Z chord (#336 item 4).
 *
 * The gradient axis stays the chord — an SVG linearGradient has no other
 * option — but a point at arc length s along the path lands at chord fraction
 * `project(s)`, which on a bent path is not s/L. Emitting one stop per vertex,
 * positioned at that vertex's chord projection and colored by its arc-length
 * fraction, makes the two agree: the color seen at s becomes ramp(s / L).
 * Wherever a segment has extent along the chord, projection and arc length are
 * both linear in the segment parameter, so the gradient's own linear
 * interpolation is exact there.
 *
 * The one case it cannot be exact is a segment running PERPENDICULAR to the
 * chord: it has zero extent along the gradient axis, so both of its endpoints
 * land on the same stop offset and it renders as a single flat color rather
 * than a ramp. No single-axis gradient can do better — an SVG linearGradient
 * has exactly one axis, and a perpendicular run has no room on it. This is a
 * limitation, not a corruption: that stretch simply does not change color,
 * and every other part of the path still tracks arc length. Per-segment
 * gradients would fix it, at the cost of rendering each segment as its own
 * element — see the note below on why that trade is not worth making.
 *
 * This keeps ONE gradient element per link. The alternative — a gradient per
 * segment — would also require rendering every segment as its own element,
 * multiplying SVG nodes by the bend count on exactly the dense maps that need
 * polylines most.
 *
 * Falls back to the plain two-stop chord gradient (byte-identical to the
 * pre-#336 output) for straight paths, coincident endpoints, zero-length
 * paths, and colors the parser cannot read — the last of which keeps an
 * unexpected color format from silently rendering as black.
 *
 * A path that doubles back projects non-monotonically. Offsets are clamped
 * non-decreasing, as SVG requires: the backtracking stretch collapses onto a
 * single offset, so it renders as one color step at that point rather than a
 * reversed ramp. Only a hairpin tighter than the link's own chord does this.
 */
export function pathGradientStops(pts: Position[], colorA: string, colorZ: string): GradientStop[] {
  const plain: GradientStop[] = [
    { offset: 0, color: colorA },
    { offset: 1, color: colorZ },
  ];
  if (pts.length < 3) {
    return plain;
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  const cx = last.x - first.x;
  const cy = last.y - first.y;
  const chordLen2 = cx * cx + cy * cy;
  const total = pathTotalLength(pts);
  // Node positions reach here straight from saved options, so a hand-edited
  // coordinate can be NaN/Infinity. pathTotalLength propagates a bad interior
  // vertex into `total` and a bad endpoint into `chordLen2`, so these two
  // checks cover the whole path — without them a single junk number renders as
  // offset="NaN%" and stop-color="rgba(NaN,NaN,NaN,NaN)".
  if (!Number.isFinite(chordLen2) || !Number.isFinite(total) || chordLen2 === 0 || total === 0) {
    return plain;
  }
  const rgbA = tryParseColor(colorA);
  const rgbZ = tryParseColor(colorZ);
  if (!rgbA || !rgbZ) {
    return plain;
  }

  const stops: GradientStop[] = [];
  let walked = 0;
  let highest = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      walked += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    const raw = ((pts[i].x - first.x) * cx + (pts[i].y - first.y) * cy) / chordLen2;
    const offset = Math.max(highest, Math.min(1, Math.max(0, raw)));
    highest = offset;
    stops.push({ offset, color: blendRgb(rgbA, rgbZ, walked / total) });
  }
  // The endpoints ARE the axis ends; pin them past any floating-point drift.
  stops[0].offset = 0;
  stops[stops.length - 1].offset = 1;
  return stops;
}

/**
 * Index of the polyline segment nearest to a point (#336): used to decide
 * where along a link a right-click-inserted waypoint belongs. Returns i such
 * that the segment pts[i] -> pts[i+1] minimizes point-to-segment distance;
 * for a path [startA, ...waypoints, startZ] this i is exactly the insertion
 * index into the waypoint list. 0 for degenerate inputs.
 */
export function nearestSegmentIndex(pts: Position[], p: Position): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x;
    const ay = pts[i].y;
    const dx = pts[i + 1].x - ax;
    const dy = pts[i + 1].y - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2));
    const dist = Math.hypot(p.x - (ax + t * dx), p.y - (ay + t * dy));
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/** SVG path data ("M x y L x y ...") for a polyline — animateMotion input. */
export function pathToSvg(pts: Position[]): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

/** SVG <polyline> points attribute for a polyline. */
export function pathToPoints(pts: Position[]): string {
  return pts.map((p) => `${p.x},${p.y}`).join(' ');
}

export interface LabelPlacement {
  key: string;
  // The segment the label slides along, and its preferred position (percent).
  segment: { x1: number; y1: number; x2: number; y2: number };
  // When the link is a polyline (#332), the full point list the label slides
  // along instead — ordered the same way as `segment` (segment.x1/y1 is the
  // path's first point). Absent for straight links.
  path?: Position[];
  offsetPercent: number;
  width: number;
  height: number;
  // Boxes the label must not be drawn over: its own node (#476). A spot that
  // overlaps one is never chosen.
  avoid?: Box[];
}

const labelBoxAt = (l: LabelPlacement, pct: number) => {
  let x: number;
  let y: number;
  if (l.path && l.path.length > 2) {
    const p = pointAtPathPercent(l.path, pct / 100);
    x = p.x;
    y = p.y;
  } else {
    x = l.segment.x1 + ((l.segment.x2 - l.segment.x1) * pct) / 100;
    y = l.segment.y1 + ((l.segment.y2 - l.segment.y1) * pct) / 100;
  }
  return { x0: x - l.width / 2, y0: y - l.height / 2, x1: x + l.width / 2, y1: y + l.height / 2 };
};

const boxesOverlap = (a: ReturnType<typeof labelBoxAt>, b: ReturnType<typeof labelBoxAt>) =>
  a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/**
 * Greedy label de-overlap pass (#179): keeps each label on its own link
 * segment, nudging its offset percentage away from already-placed labels.
 * Returns the resolved offset percent per label key; labels that cannot be
 * de-overlapped within the segment keep their preferred position.
 */
export function spreadLabels(labels: LabelPlacement[], step = 8, min = 10, max = 90): Map<string, number> {
  const placed: Array<ReturnType<typeof labelBoxAt>> = [];
  const result = new Map<string, number>();

  for (const label of labels) {
    let chosen = label.offsetPercent;
    let found = false;
    // Try the preferred spot, then alternate outward: +step, -step, +2step, ...
    for (let k = 0; k <= Math.ceil((max - min) / step); k++) {
      for (const dir of k === 0 ? [0] : [1, -1]) {
        const pct = label.offsetPercent + dir * k * step;
        if (pct < min || pct > max) {
          continue;
        }
        const box = labelBoxAt(label, pct);
        const blocked = (label.avoid ?? []).some(
          (b) => box.x0 < b.x2 && box.x1 > b.x1 && box.y0 < b.y2 && box.y1 > b.y1
        );
        if (!blocked && !placed.some((p) => boxesOverlap(box, p))) {
          chosen = pct;
          found = true;
          break;
        }
      }
      if (found) {
        break;
      }
    }
    placed.push(labelBoxAt(label, chosen));
    result.set(label.key, chosen);
  }

  return result;
}
