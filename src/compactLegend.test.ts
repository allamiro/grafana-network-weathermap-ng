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
import { Box, measureLegendObstacles } from './bottomOverlays';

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

describe('measureLegendObstacles (#545)', () => {
  // Gives an element the layout a browser would, from the panel's corner.
  const laidOut = (el: HTMLElement, parent: HTMLElement, b: Box) =>
    Object.defineProperties(el, {
      offsetLeft: { value: b.left },
      offsetTop: { value: b.top },
      offsetWidth: { value: b.width },
      offsetHeight: { value: b.height },
      offsetParent: { value: parent },
    });
  test('the overlays where they are laid out, their shift ignored, and the data notice where it shows', () => {
    const panelEl = document.createElement('div');
    const child = (testId?: string) => {
      const el = document.createElement('div');
      if (testId) {
        el.setAttribute('data-testid', testId);
      }
      panelEl.append(el);
      return el;
    };
    const anim = child('animation-legend');
    const status = child('status-legend');
    const notice = child('weathermap-data-notice');
    const ts = child();
    document.body.append(panelEl);
    try {
      // Moved up by #544: where it docks must not follow that.
      anim.style.transform = 'translate(0px, -50px)';
      laidOut(anim, panelEl, { left: 6, top: 352, width: 470, height: 44 });
      laidOut(status, panelEl, { left: 480, top: 8, width: 110, height: 40 });
      laidOut(ts, panelEl, { left: 370, top: 374, width: 230, height: 26 });
      // The notice is centered by a translateX(-50%) of its own, which a
      // browser resolves to a matrix: count it, as #544 does.
      laidOut(notice, panelEl, { left: 300, top: 8, width: 200, height: 40 });
      notice.style.transform = 'matrix(1, 0, 0, 1, -100, 0)';
      expect(measureLegendObstacles(panelEl, ts)).toEqual([
        { left: 6, top: 352, width: 470, height: 44 },
        { left: 480, top: 8, width: 110, height: 40 },
        { left: 370, top: 374, width: 230, height: 26 },
        { left: 200, top: 8, width: 200, height: 40 },
      ]);
    } finally {
      panelEl.remove();
    }
  });

  test('without a layout (jsdom), none', () => {
    const panelEl = document.createElement('div');
    panelEl.innerHTML = '<div data-testid="animation-legend"></div><div data-testid="weathermap-data-notice"></div>';
    expect(measureLegendObstacles(panelEl, null)).toEqual([]);
  });
});
