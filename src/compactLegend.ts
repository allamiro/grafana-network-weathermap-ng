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
import { Box } from './legendPlacement';
import { mapOnScreen, mapShiftOf } from './mapOnScreen';
import { Threshold } from './types';

// Two boxes overlap when they share some area: touching edges don't.
const boxesOverlap = (a: Box, b: Box) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
  Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);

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
 * Where a box on the map is drawn in the panel, in panel pixels, as the panel
 * draws the map (mapOnScreen, with the panel's own CSS pixels for the screen):
 * the map's pan and zoom move and scale the group it is drawn in (mapShiftOf),
 * inside a viewBox of the designed size times 1.2^zoom fitted whole into the
 * panel and centred. A panel or map of no size draws it nowhere: an empty box.
 */
export const mapBoxToPanel = (b: MapBox, view: MapView, panel: { width: number; height: number }): Box => {
  const zoom = Math.pow(1.2, view.zoomScale);
  const { width, height } = view.panelSize;
  const on = mapOnScreen(
    { left: 0, top: 0, ...panel },
    panel,
    { width: width * zoom, height: height * zoom },
    mapShiftOf(view.panelSize, zoom, view.offset)
  );
  if (!on) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  return {
    left: on.e + b.x1 * on.a,
    top: on.f + b.y1 * on.d,
    width: (b.x2 - b.x1) * on.a,
    height: (b.y2 - b.y1) * on.d,
  };
};

/**
 * The other overlays with the legend at some spot: where they are, how much
 * of them lies over each other (`clash`, in square pixels), and where they
 * were before the legend moved any of them (`homes`).
 */
export type Overlays = { boxes: Box[]; clash: number; homes: Box[] };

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
 * 1. the least of the nodes (none, where any spot covers none): under it,
 *    and, given `avoid` as a function, under the other overlays it pushes
 *    onto them: past what those cover where they go with no legend in the
 *    way, so an overlay that covers a node anyway is no spot's doing, and
 *    pushing one off a node earns a spot nothing,
 * 2. the least of the other overlays (`avoid`), and of them over each other:
 *    given as a function, where they end up with the legend at that spot
 *    (overlaysAround), so the legend docks where it leaves them room; then
 *    the least of where they were, so it moves them only where it must,
 * 3. given `clear`, one it says is clear: the legend button on a small panel
 *    keeps off the map's links and labels too where a spot does (#722),
 * 4. the least of the map's drawn area (`map`): a narrow panel draws the map
 *    with empty bands above and below it, where the legend covers nothing,
 * 5. and is nearest where the user placed the legend (`prefer`, the full
 *    legend's top-left corner).
 * The box is cut to fit the panel (a stack of blocks then scrolls), so it
 * never leaves the panel.
 *
 * A stack of blocks scrolls, so it can also be cut short, as the full
 * legend's stack is fitted above what is under it (fitLegendStack): where
 * the spot that wins covers some other overlay, each spot may also end
 * `margin` px above the first overlay it covers, clear of all of them, if
 * that leaves it at least `minHeight` tall (its first block; a lone block is
 * its own first block, so it is never cut). Those join the spots above, in
 * the same order.
 */
export const dockLegend = ({
  panel,
  size,
  prefer,
  nodes,
  avoid = [],
  map,
  clear,
  margin,
  bottomReserve,
  minHeight,
}: {
  panel: { width: number; height: number };
  size: { width: number; height: number };
  prefer: { x: number; y: number };
  nodes: Box[];
  // As a function: where the others go with the legend at `box`, or with
  // no legend in the way (overlaysAround).
  avoid?: Box[] | ((box?: Box) => Overlays);
  map?: Box;
  // Whether a spot covers nothing else it should keep off.
  clear?: (box: Box) => boolean;
  margin: number;
  bottomReserve: number;
  // The first block: given, a stack may be cut short above the overlays
  // under it, to no less than this.
  minHeight?: number;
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
  const around = (box?: Box): Overlays =>
    typeof avoid === 'function' ? avoid(box) : { boxes: avoid, clash: 0, homes: avoid };
  const nodesUnder = (boxes: Box[]) =>
    boxes.reduce((sum, box) => nodes.reduce((s, n) => s + overlapArea(box, n), sum), 0);
  // The nodes the others cover with no legend in the way: no spot's doing.
  const coveredAnyway = nodesUnder(around().boxes);
  const candidate = (dock: Dock, box: Box, order: number) => {
    const overlays = around(box);
    return {
      dock,
      box,
      order,
      overlays: overlays.boxes,
      distance: Math.hypot(box.left - px, box.top - py),
      covered: nodesUnder([box]) + Math.max(0, nodesUnder(overlays.boxes) - coveredAnyway),
      coveredOverlays: overlays.boxes.reduce((a, o) => a + overlapArea(box, o), overlays.clash),
      coveredHomes: overlays.homes.reduce((a, o) => a + overlapArea(box, o), 0),
      blocked: clear && !clear(box) ? 1 : 0,
      coveredMap: map ? overlapArea(box, map) : 0,
    };
  };
  const candidates = DOCKS.map(([dock, fx, fy], order) =>
    candidate(dock, { left: Math.round(m + fx * freeX), top: Math.round(m + fy * freeY), width, height }, order)
  );
  const rank = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
    a.covered - b.covered ||
    a.coveredOverlays - b.coveredOverlays ||
    a.coveredHomes - b.coveredHomes ||
    a.blocked - b.blocked ||
    a.coveredMap - b.coveredMap ||
    a.distance - b.distance ||
    a.order - b.order;
  candidates.sort(rank);
  if (minHeight !== undefined && candidates[0].coveredOverlays > 0) {
    // Ended above the first overlay it covers there. Where the others go
    // with it that short is worked out again: they only move clear of it.
    const cut = candidates.flatMap(({ dock, box, order, overlays }) => {
      const covered = overlays.filter((o) => overlapArea(box, o) > 0);
      const short = { ...box, height: Math.floor(Math.min(...covered.map((o) => o.top)) - margin - box.top) };
      return covered.length > 0 && short.height >= Math.max(1, minHeight) ? [candidate(dock, short, order)] : [];
    });
    candidates.push(...cut);
    candidates.sort(rank);
  }
  const best = candidates[0];
  return { ...best.box, dock: best.dock };
};
