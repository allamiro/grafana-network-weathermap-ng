// The compact legend's geometry (#545): when it applies, how the bar is cut
// into bands, which edge labels show, and where it docks. Plain functions of
// panel pixels, so no browser layout is needed.
import {
  bandWeights,
  bandWidths,
  compactBarWidth,
  COMPACT_LEGEND_BELOW,
  dockLegend,
  edgeTexts,
  mapBoxToPanel,
  placeTicks,
  showsCompactLegend,
} from './compactLegend';
import { renderHook } from '@testing-library/react';
import { Box, CompactAround, measureLegends, overlaysAround, useLegendSpots } from './legendPlacement';
import { WeathermapSettings } from './types';

const t = (...percents: number[]) => percents.map((percent) => ({ percent, color: '#000000' }));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const overlap = (a: Box, b: Box) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
  Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);
const inside = (b: Box, p: { width: number; height: number }) =>
  b.left >= 0 && b.top >= 0 && b.left + b.width <= p.width && b.top + b.height <= p.height;

// A small deterministic generator, so a failure always reproduces.
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe('showsCompactLegend (#545)', () => {
  test('compact below 700 px, and only when the map is drawn narrower than designed', () => {
    expect(COMPACT_LEGEND_BELOW).toBe(700);
    expect(showsCompactLegend(699, 1250)).toBe(true);
    expect(showsCompactLegend(400, 1250)).toBe(true);
    expect(showsCompactLegend(599, 600)).toBe(true);
    // Wide panels keep the full legend, however much the map is shrunk.
    expect(showsCompactLegend(700, 1250)).toBe(false);
    expect(showsCompactLegend(1200, 4000)).toBe(false);
    // A map shown at (or wider than) its designed width is not shrunk.
    expect(showsCompactLegend(600, 600)).toBe(false);
    expect(showsCompactLegend(650, 600)).toBe(false);
    // A broken saved size never turns it on.
    expect(showsCompactLegend(400, NaN)).toBe(false);
  });
});

describe('compactBarWidth (#545)', () => {
  test('45% of the panel, from 120 to 200 px, and never wider than fits', () => {
    expect(compactBarWidth(600, 24)).toBe(200);
    expect(compactBarWidth(400, 24)).toBe(180);
    expect(compactBarWidth(200, 24)).toBe(120);
    expect(compactBarWidth(130, 24)).toBe(106);
    expect(compactBarWidth(10, 24)).toBe(0);
  });
});

describe('bands (#545)', () => {
  test('percent mode: each band weighs the share of 0-100% it covers', () => {
    expect(bandWeights(t(0, 25, 50, 75, 90), 'percent')).toEqual([25, 25, 25, 15, 10]);
    expect(bandWeights(t(10, 50), 'percent')).toEqual([40, 50]);
    // A band from 100% up is open: it weighs nothing and gets the minimum.
    expect(bandWeights(t(0, 50, 100), 'percent')).toEqual([50, 50, 0]);
  });

  test('value mode: every band weighs the same, as the full legend draws them', () => {
    expect(bandWeights(t(-100, -41, -36, 0), 'value')).toEqual([1, 1, 1, 1]);
  });

  test('widths follow the weights, in whole pixels adding up to the bar', () => {
    expect(bandWidths([25, 25, 25, 15, 10], 200, 8)).toEqual([50, 50, 50, 30, 20]);
    expect(bandWidths([1, 1, 1], 100, 8)).toEqual([33, 34, 33]);
    expect(bandWidths([], 100, 8)).toEqual([]);
  });

  test('every band is at least the minimum wide; the rest share what is left', () => {
    expect(bandWidths([98, 1, 1], 100, 10)).toEqual([80, 10, 10]);
    expect(bandWidths([50, 50, 0], 200, 8)).toEqual([96, 96, 8]);
  });

  test('no weights, or too many bands for the minimum: equal widths', () => {
    expect(bandWidths([0, 0], 100, 8)).toEqual([50, 50]);
    expect(bandWidths([5, 1, 1, 1], 20, 8)).toEqual([5, 5, 5, 5]);
  });

  test('for any weights the widths fill the bar, keep the minimum and follow the weights', () => {
    const rnd = random(545);
    // Collected and checked once: 2000 runs of expect() calls are slow.
    const broken: string[] = [];
    for (let run = 0; run < 2000; run++) {
      const n = 1 + Math.floor(rnd() * 8);
      const weights = Array.from({ length: n }, () => (rnd() < 0.2 ? 0 : rnd() * 100));
      const total = 40 + Math.floor(rnd() * 200);
      const min = 8;
      const widths = bandWidths(weights, total, min);
      const fits = n * min <= total;
      const ok =
        sum(widths) === total &&
        widths.every(Number.isInteger) &&
        (!fits ||
          (widths.every((w) => w >= min - 1) &&
            // A heavier band is never narrower (beyond rounding).
            weights.every((wi, i) => weights.every((wj, j) => !(wi > wj) || widths[i] >= widths[j] - 1))));
      if (!ok) {
        broken.push(JSON.stringify({ weights, total, widths }));
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('edge labels (#545)', () => {
  const dBm = (v: number) => ({ text: String(v), suffix: ' dBm' });

  test('percent mode: each band start, and the bar end at 100%', () => {
    expect(edgeTexts(t(0, 25, 50, 75, 90), 'percent', dBm)).toEqual(['0%', '25%', '50%', '75%', '90%', '100%']);
    // The band from 100% up is open: no end label.
    expect(edgeTexts(t(0, 50, 100), 'percent', dBm)).toEqual(['0%', '50%', '100%']);
  });

  test('value mode: each band start; a unit they all share is written once, on the last', () => {
    expect(edgeTexts(t(-100, -41, -36, 0), 'value', dBm)).toEqual(['-100', '-41', '-36', '0 dBm']);
    expect(edgeTexts(t(-20), 'value', dBm)).toEqual(['-20 dBm']);
    expect(edgeTexts([], 'value', dBm)).toEqual([]);
  });

  test('value mode: a unit that scales is written on each; no unit, plain numbers', () => {
    const bps = (v: number) =>
      v >= 1e9
        ? { text: String(v / 1e9), suffix: ' Gb/s' }
        : v >= 1e6
          ? { text: String(v / 1e6), suffix: ' Mb/s' }
          : { text: String(v), suffix: ' b/s' };
    expect(edgeTexts(t(0, 1e6, 1e9), 'value', bps)).toEqual(['0 b/s', '1 Mb/s', '1 Gb/s']);
    expect(edgeTexts(t(0, 40), 'value', (v) => ({ text: String(v), suffix: '' }))).toEqual(['0', '40']);
  });

  // 7 px a character, like 12 px text.
  const measure = (text: string) => text.length * 7;
  const texts = ['0%', '25%', '50%', '75%', '90%', '100%'];
  const edges = [0, 50, 100, 150, 180, 200];

  test('a label starts at its edge, under the band it opens; the one at the bar end ends there', () => {
    const ticks = placeTicks(['0%', '50%', '100%'], [0, 100, 200], 200, measure, 6);
    expect(ticks).toEqual([
      { text: '0%', left: 0, width: 14 },
      { text: '50%', left: 100, width: 21 },
      { text: '100%', left: 172, width: 28 },
    ]);
    // The last band's start, moved in to fit.
    expect(placeTicks(['0', '-8 dBm'], [0, 150], 160, measure, 6)[1]).toEqual({ text: '-8 dBm', left: 118, width: 42 });
  });

  test('a label that would touch another is left out; the first and last always show', () => {
    const ticks = placeTicks(texts, edges, 200, measure, 6);
    expect(ticks.map((x) => x.text)).toEqual(['0%', '25%', '50%', '100%']);
    // A narrower bar leaves out more, still keeping both ends.
    const narrow = placeTicks(texts, [0, 25, 50, 75, 90, 100], 100, measure, 6);
    expect(narrow[0].text).toBe('0%');
    expect(narrow[narrow.length - 1].text).toBe('100%');
    expect(narrow.length).toBeLessThan(ticks.length);
  });

  test('a bar too short for both ends shows the first', () => {
    expect(placeTicks(['-100 dBm', '0 dBm'], [0, 20], 40, measure, 6).map((x) => x.text)).toEqual(['-100 dBm']);
  });

  test('for any bar, the labels shown are inside it and keep their gap', () => {
    const rnd = random(4545);
    const broken: string[] = [];
    for (let run = 0; run < 2000; run++) {
      const n = 1 + Math.floor(rnd() * 8);
      const barWidth = 40 + Math.floor(rnd() * 200);
      const widths = bandWidths(
        Array.from({ length: n }, () => rnd() * 100),
        barWidth,
        8
      );
      const e = widths.reduce((acc, w) => [...acc, acc[acc.length - 1] + w], [0]);
      const labels = e.map(() => 'x'.repeat(1 + Math.floor(rnd() * 8)));
      const ticks = placeTicks(labels, e, barWidth, measure, 6);
      const ok =
        ticks[0]?.text === labels[0] &&
        ticks.every(
          (a, i) =>
            a.left >= 0 &&
            a.left + a.width <= barWidth &&
            ticks.slice(i + 1).every((b) => a.left + a.width + 6 <= b.left || b.left + b.width + 6 <= a.left)
        );
      if (!ok) {
        broken.push(JSON.stringify({ labels, e, barWidth, ticks }));
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('mapBoxToPanel (#545)', () => {
  const view = { panelSize: { width: 1200, height: 800 }, zoomScale: 0, offset: { x: 0, y: 0 } };

  test('a map drawn at half size', () => {
    expect(mapBoxToPanel({ x1: 100, y1: 60, x2: 140, y2: 80 }, view, { width: 600, height: 400 })).toEqual({
      left: 50,
      top: 30,
      width: 20,
      height: 10,
    });
  });

  test('a map fitted to the panel height is centered across it', () => {
    // 600 x 600 in 600 x 400: drawn at 2/3, 100 px in from each side.
    const b = mapBoxToPanel(
      { x1: 0, y1: 0, x2: 60, y2: 30 },
      { ...view, panelSize: { width: 600, height: 600 } },
      { width: 600, height: 400 }
    );
    expect(b.left).toBeCloseTo(100);
    expect(b.top).toBeCloseTo(0);
    expect(b.width).toBeCloseTo(40);
    expect(b.height).toBeCloseTo(20);
  });

  test.each([
    ['a panel with no height left above a timeline bar', view, { width: 600, height: 0 }],
    ['a panel with no width', view, { width: 0, height: 400 }],
    ['a map saved with no size', { ...view, panelSize: { width: 0, height: 0 } }, { width: 600, height: 400 }],
  ])('%s draws the map nowhere: its boxes are empty and cover nothing', (_name, v, panel) => {
    expect(mapBoxToPanel({ x1: 100, y1: 60, x2: 140, y2: 80 }, v, panel)).toEqual({
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    });
  });

  test('the saved pan and zoom move and scale it as the map group is', () => {
    // Zoom 1: the viewBox is 1.2 times the designed size and the map is
    // centered in it, then panned.
    const b = mapBoxToPanel(
      { x1: 0, y1: 0, x2: 120, y2: 80 },
      { ...view, zoomScale: 1, offset: { x: 30, y: -10 } },
      {
        width: 600,
        height: 400,
      }
    );
    const s = 600 / 1440;
    expect(b.left).toBeCloseTo((120 + 30) * s);
    expect(b.top).toBeCloseTo((80 - 10) * s);
    expect(b.width).toBeCloseTo(120 * s);
    expect(b.height).toBeCloseTo(80 * s);
  });
});

describe('dockLegend (#545)', () => {
  const panel = { width: 600, height: 400 };
  const size = { width: 216, height: 60 };
  const dock = (args: Partial<Parameters<typeof dockLegend>[0]>) =>
    dockLegend({ panel, size, prefer: { x: 0, y: 0 }, nodes: [], margin: 4, bottomReserve: 0, ...args });

  test('nothing in the way: the corner nearest where the legend was placed', () => {
    expect(dock({})).toEqual({ dock: 'top-left', left: 4, top: 4, ...size });
    expect(dock({ prefer: { x: 570, y: 380 } })).toEqual({ dock: 'bottom-right', left: 380, top: 336, ...size });
    expect(dock({ prefer: { x: 546, y: 0 } }).dock).toBe('top-right');
    expect(dock({ prefer: { x: 0, y: 300 } }).dock).toBe('bottom-left');
  });

  test('a node in that corner: the nearest spot that covers no node', () => {
    const node = { left: 30, top: 20, width: 20, height: 10 };
    const d = dock({ nodes: [node] });
    expect(d.dock).toBe('left');
    expect(overlap(d, node)).toBe(false);
  });

  // Where the links turn (#722) is a preference, never a reason to cover a
  // node: the compact scale is what every link's color is read by.
  test('clear of the turns where a spot is, but never onto a node for it', () => {
    const node = { left: 30, top: 20, width: 20, height: 10 };
    // Only the top-left corner, over the node, covers no turn.
    const d = dock({ nodes: [node], clear: (box) => box.left === 4 && box.top === 4 });
    expect(overlap(d, node)).toBe(false);
    expect(d.dock).toBe('left');
    // Control: with spots clear of the node and the turns along the top, it
    // takes the nearest of those, not the nearer left edge over a turn.
    expect(dock({ nodes: [node], clear: (box) => box.top === 4 }).dock).toBe('top');
  });

  test('nodes along the top and the left: past them to a free spot', () => {
    const nodes = [
      { left: 30, top: 20, width: 20, height: 10 },
      { left: 290, top: 20, width: 20, height: 10 },
      { left: 550, top: 20, width: 20, height: 10 },
      { left: 30, top: 195, width: 20, height: 10 },
    ];
    const d = dock({ nodes });
    expect(d.dock).toBe('bottom-left');
    nodes.forEach((n) => expect(overlap(d, n)).toBe(false));
  });

  test('the other overlays: it keeps clear of them too, but nodes come first', () => {
    // The animation legend along the bottom-left.
    const anim = { left: 6, top: 352, width: 470, height: 44 };
    const d = dock({ prefer: { x: 0, y: 400 }, avoid: [anim] });
    expect(d.dock).toBe('left');
    expect(overlap(d, anim)).toBe(false);
    // A node in every other spot: it covers the animation legend rather
    // than a node.
    const nodes = [
      [30, 20],
      [290, 20],
      [550, 20],
      [30, 195],
      [550, 195],
      [290, 360],
      [550, 360],
    ].map(([left, top]) => ({ left, top, width: 20, height: 10 }));
    const d2 = dock({ prefer: { x: 0, y: 400 }, avoid: [anim], nodes });
    expect(d2.dock).toBe('bottom-left');
    nodes.forEach((n) => expect(overlap(d2, n)).toBe(false));
  });

  test('of the spots that cover nothing, one outside the map: a narrow panel leaves empty bands above and below it', () => {
    // A 400 x 900 panel drawing the map across its middle third.
    const tall = { width: 400, height: 900 };
    const map = { left: 0, top: 300, width: 400, height: 300 };
    // Placed left-middle: the left side covers the map, so the nearer of the
    // empty corners.
    const d = dock({ panel: tall, prefer: { x: 0, y: 450 }, map });
    expect(d.dock).toBe('bottom-left');
    expect(overlap(d, map)).toBe(false);
    // Without a map box it keeps to where the legend was placed.
    expect(dock({ panel: tall, prefer: { x: 0, y: 450 } }).dock).toBe('left');
    // Nodes still come first: a node in both empty corners on the left.
    const nodes = [
      { left: 20, top: 20, width: 20, height: 10 },
      { left: 20, top: 860, width: 20, height: 10 },
      { left: 300, top: 20, width: 20, height: 10 },
      { left: 300, top: 860, width: 20, height: 10 },
      { left: 150, top: 20, width: 20, height: 10 },
      { left: 150, top: 860, width: 20, height: 10 },
    ];
    expect(['left', 'right']).toContain(dock({ panel: tall, prefer: { x: 0, y: 450 }, map, nodes }).dock);
  });

  test('every spot covers a node: the one covering least', () => {
    // A big node in the middle reaches every spot; the corners cover least
    // of it, and the nearest corner wins.
    const big = { left: 100, top: 40, width: 400, height: 320 };
    const d = dock({ nodes: [big] });
    expect(d.dock).toBe('top-left');
    const edgeCover = dock({ nodes: [big, { left: 0, top: 0, width: 600, height: 30 }] });
    expect(['bottom-left', 'bottom-right']).toContain(edgeCover.dock);
  });

  test('the timeline bar: it docks above it', () => {
    const d = dock({ prefer: { x: 0, y: 400 }, bottomReserve: 48 });
    expect(d.dock).toBe('bottom-left');
    expect(d.top + d.height).toBe(400 - 48 - 4);
  });

  test('a legend bigger than the panel is cut to fit inside it', () => {
    const d = dock({ size: { width: 700, height: 900 } });
    expect(d).toEqual({ dock: 'top-left', left: 4, top: 4, width: 592, height: 392 });
    const tiny = dockLegend({
      panel: { width: 6, height: 5 },
      size,
      prefer: { x: 0, y: 0 },
      nodes: [],
      margin: 4,
      bottomReserve: 48,
    });
    expect(inside(tiny, { width: 6, height: 5 })).toBe(true);
  });

  test('for any panel, legend and nodes: inside the panel, and clear of the nodes when some spot is', () => {
    const rnd = random(545545);
    const broken: string[] = [];
    for (let run = 0; run < 2000; run++) {
      const p = { width: 50 + Math.floor(rnd() * 700), height: 50 + Math.floor(rnd() * 600) };
      const s = { width: 20 + Math.floor(rnd() * 300), height: 20 + Math.floor(rnd() * 300) };
      const reserve = rnd() < 0.3 ? 48 : 0;
      const nodes = Array.from({ length: Math.floor(rnd() * 12) }, () => ({
        left: rnd() * p.width,
        top: rnd() * p.height,
        width: 10 + rnd() * 60,
        height: 8 + rnd() * 30,
      }));
      const args = {
        panel: p,
        size: s,
        prefer: { x: rnd() * p.width, y: rnd() * p.height },
        nodes,
        margin: 4,
        bottomReserve: reserve,
      };
      const d = dockLegend(args);
      // Every spot it could take, with the same box size.
      const spots = [0, 0.5, 1].flatMap((fx) =>
        [0, 0.5, 1].map((fy) => {
          const W = p.width;
          const H = p.height - reserve;
          const m = Math.min(4, Math.floor(W / 2), Math.floor(H / 2));
          return {
            left: Math.round(m + fx * (W - 2 * m - d.width)),
            top: Math.round(m + fy * (H - 2 * m - d.height)),
            width: d.width,
            height: d.height,
          };
        })
      );
      const free = (b: Box) => nodes.every((n) => !overlap(b, n));
      if (!inside(d, p) || (spots.some((b, i) => i !== 4 && free(b)) && !free(d))) {
        broken.push(JSON.stringify({ args, d }));
      }
    }
    expect(broken).toEqual([]);
  });
});

// A stack of blocks scrolls, so where every spot at its full height covers
// another overlay it can end above the ones under it instead, as the full
// legend's stack is fitted (fitLegendStack).
describe('dockLegend with a stack that can be cut short (#545)', () => {
  const panel = { width: 600, height: 400 };
  // Taller than the panel, so every spot runs from top to bottom.
  const tall = { width: 216, height: 900 };
  // Most of the panel wide, along the bottom: no full-height spot is clear.
  const anim = { left: 6, top: 331, width: 470, height: 44 };
  const dock = (args: Partial<Parameters<typeof dockLegend>[0]>) =>
    dockLegend({ panel, size: tall, prefer: { x: 0, y: 0 }, nodes: [], margin: 4, bottomReserve: 0, ...args });

  test('covering an overlay at every spot: it ends its margin above the overlays under it', () => {
    const d = dock({ avoid: [anim], minHeight: 60 });
    expect(d).toEqual({ dock: 'top-left', left: 4, top: 4, width: 216, height: 331 - 4 - 4 });
    // The lowest of two under it does not count: the first one it meets.
    const status = { left: 100, top: 200, width: 100, height: 40 };
    expect(dock({ avoid: [anim, status], minHeight: 60 })).toEqual({
      dock: 'top-left',
      left: 4,
      top: 4,
      width: 216,
      height: 200 - 4 - 4,
    });
  });

  test('where the room above them is less than its first block, that spot is not cut', () => {
    // Under the whole top band but the right side: only the right edge's
    // spots have room for the first block above the overlays.
    const low = { left: 0, top: 50, width: 380, height: 20 };
    const d = dock({ avoid: [low, anim], minHeight: 60 });
    expect(d.dock).toBe('top-right');
    expect(d.height).toBe(331 - 4 - 4);
    // No room anywhere: the full-height spot that covers least of them.
    const band = { left: 0, top: 50, width: 600, height: 20 };
    const full = dock({ avoid: [band], minHeight: 60 });
    expect(full.height).toBe(392);
  });

  test('control: nodes still come first: a cut spot over a node loses to a full one over none', () => {
    // A node on the left, under the left spot's cut too (it ends above the
    // overlay at the bottom left); an overlay along the top right with no
    // room above it for the first block, so the spots over it are never cut.
    const node = { left: 30, top: 300, width: 20, height: 10 };
    const high = { left: 380, top: 30, width: 216, height: 20 };
    const low = { left: 6, top: 331, width: 200, height: 44 };
    const d = dock({ avoid: [high, low], nodes: [node], minHeight: 60 });
    expect(d.height).toBe(392);
    expect(overlap(d, node)).toBe(false);
  });

  test('control: a stack with a spot clear of every overlay at its full height keeps its height', () => {
    const narrowAnim = { left: 6, top: 331, width: 200, height: 44 };
    const d = dock({ avoid: [narrowAnim], minHeight: 60 });
    expect(d.height).toBe(392);
    expect(overlap(d, narrowAnim)).toBe(false);
  });

  test('control: a lone block (no first block to keep) is never cut', () => {
    const d = dock({ size: { width: 216, height: 392 }, avoid: [anim] });
    expect(d.height).toBe(392);
  });

  test('for any panel, stack and overlays: inside the panel, never shorter than its first block, and cut only clear of all of them', () => {
    const rnd = random(545546);
    const broken: string[] = [];
    let cut = 0;
    for (let run = 0; run < 2000; run++) {
      const p = { width: 50 + Math.floor(rnd() * 700), height: 50 + Math.floor(rnd() * 600) };
      const s = { width: 20 + Math.floor(rnd() * 300), height: 20 + Math.floor(rnd() * 900) };
      const minHeight = 10 + Math.floor(rnd() * 80);
      const reserve = rnd() < 0.3 ? 48 : 0;
      const box = () => ({
        left: rnd() * p.width,
        top: rnd() * p.height,
        width: 10 + rnd() * p.width,
        height: 8 + rnd() * 80,
      });
      const avoid = Array.from({ length: Math.floor(rnd() * 4) }, box);
      const nodes = Array.from({ length: Math.floor(rnd() * 6) }, box);
      const args = {
        panel: p,
        size: s,
        prefer: { x: rnd() * p.width, y: rnd() * p.height },
        nodes,
        avoid,
        margin: 4,
        bottomReserve: reserve,
        minHeight,
      };
      const d = dockLegend(args);
      const fullHeight = dockLegend({ ...args, minHeight: undefined }).height;
      const ok =
        inside(d, p) &&
        d.height <= fullHeight &&
        (d.height === fullHeight ||
          (d.height >= Math.min(minHeight, fullHeight) && avoid.every((o) => !overlap(d, o))));
      if (!ok) {
        broken.push(JSON.stringify({ args, d, fullHeight }));
      }
      cut += d.height < fullHeight ? 1 : 0;
    }
    expect(broken).toEqual([]);
    // Not vacuous: some of them were cut.
    expect(cut).toBeGreaterThan(50);
  });
});

describe('what the compact legend docks among (#545)', () => {
  // A 600 x 400 panel, its children laid out where a browser would put them:
  // each box follows the element's inline left, top and translate.
  const W = 600;
  const H = 400;
  const settings = {
    scale: { position: { x: 1, y: 1 } },
    statusLegend: { position: { x: 80, y: 2 } },
  } as unknown as WeathermapSettings;
  const translate = (el: HTMLElement) => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
  };
  const rect = ({ left, top, width, height }: Box) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
  let panelEl: HTMLElement;
  let restore: () => void;
  const child = (testId?: string) => {
    const el = document.createElement('div');
    if (testId) {
      el.setAttribute('data-testid', testId);
    }
    panelEl.append(el);
    return el;
  };
  beforeEach(() => {
    panelEl = document.createElement('div');
    document.body.append(panelEl);
    const spy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const t = translate(this);
      const at = (b: Box) => rect({ ...b, left: b.left + t.x, top: b.top + t.y });
      switch (this.getAttribute('data-testid') ?? this.className) {
        case 'color-scale':
          return at({ left: 4, top: 4, width: 200, height: 60 });
        case 'animation-legend':
          return at({ left: 6, top: Number(this.dataset.top ?? H - 4 - 44), width: 470, height: 44 });
        case 'status-legend':
          // Laid out where it was last put, if it was moved.
          return at({
            left: this.style.left ? parseFloat(this.style.left) : 480,
            top: 8,
            width: 110,
            height: Number(this.dataset.height ?? 40),
          });
        case 'weathermap-data-notice':
          // Centered (at the top, or where a test says), or beside the
          // scale's title (#668), where a narrower max-width wraps it.
          return at({
            left: this.style.left ? parseFloat(this.style.left) : Number(this.dataset.left ?? 200),
            top: Number(this.dataset.top ?? 8),
            width: this.style.maxWidth ? Math.min(200, parseFloat(this.style.maxWidth)) : 200,
            height: 40,
          });
        case 'timestamp':
          return at({ left: W - 230, top: Number(this.dataset.top ?? H - 26), width: 230, height: 26 });
        case 'weathermap-timeline':
          return at({ left: 0, top: Number(this.dataset.top ?? H), width: W, height: 40 });
      }
      return this === panelEl
        ? rect({ left: 0, top: 0, width: W, height: H })
        : rect({ left: 0, top: 0, width: 0, height: 0 });
    });
    restore = () => spy.mockRestore();
  });
  afterEach(() => {
    restore();
    panelEl.remove();
  });

  test('the overlays where nothing placed here moved them, the notice centered', () => {
    child('color-scale');
    const anim = child('animation-legend');
    const status = child('status-legend');
    const notice = child('weathermap-data-notice');
    const ts = child();
    ts.className = 'timestamp';
    ts.style.padding = '5px 10px';
    // Each moved: the animation legend and the timestamp by a translate
    // (#711, #544), the status legend to a left of its own (#620), the
    // notice beside the title (#668).
    anim.style.transform = 'translate(0px, -50px)';
    ts.style.transform = 'translate(-300px, 0px)';
    status.style.left = '300px';
    notice.style.left = '220px';
    notice.style.maxWidth = '120px';
    const spots = measureLegends(panelEl, settings, { statusLegend: { left: 300 } }, 4, ts, undefined, true);
    expect(spots.compactAround).toEqual({
      room: { width: W, height: H },
      gap: 4,
      legends: {
        statusLegend: { left: 480, top: 8, width: 110, height: 40 },
        animationLegend: { left: 6, top: H - 4 - 44, width: 470, height: 44 },
        timestamp: { left: W - 230 + 10, top: H - 26 + 5, width: 210, height: 16 },
        notice: { left: 200, top: 8, width: 200, height: 40 },
      },
    });
    // Each put back as it was.
    expect([anim.style.transform, ts.style.transform, notice.style.left, notice.style.maxWidth]).toEqual([
      'translate(0px, -50px)',
      'translate(-300px, 0px)',
      '220px',
      '120px',
    ]);
  });

  // Measured after every render: what the legend docks among is set again
  // when any one of them is somewhere else, though nothing moved anything:
  // the animation legend high up, clear of everything, before and after.
  test.each([
    [
      'the animation legend',
      'animation-legend',
      'top',
      '120',
      (a: CompactAround) => a.legends.animationLegend?.top,
      120,
    ],
    ['the status legend', 'status-legend', 'height', '90', (a: CompactAround) => a.legends.statusLegend?.height, 90],
    ['the timestamp', 'timestamp', 'top', '300', (a: CompactAround) => a.legends.timestamp?.top, 305],
    ['the notice', 'weathermap-data-notice', 'top', '50', (a: CompactAround) => a.legends.notice?.top, 50],
    ['the timeline bar', 'weathermap-timeline', 'top', '340', (a: CompactAround) => a.room.height, 340],
  ])('set again when only %s is somewhere else', (_, id, key, value, read, expected) => {
    child('weathermap-timeline');
    child('color-scale');
    child('animation-legend').dataset.top = '100';
    child('status-legend');
    child('weathermap-data-notice');
    const ts = child();
    ts.className = 'timestamp';
    ts.style.padding = '5px 10px';
    const el = id === 'timestamp' ? ts : panelEl.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const { result, rerender } = renderHook(() =>
      useLegendSpots({ current: panelEl }, settings, 4, { current: ts }, undefined, true)
    );
    const before = result.current;
    expect([before.animationLegend, before.timestamp, before.statusLegend]).toEqual([undefined, undefined, undefined]);
    el.dataset[key] = value;
    rerender();
    expect(read(result.current.compactAround!)).toBe(expected);
    expect(read(before.compactAround!)).not.toBe(expected);
    expect([result.current.animationLegend, result.current.timestamp]).toEqual([undefined, undefined]);
  });

  test('set again when only the gap between them is another', () => {
    child('color-scale');
    child('animation-legend').dataset.top = '100';
    const ts = child();
    ts.className = 'timestamp';
    const { result, rerender } = renderHook(
      ({ gap }) => useLegendSpots({ current: panelEl }, settings, gap, { current: ts }, undefined, true),
      { initialProps: { gap: 4 } }
    );
    expect(result.current.compactAround?.gap).toBe(4);
    rerender({ gap: 8 });
    expect(result.current.compactAround?.gap).toBe(8);
  });

  test('control: with the full legend, none', () => {
    child('color-scale');
    child('animation-legend');
    expect(measureLegends(panelEl, settings, {}, 4, null).compactAround).toBeUndefined();
  });
});

describe('where the other overlays go round the compact legend (#545)', () => {
  // The r9-cycle tile at 599 x 450, as Chromium lays it out: a 581 x 392
  // panel, the status legend saved at 70% across and down, the animation
  // legend's home at the bottom left, under the timestamp's text.
  const TILE: CompactAround = {
    room: { width: 581, height: 392 },
    gap: 4,
    legends: {
      statusLegend: { left: 406.7, top: 274.4, width: 93, height: 68 },
      animationLegend: { left: 5.8, top: 338.1, width: 487, height: 50 },
      timestamp: { left: 458, top: 368, width: 113, height: 19 },
    },
  };
  const area = (a: Box, b: Box) =>
    Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  const dock = (minHeight?: number) =>
    dockLegend({
      panel: TILE.room,
      size: { width: 216, height: 252 },
      // Where the user placed it: 80% across, 60% down.
      prefer: { x: 464.8, y: 235.2 },
      nodes: [],
      avoid: (box) => overlaysAround(TILE, box),
      margin: 4,
      bottomReserve: 0,
      minHeight,
    });

  test('a legend top-left leaves the animation legend no spot clear of everything: off the timestamp, it lands on the status legend', () => {
    const { boxes, clash } = overlaysAround(TILE, { left: 4, top: 4, width: 216, height: 252 });
    const anim = { ...TILE.legends.animationLegend!, top: 368 - 4 - 50 };
    expect(boxes).toEqual([TILE.legends.statusLegend, anim, TILE.legends.timestamp]);
    expect(clash).toBeCloseTo(area(anim, TILE.legends.statusLegend!));
    expect(clash).toBeGreaterThan(0);
  });

  test('a legend at the left edge leaves it the top of the panel: nothing over anything', () => {
    const legend = { left: 4, top: 70, width: 216, height: 252 };
    const { boxes, clash } = overlaysAround(TILE, legend);
    expect(clash).toBe(0);
    boxes.forEach((box) => expect(area(box, legend)).toBe(0));
    // The animation legend moved off the timestamp and clear of the rest.
    expect(boxes[1].top).toBeLessThan(TILE.legends.animationLegend!.top);
  });

  test.each([
    ['a stack', 60],
    ['a lone block', undefined],
  ])('%s docks where the others keep clear of it and of each other', (_, minHeight) => {
    const d = dock(minHeight);
    const { boxes, clash } = overlaysAround(TILE, d);
    expect(clash).toBe(0);
    boxes.forEach((box) => expect(area(box, d)).toBe(0));
    expect(d.height).toBe(252);
  });

  // A 600 x 400 panel: the animation legend's home runs under the
  // timestamp's text; off it, it would land on the notice.
  test.each([
    [
      'above the notice, when off the timestamp it would land on it',
      { left: 380, top: 300, width: 200, height: 40 },
      300 - 4 - 44,
    ],
    ['above the notice over the timestamp', { left: 380, top: 372, width: 200, height: 40 }, 372 - 4 - 44],
  ])('the animation legend goes off the timestamp and never onto the notice: %s', (_, notice, top) => {
    const around: CompactAround = {
      room: { width: 600, height: 400 },
      gap: 4,
      legends: {
        animationLegend: { left: 6, top: 352, width: 470, height: 44 },
        timestamp: { left: 380, top: 379, width: 210, height: 16 },
        notice,
      },
    };
    // A legend out of the way: top-left, small.
    const { boxes } = overlaysAround(around, { left: 4, top: 4, width: 100, height: 40 });
    expect(boxes[0]).toEqual({ left: 6, top, width: 470, height: 44 });
    expect(area(boxes[0], notice)).toBe(0);
    // The timestamp is where it ends up too: moved off the notice where the
    // notice is over it. And the notice, which nothing moves.
    expect(area(boxes[1], notice)).toBe(0);
    expect(boxes[2]).toEqual(notice);
  });

  test('a legend over the status legend: it moves off the legend, and onto the notice beside it is a clash', () => {
    const around: CompactAround = {
      room: { width: 600, height: 400 },
      gap: 4,
      legends: {
        statusLegend: { left: 4, top: 4, width: 90, height: 60 },
        notice: { left: 120, top: 4, width: 200, height: 40 },
      },
    };
    const { boxes, clash, homes } = overlaysAround(around, { left: 4, top: 4, width: 60, height: 100 });
    // Moved beside the legend, the nearest way off it, where the notice is.
    expect(boxes[0]).toEqual({ left: 68, top: 4, width: 90, height: 60 });
    expect(clash).toBe(area(boxes[0], around.legends.notice!));
    expect(clash).toBeGreaterThan(0);
    expect(homes).toEqual([around.legends.statusLegend, around.legends.notice]);
  });

  test('control: given as a list, the overlays are where they are, with nothing over each other', () => {
    const boxes = [TILE.legends.statusLegend!];
    const d = dockLegend({
      panel: TILE.room,
      size: { width: 216, height: 252 },
      prefer: { x: 464.8, y: 235.2 },
      nodes: [],
      avoid: boxes,
      margin: 4,
      bottomReserve: 0,
    });
    expect(area(d, TILE.legends.statusLegend!)).toBe(0);
  });
});

describe('the nodes the compact legend pushes the other overlays onto (#545)', () => {
  // A 600 x 400 panel with the animation legend along the bottom-left. A
  // 216 x 60 legend docked along the bottom (from 336 down) pushes it up,
  // to 4 px above it: 288 to 332.
  const around: CompactAround = {
    room: { width: 600, height: 400 },
    gap: 4,
    legends: { animationLegend: { left: 6, top: 352, width: 470, height: 44 } },
  };
  const size = { width: 216, height: 60 };
  const area = (a: Box, b: Box) =>
    Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  const dock = (nodes: Box[], prefer = { x: 0, y: 0 }) =>
    dockLegend({
      panel: around.room,
      size,
      prefer,
      nodes,
      avoid: (box) => overlaysAround(around, box),
      margin: 4,
      bottomReserve: 0,
    });
  const node = (left: number, top: number, width = 10, height = 10) => ({ left, top, width, height });
  // A 10 x 10 node in each spot along the top and at both sides.
  const topsAndSides = [node(100, 20), node(250, 20), node(500, 20), node(100, 190), node(500, 190)];
  // Where the animation legend goes off a legend along the bottom: 800 px².
  const abovePushed = node(100, 300, 40, 20);

  test('a spot that pushes an overlay onto a node loses to one that covers less of a node itself', () => {
    const pushed = overlaysAround(around, { left: 380, top: 336, ...size }).boxes[0];
    expect(area(pushed, abovePushed)).toBe(800);
    // Placed bottom-right: along the bottom it covers no node itself, but
    // pushes the animation legend onto one. At the right, 100 px² of one.
    const d = dock([...topsAndSides, abovePushed], { x: 570, y: 380 });
    expect(d.dock).toBe('right');
    const { boxes } = overlaysAround(around, d);
    expect(area(boxes[0], abovePushed)).toBe(0);
  });

  test('control: an overlay over a node with no legend in the way is charged to no spot', () => {
    // Under the animation legend where it is: every spot that leaves it
    // there would be charged for it, and one along the bottom, which pushes
    // it off, would win.
    const underIt = node(300, 360, 20, 20);
    expect(dock([underIt]).dock).toBe('top-left');
  });

  test('control: an overlay the others move onto a node with no legend in the way is charged to no spot', () => {
    // The timestamp's text over the animation legend's right end: with no
    // legend, the animation legend goes up off it, to 331, onto a node its
    // home is clear of. Measured from its home, every spot that leaves it
    // there would be charged for that node, and one along the bottom, which
    // pushes it further up and off the node, would win.
    const withTimestamp: CompactAround = {
      ...around,
      legends: { ...around.legends, timestamp: { left: 380, top: 379, width: 210, height: 16 } },
    };
    const nodes = [node(300, 333)];
    expect(area(overlaysAround(withTimestamp).boxes[0], nodes[0])).toBe(100);
    const d = dockLegend({
      panel: withTimestamp.room,
      size,
      prefer: { x: 0, y: 0 },
      nodes,
      avoid: (box) => overlaysAround(withTimestamp, box),
      margin: 4,
      bottomReserve: 0,
    });
    expect(d.dock).toBe('top-left');
  });

  test('control: pushing an overlay off a node earns a spot nothing', () => {
    // Under the animation legend, and under none of the bottom corners: one
    // there pushes it off the node, but that is no better than a spot that
    // covers nothing at all.
    const underIt = node(300, 360, 20, 20);
    const d = dock([underIt], { x: 0, y: 380 });
    expect(d.dock).toBe('left');
  });

  test('control: pushing an overlay onto empty map costs nothing', () => {
    // A node in every spot but the bottom-right, which pushes the animation
    // legend up onto no node.
    const d = dock([...topsAndSides, node(100, 340), node(300, 340)]);
    expect(d.dock).toBe('bottom-right');
    expect(overlaysAround(around, d).boxes[0].top).toBe(336 - 4 - 44);
  });

  test("control: a spot that clears a clash at the others' homes wins, though it covers one of those homes", () => {
    // The status legend saved under the notice's left end. A legend
    // top-left moves it down, clear of both; anywhere else it stays under
    // the notice.
    const crowded: CompactAround = {
      room: { width: 600, height: 400 },
      gap: 4,
      legends: {
        statusLegend: { left: 4, top: 4, width: 90, height: 60 },
        notice: { left: 60, top: 4, width: 200, height: 40 },
      },
    };
    const d = dockLegend({
      panel: crowded.room,
      size: { width: 50, height: 40 },
      // Where it was placed: bottom-right, so only the clash keeps it from there.
      prefer: { x: 600, y: 400 },
      nodes: [],
      avoid: (box) => overlaysAround(crowded, box),
      margin: 4,
      bottomReserve: 0,
    });
    expect(d.dock).toBe('top-left');
    const { boxes, clash } = overlaysAround(crowded, d);
    expect(clash).toBe(0);
    boxes.forEach((box) => expect(area(box, d)).toBe(0));
  });

  test('control: the status legend the others move onto a node with no legend in the way is charged to no spot', () => {
    // The status legend saved over the timestamp's text: with no legend it goes
    // up off it, to 325, onto a node its home is clear of.
    const around: CompactAround = {
      room: { width: 600, height: 400 },
      gap: 4,
      legends: {
        statusLegend: { left: 400, top: 340, width: 120, height: 50 },
        timestamp: { left: 380, top: 379, width: 210, height: 16 },
      },
    };
    const nodes = [{ left: 450, top: 333, width: 10, height: 6 }];
    expect(overlaysAround(around).boxes[0].top).toBe(325);
    const d = dockLegend({
      panel: around.room,
      size: { width: 216, height: 60 },
      prefer: { x: 0, y: 0 },
      nodes,
      avoid: (box) => overlaysAround(around, box),
      margin: 4,
      bottomReserve: 0,
    });
    expect(d.dock).toBe('top-left');
  });
});
