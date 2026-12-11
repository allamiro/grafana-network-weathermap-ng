// The compact color-scale legend for narrow panels (#545).
//
// The legend has a fixed pixel size while the map scales down with the
// panel, so on a narrow panel it covered much of the map. There, each legend
// block becomes one horizontal bar of its bands with the band edges labelled
// under it, and the legend docks at an edge or corner of the panel where it
// covers no node.
//
// When: the panel is narrower than 700 px AND narrower than the width the
// map was designed at (settings.panel.panelSize.width), so the map is drawn
// shrunk. Everything else keeps the legend as it always was: a wide panel,
// and a map shown at (or wider than) its designed width, whatever its height.
//
// Everything here is plain geometry in panel pixels, so it is tested without
// a browser; components/CompactColorScale.tsx draws it.
import { Box, boxesOverlap } from './bottomOverlays';
import { Threshold } from './types';

/** Panels narrower than this, drawing their map shrunk, get the compact legend. */
export const COMPACT_LEGEND_BELOW = 700;

/**
 * Whether the legend is drawn compact: the panel is narrower than 700 px and
 * narrower than the map's designed width. A map shown at its designed width
 * is not shrunk, so it keeps its legend, as does every wide panel.
 */
export const showsCompactLegend = (panelWidth: number, designedWidth: number): boolean =>
  panelWidth < COMPACT_LEGEND_BELOW && panelWidth < designedWidth;

/**
 * The bar's width: 45% of the panel, at least 120 and at most 200 px, and
 * never more than fits beside `chrome` (the dock margins, padding and border).
 */
export const compactBarWidth = (panelWidth: number, chrome: number): number =>
  Math.max(0, Math.min(200, Math.max(120, Math.round(panelWidth * 0.45)), Math.floor(panelWidth - chrome)));

const finite = (n: number) => (Number.isFinite(n) ? n : 0);

/**
 * How much of the bar each band gets, relative to the others. Percent mode:
 * the share of 0-100% it covers, the band from 100% (or above) up being open
 * (it gets the minimum width). Value mode: the same for every band, as the
 * full legend draws them.
 */
export const bandWeights = (thresholds: Threshold[], mode: 'percent' | 'value'): number[] =>
  thresholds.map((t, i) => {
    if (mode === 'value') {
      return 1;
    }
    const next = i + 1 < thresholds.length ? thresholds[i + 1].percent : Math.max(100, t.percent);
    return Math.max(0, finite(next - t.percent));
  });

/**
 * Whole-pixel widths for bands of the given weights, adding up to `total`.
 * Every band is at least `min` wide (when they all fit), the rest shared out
 * by weight. All weights zero: equal widths.
 */
export const bandWidths = (weights: number[], total: number, min: number): number[] => {
  const n = weights.length;
  if (n === 0) {
    return [];
  }
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = w.reduce((a, b) => a + b, 0);
  let raw: number[];
  if (sum === 0 || min * n >= total) {
    raw = w.map(() => total / n);
  } else {
    // Bands whose share falls below the minimum get the minimum; the others
    // share what is left, by weight. Repeat until no share is below it.
    const fixed = w.map(() => false);
    for (let changed = true; changed;) {
      changed = false;
      const free = total - min * fixed.filter(Boolean).length;
      const freeWeight = w.reduce((a, x, i) => (fixed[i] ? a : a + x), 0);
      w.forEach((x, i) => {
        if (!fixed[i] && (freeWeight === 0 || (free * x) / freeWeight < min)) {
          fixed[i] = true;
          changed = true;
        }
      });
    }
    const free = total - min * fixed.filter(Boolean).length;
    const freeWeight = w.reduce((a, x, i) => (fixed[i] ? a : a + x), 0);
    raw = w.map((x, i) => (fixed[i] || freeWeight === 0 ? min : (free * x) / freeWeight));
  }
  // Round the edges, not the widths, so the widths add up to the total.
  let acc = 0;
  let prevEdge = 0;
  return raw.map((r) => {
    acc += r;
    const edge = Math.round(acc);
    const width = edge - prevEdge;
    prevEdge = edge;
    return width;
  });
};

/** A value as a unit formatter writes it: the number, and the unit after it. */
export interface ValueParts {
  text: string;
  suffix: string;
}

/**
 * The text at each band edge, left to right: each band's start, and in
 * percent mode the bar's end, 100%, unless the last band runs from 100% (or
 * above) and is open. A value scale's top band is always open. When every
 * value has the same unit after it ("-28 dBm", "-8 dBm"), only the last
 * label writes it ("-28", "-8 dBm"), so more labels fit; units that scale
 * ("1 Mb/s", "1 Gb/s") are written on each.
 */
export const edgeTexts = (
  thresholds: Threshold[],
  mode: 'percent' | 'value',
  formatValue: (v: number) => ValueParts
): string[] => {
  if (thresholds.length === 0) {
    return [];
  }
  if (mode === 'percent') {
    const texts = thresholds.map((t) => `${t.percent}%`);
    return thresholds[thresholds.length - 1].percent < 100 ? [...texts, '100%'] : texts;
  }
  const parts = thresholds.map((t) => formatValue(t.percent));
  const suffix = parts[0].suffix;
  const shared = parts.length > 1 && suffix.trim() !== '' && parts.every((p) => p.suffix === suffix);
  return parts.map((p, i) => (shared && i < parts.length - 1 ? p.text : p.text + p.suffix));
};

export interface PlacedTick {
  text: string;
  /** Left edge of the label, in px from the bar's left end. */
  left: number;
  width: number;
}

/**
 * Which edge labels show, and where. A label starts at its edge, under the
 * band it opens, and is moved in to stay within the bar (so the label at the
 * bar's end, 100%, ends there). The first and the last always show (the last
 * unless it would touch the first); the others show where they keep `gap` px
 * from every label already placed, left to right. Every band's range is also
 * its hover and screen-reader text, so a label left out loses nothing.
 */
export const placeTicks = (
  texts: string[],
  edges: number[],
  barWidth: number,
  measure: (text: string) => number,
  gap: number
): PlacedTick[] => {
  const ticks = texts.map((text, i) => {
    const width = Math.min(Math.ceil(measure(text)), barWidth);
    const left = Math.round(Math.min(Math.max(edges[i] ?? 0, 0), barWidth - width));
    return { text, left, width };
  });
  const clear = (a: PlacedTick, b: PlacedTick) => a.left + a.width + gap <= b.left || b.left + b.width + gap <= a.left;
  const shown = ticks.map(() => false);
  const order = ticks.length > 1 ? [0, ticks.length - 1, ...ticks.slice(1, -1).map((_, i) => i + 1)] : [0];
  order.forEach((i) => {
    if (ticks[i] && ticks.every((t, j) => !shown[j] || clear(t, ticks[i]))) {
      shown[i] = true;
    }
  });
  return ticks.filter((_, i) => shown[i]);
};

/** A box in map coordinates (settings.panel.panelSize space). */
export interface MapBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** The map's saved view: its designed size, zoom and pan. */
export interface MapView {
  panelSize: { width: number; height: number };
  zoomScale: number;
  offset: { x: number; y: number };
}

/**
 * Where a box on the map is drawn in the panel, in panel pixels: the map's
 * pan and zoom (the transform on its group, inside a viewBox of the designed
 * size times 1.2^zoom), then the SVG's viewBox fitted into the panel and
 * centered (preserveAspectRatio xMidYMid meet, the default).
 */
export const mapBoxToPanel = (b: MapBox, view: MapView, panel: { width: number; height: number }): Box => {
  const z = Math.pow(1.2, view.zoomScale);
  const vbW = view.panelSize.width * z;
  const vbH = view.panelSize.height * z;
  const s = Math.min(panel.width / vbW, panel.height / vbH);
  const ox = (panel.width - vbW * s) / 2;
  const oy = (panel.height - vbH * s) / 2;
  const tx = (vbW - view.panelSize.width) / 2 + view.offset.x;
  const ty = (vbH - view.panelSize.height) / 2 + view.offset.y;
  return {
    left: ox + (b.x1 + tx) * s,
    top: oy + (b.y1 + ty) * s,
    width: (b.x2 - b.x1) * s,
    height: (b.y2 - b.y1) * s,
  };
};

export type Dock = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top' | 'bottom' | 'left' | 'right';

// Where along the free width and height each dock sits; corners first, so a
// corner wins a tie.
const DOCKS: Array<[Dock, number, number]> = [
  ['top-left', 0, 0],
  ['top-right', 1, 0],
  ['bottom-left', 0, 1],
  ['bottom-right', 1, 1],
  ['top', 0.5, 0],
  ['bottom', 0.5, 1],
  ['left', 0, 0.5],
  ['right', 1, 0.5],
];

const overlapArea = (a: Box, b: Box) =>
  boxesOverlap(a, b)
    ? (Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
      (Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top))
    : 0;

/**
 * Where the compact legend goes: one of the panel's corners or edge middles,
 * `margin` px in from the edge, and above the bottom `bottomReserve` px (the
 * timeline bar). In order, the spot that covers
 * 1. the least of the nodes (none, where any spot covers none),
 * 2. the least of the other overlays (`avoid`),
 * 3. the least of the map's drawn area (`map`): a narrow panel draws the map
 *    with empty bands above and below it, where the legend covers nothing,
 * 4. and is nearest where the user placed the legend (`prefer`, the full
 *    legend's top-left corner).
 * The box is cut to fit the panel (a stack of blocks then scrolls), so it
 * never leaves the panel.
 */
export const dockLegend = ({
  panel,
  size,
  prefer,
  nodes,
  avoid = [],
  map,
  margin,
  bottomReserve,
}: {
  panel: { width: number; height: number };
  size: { width: number; height: number };
  prefer: { x: number; y: number };
  nodes: Box[];
  avoid?: Box[];
  map?: Box;
  margin: number;
  bottomReserve: number;
}): Box & { dock: Dock } => {
  const W = Math.max(0, panel.width);
  const H = Math.max(0, panel.height - Math.max(0, bottomReserve));
  const m = Math.max(0, Math.min(margin, Math.floor(W / 2), Math.floor(H / 2)));
  const width = Math.max(0, Math.min(size.width, W - 2 * m));
  const height = Math.max(0, Math.min(size.height, H - 2 * m));
  const freeX = W - 2 * m - width;
  const freeY = H - 2 * m - height;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(Number.isFinite(v) ? v : lo, lo), hi);
  const px = clamp(prefer.x, m, m + freeX);
  const py = clamp(prefer.y, m, m + freeY);
  const candidates = DOCKS.map(([dock, fx, fy], order) => {
    const box = { left: Math.round(m + fx * freeX), top: Math.round(m + fy * freeY), width, height };
    return {
      dock,
      box,
      order,
      distance: Math.hypot(box.left - px, box.top - py),
      covered: nodes.reduce((a, n) => a + overlapArea(box, n), 0),
      coveredOverlays: avoid.reduce((a, o) => a + overlapArea(box, o), 0),
      coveredMap: map ? overlapArea(box, map) : 0,
    };
  });
  candidates.sort(
    (a, b) =>
      a.covered - b.covered ||
      a.coveredOverlays - b.coveredOverlays ||
      a.coveredMap - b.coveredMap ||
      a.distance - b.distance ||
      a.order - b.order
  );
  const best = candidates[0];
  return { ...best.box, dock: best.dock };
};
