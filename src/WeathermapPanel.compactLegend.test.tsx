// The compact color-scale legend on narrow panels (#545).
//
// The legend has a fixed pixel size while the map scales down with the
// panel, so on a narrow panel it covered much of the map. Below 700 px, on a
// map drawn narrower than it was designed (settings.panel.panelSize), each
// legend block becomes one horizontal bar with its band edges labelled under
// it, docked at an edge or corner of the panel where it covers no node.
//
// Two kinds of test:
// - panels the compact legend does not apply to (wide panels, maps shown at
//   or wider than their designed width) render exactly as before: the
//   snapshots in __snapshots__/WeathermapPanel.compactLegend.test.tsx.snap
//   were recorded on the base branch, before the change. Don't re-record
//   them for a change to this feature; a failure means a map that was fine
//   now renders differently.
// - narrow panels with a shrunk map: the compact bar, its bands and range
//   text, profile blocks, docking clear of the nodes, inside the panel.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Threshold, Weathermap } from './types';
import { getData, getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { emotionStyle, normalizeRender } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const panelProps = (wm: Weathermap, width: number, height: number) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const renderPanel = (wm: Weathermap, width: number, height: number) =>
  render(<WeathermapPanel {...panelProps(wm, width, height)} />);

const COLORS = ['#73BF69', '#FADE2A', '#FF9830', '#F2495C', '#C4162A'];

// The testData map (two nodes and a link, designed 600 x 600) with a
// five-band legend in its default place, the top-left corner.
const mapFrom = (build: typeof getData, ...edits: Array<(wm: Weathermap) => void>) => {
  const wm = handleVersionedStateUpdates(build(theme), theme);
  wm.scale = [0, 25, 50, 75, 90].map((percent, i) => ({ percent, color: COLORS[i] }));
  wm.settings.panel.showTimestamp = true;
  edits.forEach((edit) => edit(wm));
  return wm;
};
const baseMap = (...edits: Array<(wm: Weathermap) => void>) => mapFrom(getData, ...edits);
const designedAt = (width: number, height: number) => (wm: Weathermap) => {
  wm.settings.panel.panelSize = { width, height };
};
const nodesAt =
  (...positions: Array<[number, number]>) =>
  (wm: Weathermap) => {
    positions.forEach((p, i) => (wm.nodes[i].position = p));
  };
const legendAt = (x: number, y: number) => (wm: Weathermap) => {
  wm.settings.scale.position = { x, y };
};
const valueScale = (unit: string | undefined, thresholds: Threshold[]) => (wm: Weathermap) => {
  wm.settings.colorScaleMode = 'value';
  wm.settings.scale.scaleUnit = unit;
  wm.scale = thresholds;
};
const signed = (wm: Weathermap) => {
  wm.settings.link.signedValues = true;
};
const withAnimation = (wm: Weathermap) => {
  wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
};

const P = { purple: '#9900ff', orange: '#ff9900', red: '#ff0000', green: '#00ff00' };
// Saved out of order on purpose: a signed scale reads low to high.
const opticalThresholds = (): Threshold[] => [
  { percent: 0, color: P.purple },
  { percent: -41, color: P.orange },
  { percent: -100, color: P.red },
  { percent: -36, color: P.green },
];
// The two-link testData map with a link on each of `profiles` (link 0 on the
// first, link 1 on the second, extra links between the same nodes for the
// rest), so each profile's legend block shows.
const profileMap = (profiles: Array<{ id: string; name: string }>, ...edits: Array<(wm: Weathermap) => void>) =>
  mapFrom(
    getData2,
    (wm) => {
      (wm as unknown as Record<string, unknown>).scaleProfiles = profiles.map((p) => ({
        mode: 'value',
        unit: 'dBm',
        signedValues: true,
        thresholds: opticalThresholds(),
        ...p,
      }));
      profiles.forEach((p, i) => {
        if (!wm.links[i]) {
          wm.links.push(structuredClone(wm.links[0]));
        }
        wm.links[i].id = `profile-link-${i}`;
        (wm.links[i] as unknown as Record<string, unknown>).scaleProfile = p.id;
      });
    },
    ...edits
  );
const RX = { id: 'rx', name: 'Optical Rx' };
const PON = { id: 'pon', name: 'PON B+' };

type Box = { left: number; top: number; width: number; height: number };
const px = (v: string) => parseFloat(v);
// Where a compact legend (or its stack of blocks) sits, from its inline
// geometry, in panel pixels.
const boxOf = (el: HTMLElement): Box => ({
  left: px(el.style.left),
  top: px(el.style.top),
  width: px(el.style.width),
  height: px(el.style.height),
});
const overlap = (a: Box, b: Box) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
  Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);
const inside = (b: Box, panel: { width: number; height: number }) =>
  b.left >= 0 && b.top >= 0 && b.left + b.width <= panel.width && b.top + b.height <= panel.height;

// What each legend block shows: its title, its bands (color, width and the
// range they cover, as hover and screen-reader text) and its edge labels.
const legendBlocks = (container: Element) =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-testid="color-scale"]')).map((block) => ({
    title: block.firstElementChild!.textContent,
    bands: Array.from(block.querySelectorAll<HTMLElement>('[data-testid="scale-band"]')).map((el) => ({
      color: emotionStyle(el).background,
      width: px(el.style.width),
      range: el.getAttribute('title'),
    })),
    ticks: Array.from(block.querySelectorAll<HTMLElement>('[data-testid="scale-tick"]')).map((el) => el.textContent),
    fullRows: block.querySelectorAll('[data-testid="scale-item"]').length,
  }));

// The compact legend's outer box: the stack when profiles are in use, else
// the lone block.
const compactLegendEl = (container: Element) =>
  container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]') ??
  container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;

const panelSnapshot = (container: HTMLElement) => normalizeRender(container.firstElementChild!);

let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});
const inEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};

describe('panels the compact legend does not apply to render exactly as before (#545)', () => {
  const cases: Array<[string, () => Weathermap, number, number]> = [
    ['a wide panel shrinking the map keeps the full legend', () => baseMap(designedAt(1250, 870)), 1200, 700],
    ['exactly 700 px wide, map shrunk: still the full legend', () => baseMap(designedAt(1250, 870)), 700, 480],
    ['a narrow panel at the designed size', () => baseMap(), 600, 600],
    ['a narrow panel at the designed width, shorter than designed', () => baseMap(), 600, 400],
    ['a narrow panel wider than the map was designed', () => baseMap(designedAt(500, 500)), 560, 400],
    ['scale profiles, at the designed width', () => profileMap([RX, PON]), 600, 400],
    [
      'value mode with signed values, at the designed width',
      () => baseMap(valueScale('dBm', opticalThresholds()), signed),
      600,
      400,
    ],
    [
      'the legend placed bottom-right with animation on, on a wide panel',
      () => baseMap(designedAt(1250, 870), legendAt(91, 76), withAnimation),
      1728,
      780,
    ],
  ];

  test.each(cases)('%s', (_, map, width, height) => {
    const { container } = renderPanel(map(), width, height);
    expect(panelSnapshot(container)).toMatchSnapshot();
    expect(container.querySelector('[data-testid="scale-band"]')).toBeNull();
  });

  test('edit mode, a wide preview shrinking the map', () => {
    inEditMode();
    const { container } = renderPanel(baseMap(designedAt(1250, 870)), 900, 600);
    expect(panelSnapshot(container)).toMatchSnapshot();
    expect(container.querySelector('[data-testid="scale-band"]')).toBeNull();
  });
});

describe('when the legend turns compact (#545)', () => {
  // Compact only below 700 px AND narrower than the map was designed, so the
  // map is drawn shrunk. A map shown at its designed width keeps its legend.
  test.each([
    [699, 1250, true],
    [400, 1250, true],
    [599, 600, true],
    [700, 1250, false],
    [1200, 1250, false],
    [600, 600, false],
    [650, 600, false],
  ])('a %i px panel with a map designed %i px wide: compact %s', (width, designed, compact) => {
    const { container } = renderPanel(baseMap(designedAt(designed, 600)), width, 400);
    const [block, ...more] = legendBlocks(container);
    expect(more).toHaveLength(0);
    expect(block.bands).toHaveLength(compact ? 5 : 0);
    expect(block.fullRows).toBe(compact ? 0 : 5);
  });

  test('edit mode follows the same rule', () => {
    inEditMode();
    const { container } = renderPanel(baseMap(designedAt(1250, 870)), 640, 400);
    expect(legendBlocks(container)[0].bands).toHaveLength(5);
  });
});

describe('the compact bar (#545)', () => {
  const compactPanel = (...edits: Array<(wm: Weathermap) => void>) =>
    renderPanel(baseMap(designedAt(1250, 870), ...edits), 600, 420);

  test('percent mode: one bar, bands sized by their share of 0-100%, band edges labelled', () => {
    const { container } = compactPanel();
    const [block] = legendBlocks(container);
    expect(block.title).toBe('Traffic Load');
    expect(block.bands.map((b) => b.color)).toEqual(COLORS);
    // The same range text as the full legend's rows, on hover and for screen
    // readers.
    expect(block.bands.map((b) => b.range)).toEqual(['0% - 25%', '25% - 50%', '50% - 75%', '75% - 90%', '90% - 100%']);
    expect(block.ticks).toEqual(['0%', '25%', '50%', '75%', '90%', '100%']);
    const widths = block.bands.map((b) => b.width);
    const total = widths.reduce((a, b) => a + b, 0);
    [0.25, 0.25, 0.25, 0.15, 0.1].forEach((share, i) =>
      expect(Math.abs(widths[i] - share * total)).toBeLessThanOrEqual(1)
    );
    // The bar fills the block, inside its padding.
    const el = compactLegendEl(container);
    expect(total).toBeLessThan(px(el.style.width));
    expect(total).toBeGreaterThan(px(el.style.width) * 0.8);
  });

  test('percent mode with a band from 100%: the last band is open-ended', () => {
    const { container } = compactPanel((wm) => {
      wm.scale = [
        { percent: 0, color: '#111111' },
        { percent: 50, color: '#222222' },
        { percent: 100, color: '#333333' },
      ];
    });
    const [block] = legendBlocks(container);
    expect(block.bands.map((b) => b.range)).toEqual(['0% - 50%', '50% - 100%', '100%+']);
    expect(block.ticks).toEqual(['0%', '50%', '100%']);
    expect(block.bands[2].width).toBeGreaterThan(0);
  });

  test('value mode: equal bands, each labelled with its start value in the scale unit', () => {
    const { container } = compactPanel(
      valueScale('bps', [
        { percent: 0, color: '#111111' },
        { percent: 1e6, color: '#222222' },
        { percent: 1e9, color: '#333333' },
      ])
    );
    const [block] = legendBlocks(container);
    expect(block.bands.map((b) => b.range)).toEqual(['0 b/s – 1 Mb/s', '1 Mb/s – 1 Gb/s', '1 Gb/s+']);
    expect(block.ticks).toEqual(['0 b/s', '1 Mb/s', '1 Gb/s']);
    const widths = block.bands.map((b) => b.width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  });

  test('value mode without a unit: the plain numbers', () => {
    const { container } = compactPanel(
      valueScale(undefined, [
        { percent: 0, color: '#111111' },
        { percent: 40, color: '#222222' },
      ])
    );
    const [block] = legendBlocks(container);
    expect(block.bands.map((b) => b.range)).toEqual(['0 – 40', '40+']);
    expect(block.ticks).toEqual(['0', '40']);
  });

  test('signed values: bands low to high, with signed range text', () => {
    const { container } = compactPanel(valueScale('dBm', opticalThresholds()), signed);
    const [block] = legendBlocks(container);
    expect(block.bands.map((b) => b.color)).toEqual([P.red, P.orange, P.green, P.purple]);
    expect(block.bands.map((b) => b.range)).toEqual([
      '-100 dBm to -41 dBm',
      '-41 dBm to -36 dBm',
      '-36 dBm to 0 dBm',
      '≥ 0 dBm',
    ]);
    // A unit every label shares is written once, on the last.
    expect(block.ticks).toEqual(['-100', '-41', '-36', '0 dBm']);
  });

  test('the bands are a list a screen reader reads, and the edge labels are not read twice', () => {
    const { container } = compactPanel();
    const band = container.querySelector('[data-testid="scale-band"]')!;
    expect(band.getAttribute('role')).toBe('listitem');
    expect(band.parentElement!.getAttribute('role')).toBe('list');
    expect(band.textContent).toBe('0% - 25%');
    const tick = container.querySelector('[data-testid="scale-tick"]')!;
    expect(tick.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  test('a hostile saved color is not written into the styles', () => {
    const { container } = compactPanel((wm) => {
      wm.scale = [
        { percent: 0, color: 'red; } body { display: none' },
        { percent: 50, color: '#222222' },
      ];
    });
    const [block] = legendBlocks(container);
    expect(block.bands.map((b) => b.color)).toEqual(['transparent', '#222222']);
  });
});

describe('scale profiles in the compact legend (#545)', () => {
  test('each profile in use adds a compact block, stacked below the default block in one dock', () => {
    const { container } = renderPanel(profileMap([RX, PON], designedAt(1250, 870)), 600, 420);
    const blocks = legendBlocks(container);
    expect(blocks.map((b) => b.title)).toEqual(['Traffic Load', 'Optical Rx', 'PON B+']);
    expect(blocks.every((b) => b.fullRows === 0)).toBe(true);
    expect(blocks[0].ticks).toEqual(['0%', '25%', '50%', '75%', '90%', '100%']);
    expect(blocks[1].ticks).toEqual(['-100', '-41', '-36', '0 dBm']);
    expect(blocks[2].bands.map((b) => b.color)).toEqual([P.red, P.orange, P.green, P.purple]);

    // One stack holds them, the default block first, each block below the
    // one before.
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    const els = Array.from(stack.querySelectorAll<HTMLElement>('[data-testid="color-scale"]'));
    expect(els).toHaveLength(3);
    expect(els.every((el) => el.parentElement === stack)).toBe(true);
    expect(emotionStyle(stack)['flex-direction']).toBe('column');
    // The stack is as tall as its blocks and the gaps between them.
    const heights = els.map((el) => px(el.style.height));
    const stackBox = boxOf(stack);
    expect(stackBox.height).toBeGreaterThanOrEqual(heights.reduce((a, b) => a + b, 0));
    expect(stackBox.height).toBeLessThanOrEqual(heights.reduce((a, b) => a + b, 0) + 3 * 8);
    expect(inside(stackBox, { width: 600, height: 420 })).toBe(true);
  });

  test('a stack taller than the panel stays inside it and scrolls', () => {
    const profiles = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, name: `Profile ${id}` }));
    const { container } = renderPanel(profileMap(profiles, designedAt(1250, 870)), 600, 240);
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    expect(stack.querySelectorAll('[data-testid="color-scale"]')).toHaveLength(8);
    expect(inside(boxOf(stack), { width: 600, height: 240 })).toBe(true);
    expect(emotionStyle(stack)['overflow-y']).toBe('auto');
  });
});

describe('the compact legend docks clear of the nodes, inside the panel (#545)', () => {
  // A map designed 1200 x 800 drawn in a 600 x 400 panel: half size, so a
  // node at map (x, y) is drawn at panel (x / 2, y / 2).
  const design = designedAt(1200, 800);
  // Generous: a node's label rectangle is well inside 80 x 40 map px.
  const nodeBox = ([x, y]: [number, number]): Box => ({ left: (x - 40) / 2, top: (y - 20) / 2, width: 40, height: 20 });

  test('with nothing in the way it docks in the corner where the legend was placed', () => {
    const nodes: Array<[number, number]> = [
      [500, 400],
      [700, 400],
    ];
    const { container } = renderPanel(baseMap(design, nodesAt(...nodes)), 600, 400);
    const box = boxOf(compactLegendEl(container));
    expect(box.left).toBeLessThan(10);
    expect(box.top).toBeLessThan(10);
    nodes.forEach((n) => expect(overlap(box, nodeBox(n))).toBe(false));

    // Placed bottom-right, it docks bottom-right.
    const { container: c2 } = renderPanel(baseMap(design, nodesAt(...nodes), legendAt(95, 95)), 600, 400);
    const box2 = boxOf(compactLegendEl(c2));
    expect(box2.left + box2.width).toBeGreaterThan(590);
    expect(box2.top + box2.height).toBeGreaterThan(390);
  });

  test('a node in that corner: it docks where it covers no node', () => {
    const nodes: Array<[number, number]> = [
      [100, 60],
      [700, 400],
    ];
    const { container } = renderPanel(baseMap(design, nodesAt(...nodes)), 600, 400);
    const box = boxOf(compactLegendEl(container));
    nodes.forEach((n) => expect(overlap(box, nodeBox(n))).toBe(false));
    expect(inside(box, { width: 600, height: 400 })).toBe(true);
  });

  test('nodes across the top and the left: it finds the free spot', () => {
    const nodes: Array<[number, number]> = [
      [80, 60],
      [1120, 60],
    ];
    const { container } = renderPanel(
      baseMap(design, (wm) => {
        // A third and fourth node: top middle and left middle.
        wm.nodes.push({ ...structuredClone(wm.nodes[0]), id: 'n3', label: 'Node C', position: [600, 60] });
        wm.nodes.push({ ...structuredClone(wm.nodes[0]), id: 'n4', label: 'Node D', position: [80, 400] });
        nodesAt(...nodes)(wm);
      }),
      600,
      400
    );
    const box = boxOf(compactLegendEl(container));
    [...nodes, [600, 60] as [number, number], [80, 400] as [number, number]].forEach((n) =>
      expect(overlap(box, nodeBox(n))).toBe(false)
    );
    expect(inside(box, { width: 600, height: 400 })).toBe(true);
  });

  test.each([
    [400, 300],
    [360, 900],
    [200, 120],
    [690, 150],
  ])('a %i x %i panel: inside it, with or without profiles', (width, height) => {
    const panel = { width, height };
    for (const map of [baseMap(design), profileMap([RX, PON], design)]) {
      const { container, unmount } = renderPanel(map, width, height);
      expect(inside(boxOf(compactLegendEl(container)), panel)).toBe(true);
      container
        .querySelectorAll<HTMLElement>('[data-testid="color-scale"]')
        .forEach((el) => expect(px(el.style.width)).toBeLessThanOrEqual(width));
      unmount();
    }
  });

  test('with the timeline bar shown it stays above the bar', () => {
    const { container } = renderPanel(
      baseMap(design, legendAt(1, 95), (wm) => (wm.settings.link.timeline = { enabled: true })),
      600,
      400
    );
    const box = boxOf(compactLegendEl(container));
    // The bar is about 46 px tall.
    expect(box.top + box.height).toBeLessThanOrEqual(400 - 46);
  });
});

describe('the timestamp and the animation legend keep clear of the compact legend (#544, #545)', () => {
  // jsdom does no layout: give the overlays the boxes a browser would, from
  // the panel's top-left corner, as WeathermapPanel.bottomOverlays.test.tsx
  // does. The compact legend's box is its inline geometry.
  const TIMESTAMP = /^\w{3} \w{3} \d{2} \d{4} \d{2}:\d{2}:\d{2}/;
  const isTimestamp = (el: HTMLElement) => el.children.length === 0 && TIMESTAMP.test(el.textContent ?? '');
  const isPanelWrapper = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;
  const W = 600;
  const H = 400;
  const panelOf = (el: HTMLElement) => {
    let p = el.parentElement;
    while (p && !isPanelWrapper(p)) {
      p = p.parentElement;
    }
    return p;
  };
  const fakeLayout = () => {
    const boxOfEl = (el: HTMLElement): Box | undefined => {
      if (isPanelWrapper(el)) {
        return { left: 0, top: 0, width: W, height: H };
      }
      const testId = el.getAttribute('data-testid');
      if (testId === 'color-scale' && el.style.left !== '') {
        return boxOf(el);
      }
      if (testId === 'animation-legend') {
        return { left: 6, top: H - 4 - 44, width: 470, height: 44 };
      }
      if (isTimestamp(el)) {
        return { left: W - 230, top: H - 26, width: 230, height: 26 };
      }
      return undefined;
    };
    const props: Array<[string, (el: HTMLElement) => unknown]> = [
      ['offsetLeft', (el) => boxOfEl(el)?.left ?? 0],
      ['offsetTop', (el) => boxOfEl(el)?.top ?? 0],
      ['offsetWidth', (el) => boxOfEl(el)?.width ?? 0],
      ['offsetHeight', (el) => boxOfEl(el)?.height ?? 0],
      ['offsetParent', (el) => (isPanelWrapper(el) ? null : panelOf(el))],
    ];
    const saved = props.map(([name]) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const);
    props.forEach(([name, get]) =>
      Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get() {
          return get(this);
        },
      })
    );
    return () =>
      saved.forEach(
        ([name, descriptor]) => descriptor && Object.defineProperty(HTMLElement.prototype, name, descriptor)
      );
  };
  const translated = (box: Box, el: HTMLElement): Box => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
    return m ? { ...box, left: box.left + Number(m[1]), top: box.top + Number(m[2]) } : box;
  };

  const animLayout = { left: 6, top: H - 4 - 44, width: 470, height: 44 };
  // The timestamp's text: its padding (10 px a side, 5 px above and below)
  // is transparent.
  const tsLayout = { left: W - 230 + 10, top: H - 26 + 5, width: 210, height: 16 };
  // What shows of a compact legend: its padding (8 px a side, 6 px above and
  // below) is transparent, and the overlays may cover that, as they may the
  // full legend's (#544).
  const shown = (b: Box) => ({ left: b.left + 8, top: b.top + 6, width: b.width - 16, height: b.height - 12 });
  const timestampEl = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(isTimestamp)!;
  const animationLegendEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;

  test('placed where the animation legend is, it docks clear of it and of the timestamp', () => {
    const restore = fakeLayout();
    try {
      const { container } = renderPanel(baseMap(designedAt(1200, 800), legendAt(1, 95), withAnimation), W, H);
      const legend = boxOf(compactLegendEl(container));
      expect(overlap(legend, animLayout)).toBe(false);
      expect(overlap(legend, tsLayout)).toBe(false);
      expect(inside(legend, { width: W, height: H })).toBe(true);
      // The animation legend has no reason to move. (The timestamp still goes
      // above the animation legend, which runs under it on a 600 px panel,
      // #544, and stays clear of this legend.)
      expect(animationLegendEl(container).style.transform).toBe('');
      expect(overlap(translated(tsLayout, timestampEl(container)), shown(legend))).toBe(false);
    } finally {
      restore();
    }
  });

  test('where only the spot over the animation legend covers no node, it docks there and the animation legend moves clear', () => {
    // A node in every other spot: the top corners and middle, both sides,
    // the bottom middle and the bottom-right corner. Map coordinates are
    // twice the panel's (1200 x 800 drawn in 600 x 400).
    const nodes: Array<[number, number]> = [
      [80, 60],
      [600, 60],
      [1120, 60],
      [80, 400],
      [1120, 400],
      [600, 740],
      [1120, 740],
    ];
    const restore = fakeLayout();
    try {
      const { container } = renderPanel(
        baseMap(designedAt(1200, 800), legendAt(1, 95), withAnimation, (wm) => {
          while (wm.nodes.length < nodes.length) {
            wm.nodes.push({ ...structuredClone(wm.nodes[0]), id: `node-${wm.nodes.length}` });
          }
          nodesAt(...nodes)(wm);
        }),
        W,
        H
      );
      const outer = boxOf(compactLegendEl(container));
      // Docked bottom-left, where the animation legend is anchored: nodes
      // come first.
      expect(outer.left).toBeLessThan(10);
      expect(outer.top + outer.height).toBeGreaterThan(H - 10);
      const legend = shown(outer);
      const anim = animationLegendEl(container);
      const animBox = translated(animLayout, anim);
      expect(anim.style.transform).not.toBe('');
      expect(overlap(animBox, legend)).toBe(false);
      const tsBox = translated(tsLayout, timestampEl(container));
      expect(overlap(tsBox, legend)).toBe(false);
      expect(overlap(tsBox, animBox)).toBe(false);
    } finally {
      restore();
    }
  });
});
