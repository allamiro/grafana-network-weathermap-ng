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
import { createTheme, dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Threshold, Weathermap } from './types';
import { getData, getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { emotionRuleTexts, emotionStyle, normalizeRender } from './test/renderSnapshot';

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
// One more link, between the same nodes, on the default scale: the default
// block shows only while a drawn link uses it (#588).
const defaultScaleLink = (wm: Weathermap) => {
  const link = structuredClone(wm.links[0]);
  link.id = 'default-scale-link';
  delete (link as unknown as Record<string, unknown>).scaleProfile;
  wm.links.push(link);
};
// Only the links on a profile: the map's other link, on the default scale,
// removed.
const onlyProfileLinks = (wm: Weathermap) => {
  wm.links = wm.links.filter((l) => (l as unknown as Record<string, unknown>).scaleProfile !== undefined);
};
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
    [699, 1250],
    [400, 1250],
    [599, 600],
  ])('a %i px panel with a map designed %i px wide: compact', (width, designed) => {
    const { container } = renderPanel(baseMap(designedAt(designed, 600)), width, 400);
    const [block, ...more] = legendBlocks(container);
    expect(more).toHaveLength(0);
    expect(block.bands).toHaveLength(5);
    expect(block.fullRows).toBe(0);
  });

  test.each([
    [700, 1250],
    [1200, 1250],
    [600, 600],
    [650, 600],
  ])('control: a %i px panel with a map designed %i px wide: the full legend', (width, designed) => {
    const { container } = renderPanel(baseMap(designedAt(designed, 600)), width, 400);
    const [block, ...more] = legendBlocks(container);
    expect(more).toHaveLength(0);
    expect(block.bands).toHaveLength(0);
    expect(block.fullRows).toBe(5);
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
    const { container } = renderPanel(profileMap([RX, PON], designedAt(1250, 870), defaultScaleLink), 600, 420);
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

  test('a map whose links all use profiles shows only their blocks, not the unused default (#588)', () => {
    const { container } = renderPanel(profileMap([RX, PON], designedAt(1250, 870)), 600, 420);
    const blocks = legendBlocks(container);
    expect(blocks.map((b) => b.title)).toEqual(['Optical Rx', 'PON B+']);
    // Compact bars, not the full legend's rows (which follow the same #588 rule).
    expect(blocks.every((b) => b.fullRows === 0 && b.ticks.length > 0)).toBe(true);
    // Still one stack, as the full legend keeps its blocks in one.
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    expect(stack.querySelectorAll('[data-testid="color-scale"]')).toHaveLength(2);
  });

  test('one profile in use and no link on the default scale: that block alone, in the stack (#588)', () => {
    const { container } = renderPanel(profileMap([RX], designedAt(1250, 870), onlyProfileLinks), 600, 420);
    const blocks = legendBlocks(container);
    expect(blocks.map((b) => b.title)).toEqual(['Optical Rx']);
    expect(blocks.every((b) => b.fullRows === 0 && b.ticks.length > 0)).toBe(true);
    expect(container.querySelector('[data-testid="color-scale-stack"]')!.children).toHaveLength(1);
  });

  test('control: links only on profiles with their legend switched off: no compact legend at all (#588)', () => {
    const hidden = { ...RX, legend: { show: false } };
    const { container } = renderPanel(profileMap([hidden], designedAt(1250, 870), onlyProfileLinks), 600, 420);
    expect(legendBlocks(container)).toEqual([]);
    expect(container.querySelector('[data-testid="color-scale-stack"]')).toBeNull();
  });

  test('the stack fades each edge that has blocks hidden past it, as the full legend does (#469)', () => {
    const profiles = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, name: `Profile ${id}` }));
    const { container } = renderPanel(profileMap(profiles, designedAt(1250, 870)), 600, 240);
    // The compact stack, not the full legend's (which fades the same way).
    expect(legendBlocks(container).every((b) => b.fullRows === 0 && b.ticks.length > 0)).toBe(true);
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    // jsdom has no layout: give the stack a scrollable height by hand.
    const size = (scrollHeight: number, clientHeight: number, scrollTop: number) => {
      Object.defineProperty(stack, 'scrollHeight', { value: scrollHeight, configurable: true });
      Object.defineProperty(stack, 'clientHeight', { value: clientHeight, configurable: true });
      Object.defineProperty(stack, 'scrollTop', { value: scrollTop, configurable: true });
      fireEvent.scroll(stack);
    };
    const edges = () => [stack.getAttribute('data-more-above'), stack.getAttribute('data-more-below')];
    expect(edges()).toEqual([null, null]);
    size(600, 300, 0);
    expect(edges()).toEqual([null, 'true']);
    size(600, 300, 150);
    expect(edges()).toEqual(['true', 'true']);
    size(600, 300, 300);
    expect(edges()).toEqual(['true', null]);

    // The same thin themed scrollbar and theme-sized soft edges as the full
    // legend's stack.
    const grafana = createTheme();
    expect(emotionStyle(stack)).toEqual(
      expect.objectContaining({
        'scrollbar-width': 'thin',
        'scrollbar-color': `${grafana.colors.border.strong} transparent`,
      })
    );
    const css = (normalizeRender(stack).getAttribute('css') ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\( /g, '(')
      .replace(/ \)/g, ')');
    const fade = grafana.spacing(3);
    expect(css).toContain(`&[data-more-above='true'] { --nwm-legend-fade-top: ${fade}; }`);
    expect(css).toContain(`&[data-more-below='true'] { --nwm-legend-fade-bottom: ${fade}; }`);
    expect(css).toMatch(
      /mask-image: linear-gradient\(to bottom, transparent 0(px)?, black var\(--nwm-legend-fade-top\), black calc\(100% - var\(--nwm-legend-fade-bottom\)\), transparent 100%\)/
    );
  });

  test('a stack taller than the panel stays inside it and scrolls', () => {
    const profiles = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, name: `Profile ${id}` }));
    const { container } = renderPanel(profileMap(profiles, designedAt(1250, 870), defaultScaleLink), 600, 240);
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

  test('control: of the spots clear of the nodes, one off the map: a tall panel leaves empty bands above and below it', () => {
    // A map designed 1200 x 600 in a 400 x 900 panel: scale 1/3, drawn 400 x
    // 200 across the middle (350 to 550 down). Placed left-middle, over the
    // map; its nodes on the map's right, clear of every spot on the left.
    const { container } = renderPanel(
      baseMap(designedAt(1200, 600), legendAt(0, 50), nodesAt([1000, 300], [1100, 300])),
      400,
      900
    );
    const box = boxOf(compactLegendEl(container));
    expect(overlap(box, { left: 0, top: 350, width: 400, height: 200 })).toBe(false);
    // The nearer corner on its side.
    expect(box.left).toBe(4);
  });

  test('control: it stays put while a viewer zooms: it docks on the map as saved', () => {
    // A node just below the top-left corner, clear of the legend there; a
    // viewer zooming in would draw it in that corner.
    const { container } = renderPanel(baseMap(design, legendAt(0, 0), nodesAt([300, 170], [900, 600])), 600, 400);
    const before = boxOf(compactLegendEl(container));
    expect([before.left, before.top]).toEqual([4, 4]);
    const svg = container.querySelector('svg[id^="nw-"]')!;
    const viewBox = svg.getAttribute('viewBox');
    fireEvent.wheel(svg, { deltaY: -100, shiftKey: true });
    fireEvent.wheel(svg, { deltaY: -100, shiftKey: true });
    // Zoomed in, so the node is drawn in the corner now.
    expect(svg.getAttribute('viewBox')).not.toBe(viewBox);
    expect(boxOf(compactLegendEl(container))).toEqual(before);
  });
});

// The timeline bar measured: 80 px, taller than the 48 px reserved for it
// before it is measured. The map is drawn in the height above it (#616).
describe('the compact legend and a measured timeline bar (#545, #616)', () => {
  const BAR = 80;
  let rectSpy: jest.SpyInstance | undefined;
  beforeEach(() => {
    const real = HTMLElement.prototype.getBoundingClientRect;
    rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.dataset.testid === 'weathermap-timeline') {
        const box = { left: 0, top: 400 - BAR, width: 600, height: BAR };
        return { ...box, right: 600, bottom: 400, x: 0, y: box.top, toJSON: () => ({}) } as DOMRect;
      }
      return real.call(this);
    });
  });
  afterEach(() => rectSpy?.mockRestore());
  const withTimeline = (wm: Weathermap) => (wm.settings.link.timeline = { enabled: true });

  test('it keeps off a node where the map draws it, in the height above the bar', () => {
    // A map designed 1200 x 800, drawn in 600 x 320: scale 0.4, centered
    // across. One node in its bottom-left corner, where the legend was put,
    // one top-right.
    const { container } = renderPanel(
      baseMap(designedAt(1200, 800), legendAt(1, 95), nodesAt([100, 740], [1100, 60]), withTimeline),
      600,
      400
    );
    expect(container.querySelector('svg[id^="nw-"]')!.getAttribute('height')).toBe(String(400 - BAR));
    const s = Math.min(600 / 1200, (400 - BAR) / 800);
    const across = (600 - 1200 * s) / 2;
    // The node's label box, generous: well inside 80 x 40 map px.
    const node = { left: across + (100 - 40) * s, top: (740 - 20) * s, width: 80 * s, height: 40 * s };
    expect(overlap(boxOf(compactLegendEl(container)), node)).toBe(false);
  });

  test('it stays above the bar as tall as it is measured', () => {
    const { container } = renderPanel(baseMap(designedAt(1200, 800), legendAt(1, 95), withTimeline), 600, 400);
    const box = boxOf(compactLegendEl(container));
    // Its margin, 4 px, above the bar.
    expect(box.top + box.height).toBe(400 - BAR - 4);
  });
});

describe('what the compact legend looks like and how it is read (#545)', () => {
  const compactPanel = (...edits: Array<(wm: Weathermap) => void>) =>
    renderPanel(baseMap(designedAt(1250, 870), ...edits), 600, 420);
  const panelColor = (wm: Weathermap) => (wm.settings.panel.backgroundColor = '#2b3a4c');

  test('a lone block has the panel color behind it, as a stack does, so its labels read over links and icons', () => {
    const { container } = compactPanel(panelColor);
    const block = compactLegendEl(container);
    expect(block.dataset.testid).toBe('color-scale');
    const style = emotionStyle(block);
    expect(style.background).toBe('#2b3a4c');
    // No border of its own: the backing is the panel's color.
    expect(style.border).toBeUndefined();
  });

  test('control: a lone block with a Scale Background color of its own: that color, with a border', () => {
    const { container } = compactPanel(panelColor, (wm) => (wm.settings.scale.backgroundColor = '#ffeeaa'));
    const style = emotionStyle(compactLegendEl(container));
    expect(style.background).toBe('#ffeeaa');
    expect(style.border).toMatch(/^1px solid /);
  });

  test("control: a stack has the same backing behind it as the full legend's stack (#469)", () => {
    const profiles = [RX, PON];
    const compact = renderPanel(profileMap(profiles, designedAt(1250, 870), panelColor), 600, 420);
    const compactStack = compact.container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    const full = renderPanel(profileMap(profiles, designedAt(1250, 870), panelColor), 1250, 870);
    const fullStack = full.container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    expect(legendBlocks(full.container).slice(-1)[0].fullRows).toBeGreaterThan(0);
    expect(emotionStyle(compactStack).background).toBe(emotionStyle(fullStack).background);
    expect(emotionStyle(compactStack).background).toBe('#2b3a4c');
  });

  test('a lone block lets the pointer through to the map under it, as the full legend does, but for its title and bands', () => {
    // A waypoint handle under the block's edge must still be dragged, and a
    // node or link under it clicked (#545: the polyline E2E on a narrow edit
    // preview). The title and bands take it back, to show their full text.
    const { container } = compactPanel((wm) => (wm.settings.scale.title = 'Utilization'));
    const block = compactLegendEl(container);
    expect(block.dataset.testid).toBe('color-scale');
    expect(emotionStyle(block)['pointer-events']).toBe('none');
    const title = block.firstElementChild as HTMLElement;
    expect(title.getAttribute('title')).toBe('Utilization');
    expect(emotionStyle(title)['pointer-events']).toBe('auto');
    const bands = Array.from(block.querySelectorAll<HTMLElement>('[data-testid="scale-band"]'));
    expect(bands.length).toBeGreaterThan(1);
    bands.forEach((band) => expect(emotionStyle(band)['pointer-events']).toBe('auto'));
    const full = renderPanel(baseMap(designedAt(1250, 870)), 1250, 870);
    const fullBlock = full.container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
    expect(emotionStyle(fullBlock)['pointer-events']).toBe('none');
  });

  test("control: a stack takes the pointer, for the mouse wheel, as the full legend's stack does", () => {
    const profiles = [RX, PON];
    const compact = renderPanel(profileMap(profiles, designedAt(1250, 870)), 600, 420);
    const compactStack = compact.container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    const full = renderPanel(profileMap(profiles, designedAt(1250, 870)), 1250, 870);
    const fullStack = full.container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    expect(emotionStyle(compactStack)['pointer-events']).toBeUndefined();
    expect(emotionStyle(fullStack)['pointer-events']).toBeUndefined();
    compactStack
      .querySelectorAll<HTMLElement>('[data-testid="color-scale"]')
      .forEach((block) => expect(emotionStyle(block)['pointer-events']).toBeUndefined());
  });

  test("control: its text is no larger than 12 px, whatever the full legend's font sizes", () => {
    const { container } = compactPanel((wm) => {
      wm.settings.scale.title = 'Utilization';
      wm.settings.scale.fontSizing = { ...wm.settings.scale.fontSizing, title: 24, threshold: 20 };
    });
    const block = compactLegendEl(container);
    const title = block.firstElementChild as HTMLElement;
    expect(title.textContent).toBe('Utilization');
    expect(emotionStyle(title)['font-size']).toBe('12px');
    const ticks = Array.from(block.querySelectorAll<HTMLElement>('[data-testid="scale-tick"]'));
    expect(ticks.length).toBeGreaterThan(0);
    ticks.forEach((tick) => expect(emotionStyle(tick)['font-size']).toBe('12px'));
  });

  // jsdom has no layout: the stack is given a scrollable height by hand.
  const overflow = (stack: HTMLElement, scrollHeight: number, clientHeight: number) => {
    Object.defineProperty(stack, 'scrollHeight', { value: scrollHeight, configurable: true });
    Object.defineProperty(stack, 'clientHeight', { value: clientHeight, configurable: true });
    fireEvent.scroll(stack);
  };
  test.each([
    ['the compact stack', 600, 420],
    ['the full stack', 1250, 870],
  ])('%s, while it scrolls, is reached with Tab, and named for a screen reader', (_, width, height) => {
    const { container } = renderPanel(profileMap([RX, PON], designedAt(1250, 870), defaultScaleLink), width, height);
    const stacks = container.querySelectorAll<HTMLElement>('[data-testid="color-scale-stack"]');
    const stack = stacks[stacks.length - 1];
    expect(stack.getAttribute('role')).toBe('group');
    expect(stack.getAttribute('aria-label')).toBe('Color scale legend');
    // It fits: Tab doesn't stop on it.
    expect(stack.getAttribute('tabindex')).toBeNull();
    overflow(stack, 600, 300);
    expect(stack.getAttribute('tabindex')).toBe('0');
    overflow(stack, 300, 300);
    expect(stack.getAttribute('tabindex')).toBeNull();
  });

  test.each([
    ['the compact stack', 600, 420],
    ['the full stack', 1250, 870],
  ])('%s shows keyboard focus with a ring that its edge fades do not hide', (_, width, height) => {
    const { container } = renderPanel(profileMap([RX, PON], designedAt(1250, 870), defaultScaleLink), width, height);
    const stacks = container.querySelectorAll<HTMLElement>('[data-testid="color-scale-stack"]');
    const stack = stacks[stacks.length - 1];
    const theme = createTheme();
    const texts = emotionRuleTexts(stack);
    // The fades mask everything outside the stack's box; while it has
    // keyboard focus they are dropped, and a ring is drawn round it, as
    // Grafana draws focus.
    const fades = texts.findIndex((t) => t.includes('mask-image: linear-gradient'));
    const focus = texts.findIndex((t) => t.startsWith('&:focus-visible {'));
    expect(fades).toBeGreaterThanOrEqual(0);
    expect(texts[focus]).toContain('mask-image: none');
    expect(texts[focus]).toContain(`0 0 0 2px ${theme.colors.background.canvas}`);
    expect(texts[focus]).toContain(`0 0 0 4px ${theme.colors.primary.main}`);
    // After the fades, so it wins over them.
    expect(focus).toBeGreaterThan(fades);
  });
});

describe('the timestamp and the animation legend keep clear of the compact legend (#544, #545)', () => {
  // jsdom does no layout: give the overlays the boxes a browser would, on
  // screen, from the panel's top-left corner, as
  // WeathermapPanel.legendPlacement.test.tsx does. A box follows the
  // translate an overlay is moved by; the compact legend's is its inline
  // geometry.
  const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const isTimestamp = (el: HTMLElement) => el.children.length === 0 && STAMP.test(el.textContent ?? '');
  const isPanelWrapper = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;
  const W = 600;
  const H = 400;
  const translated = (box: Box, el: HTMLElement): Box => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
    return m ? { ...box, left: box.left + Number(m[1]), top: box.top + Number(m[2]) } : box;
  };
  const animLayout = { left: 6, top: H - 4 - 44, width: 470, height: 44 };
  const tsLayout = { left: W - 230, top: H - 26, width: 230, height: 26 };
  // A 120 x 60 status legend, at the left and top it was moved to, else
  // where it was saved (#620).
  const statusLayout = (el: HTMLElement): Box => {
    const at = statusAt ?? { x: 0, y: 0 };
    return {
      left: el.style.left ? px(el.style.left) : (at.x / 100) * W,
      top: el.style.top ? px(el.style.top) : (at.y / 100) * H,
      width: 120,
      height: 60,
    };
  };
  let statusAt: { x: number; y: number } | undefined;
  // The timestamp's text, inside its padding (theme.spacing(0.625, 1.25)).
  const textOf = (b: Box) => ({ left: b.left + 10, top: b.top + 5, width: b.width - 20, height: b.height - 10 });
  let rectSpy: jest.SpyInstance | undefined;
  const fakeLayout = () => {
    rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const box = isPanelWrapper(this)
        ? { left: 0, top: 0, width: W, height: H }
        : (this.dataset.testid === 'color-scale' || this.dataset.testid === 'color-scale-stack') &&
            this.style.left !== ''
          ? boxOf(this)
          : this.dataset.testid === 'animation-legend'
            ? translated(animLayout, this)
            : this.dataset.testid === 'status-legend'
              ? statusLayout(this)
              : isTimestamp(this)
                ? translated(tsLayout, this)
                : { left: 0, top: 0, width: 0, height: 0 };
      return { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top } as DOMRect;
    });
  };
  afterEach(() => rectSpy?.mockRestore());
  const timestampEl = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(isTimestamp)!;
  const animationLegendEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
  const nothingCovers = (boxes: Record<string, Box>) => {
    const names = Object.keys(boxes);
    return names.flatMap((a, i) =>
      names.slice(i + 1).flatMap((b) => (overlap(boxes[a], boxes[b]) ? [`${a} over ${b}`] : []))
    );
  };

  test('placed where the animation legend is, it docks clear of it and of the timestamp, and nothing covers anything', () => {
    fakeLayout();
    const { container } = renderPanel(baseMap(designedAt(1200, 800), legendAt(1, 95), withAnimation), W, H);
    const legend = boxOf(compactLegendEl(container));
    // Docked clear of where they are before they move.
    expect(overlap(legend, animLayout)).toBe(false);
    expect(overlap(legend, textOf(tsLayout))).toBe(false);
    expect(inside(legend, { width: W, height: H })).toBe(true);
    // The animation legend runs under the timestamp on a 600 px panel: it
    // moves off it (#711), and keeps clear of the legend too (#544).
    const anim = translated(animLayout, animationLegendEl(container));
    const ts = textOf(translated(tsLayout, timestampEl(container)));
    expect(nothingCovers({ legend, anim, ts })).toEqual([]);
  });

  test('a status legend saved where it would dock: it docks elsewhere, and the status legend stays where it was put', () => {
    // Placed top-left, where the status legend is saved; nodes in the
    // middle, so every corner and edge middle is free of them.
    statusAt = { x: 1, y: 2 };
    fakeLayout();
    const { container } = renderPanel(
      baseMap(designedAt(1200, 800), legendAt(0, 0), nodesAt([600, 400], [700, 450]), (wm) => {
        wm.settings.statusLegend = {
          enabled: true,
          position: { x: 1, y: 2 },
          items: [{ id: 'down', label: 'Down', color: '#C4162A', shape: 'dot' }],
        } as unknown as Weathermap['settings']['statusLegend'];
      }),
      W,
      H
    );
    const status = container.querySelector<HTMLElement>('[data-testid="status-legend"]')!;
    const legend = boxOf(compactLegendEl(container));
    expect(inside(legend, { width: W, height: H })).toBe(true);
    expect(overlap(legend, statusLayout(status))).toBe(false);
    // Not moved for it: it is where the user put it.
    expect(status.style.left).toBe('');
    expect(status.style.top).toBe('');
    statusAt = undefined;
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
    fakeLayout();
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
    const legend = boxOf(compactLegendEl(container));
    // Docked bottom-left, where the animation legend is anchored: nodes
    // come first.
    expect(legend.left).toBeLessThan(10);
    expect(legend.top + legend.height).toBeGreaterThan(H - 10);
    const anim = animationLegendEl(container);
    expect(anim.style.transform).not.toBe('');
    expect(
      nothingCovers({
        legend,
        anim: translated(animLayout, anim),
        ts: textOf(translated(tsLayout, timestampEl(container))),
      })
    ).toEqual([]);
  });

  // A stack of profile blocks taller than the panel (#469) on a panel as
  // crowded as a small dashboard tile: at its full height it runs from the
  // top of the panel to the bottom at every spot, and the animation legend,
  // most of the panel wide, can't get clear of it anywhere. It scrolls, so
  // it ends above the animation legend instead, as the full legend's stack
  // is fitted (fitLegendStack): above where the animation legend goes, off
  // the timestamp (#711), whatever the legend does.
  const tallStack = (...edits: Array<(wm: Weathermap) => void>) =>
    profileMap(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, name: `Profile ${id}` })),
      designedAt(1200, 800),
      nodesAt([600, 400], [700, 450]),
      withAnimation,
      ...edits
    );

  test.each([
    ['placed top-left', legendAt(0, 0)],
    ['placed bottom-left, over the animation legend', legendAt(1, 95)],
  ])(
    'a stack too tall to clear the animation legend anywhere ends above it, %s, and nothing covers anything',
    (_, placed) => {
      fakeLayout();
      const { container } = renderPanel(tallStack(placed), W, H);
      const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
      expect(stack.querySelectorAll('[data-testid="color-scale"]')).toHaveLength(7);
      const legend = boxOf(stack);
      const anim = translated(animLayout, animationLegendEl(container));
      const ts = textOf(translated(tsLayout, timestampEl(container)));
      expect(nothingCovers({ legend, anim, ts })).toEqual([]);
      expect(inside(legend, { width: W, height: H })).toBe(true);
      // Off the timestamp, where it goes with or without the legend.
      expect(anim.top + anim.height).toBeLessThanOrEqual(ts.top);
      // Cut short to end its margin (4 px) above it, no shorter than its
      // first block, and it still scrolls.
      expect(legend.top + legend.height).toBe(anim.top - 4);
      expect(legend.height).toBeLessThan(H - 8);
      expect(legend.height).toBeGreaterThanOrEqual(px((stack.firstElementChild as HTMLElement).style.height));
      expect(emotionStyle(stack)['overflow-y']).toBe('auto');
    }
  );

  test('control: a stack that clears the animation legend at its full height keeps it', () => {
    fakeLayout();
    const { container } = renderPanel(
      profileMap([RX, PON], designedAt(1200, 800), nodesAt([600, 400], [700, 450]), withAnimation, legendAt(0, 0)),
      W,
      H
    );
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    const legend = boxOf(stack);
    const anim = translated(animLayout, animationLegendEl(container));
    expect(nothingCovers({ legend, anim, ts: textOf(translated(tsLayout, timestampEl(container))) })).toEqual([]);
    // Its full height: every block's, and the 4 px gap between them.
    const blocks = Array.from(stack.querySelectorAll<HTMLElement>('[data-testid="color-scale"]'));
    expect(blocks).toHaveLength(2);
    expect(legend.height).toBe(blocks.reduce((a, b) => a + px(b.style.height), 0) + 4);
  });
});

// A dashboard tile as crowded as they come: four legend blocks (the default
// scale and three profiles, #469), a status legend, an animation legend
// that wraps to most of the tile's width and the corner timestamp, on a map
// designed 600 x 600 shown at 302 x 242 and 462 x 242. The boxes are the
// ones Chrome, Firefox and WebKit lay these overlays out at. At its full
// height the stack runs top to bottom wherever it docks, and the animation
// legend, moved up off the timestamp (#711), can't get clear of it anywhere.
describe('a crowded tile: the stack ends above the animation legend (#544, #545)', () => {
  type Tile = { W: number; H: number; anim: Box; status: { width: number; height: number }; text: Box };
  const TILES: Array<[string, Tile]> = [
    [
      '302 x 242',
      {
        W: 302,
        H: 242,
        anim: { left: 3, top: 153.4, width: 299, height: 86 },
        status: { width: 93, height: 68 },
        text: { left: 178, top: 218, width: 114, height: 19 },
      },
    ],
    [
      '462 x 242',
      {
        W: 462,
        H: 242,
        anim: { left: 5, top: 171.4, width: 457, height: 68 },
        status: { width: 93, height: 68 },
        text: { left: 338, top: 218, width: 114, height: 19 },
      },
    ],
  ];
  const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const isTimestamp = (el: HTMLElement) => el.children.length === 0 && STAMP.test(el.textContent ?? '');
  const isPanelWrapper = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;
  const translated = (box: Box, el: HTMLElement): Box => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
    return m ? { ...box, left: box.left + Number(m[1]), top: box.top + Number(m[2]) } : box;
  };
  // The timestamp's box takes its text and its padding (10 x 5 px).
  const padded = (t: Box) => ({ left: t.left - 10, top: t.top - 5, width: t.width + 20, height: t.height + 10 });
  const textOf = (b: Box) => ({ left: b.left + 10, top: b.top + 5, width: b.width - 20, height: b.height - 10 });
  let rectSpy: jest.SpyInstance | undefined;
  afterEach(() => rectSpy?.mockRestore());
  const fakeLayout = (tile: Tile) => {
    rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      // The status legend at the left and top it was moved to, else where
      // it was saved: 70% across and down.
      const status = () => ({
        left: this.style.left ? px(this.style.left) : 0.7 * tile.W,
        top: this.style.top ? px(this.style.top) : 0.7 * tile.H,
        ...tile.status,
      });
      const box = isPanelWrapper(this)
        ? { left: 0, top: 0, width: tile.W, height: tile.H }
        : this.dataset.testid === 'color-scale-stack' && this.style.left !== ''
          ? boxOf(this)
          : this.dataset.testid === 'animation-legend'
            ? translated(tile.anim, this)
            : this.dataset.testid === 'status-legend'
              ? status()
              : isTimestamp(this)
                ? translated(padded(tile.text), this)
                : { left: 0, top: 0, width: 0, height: 0 };
      return { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top } as DOMRect;
    });
  };
  const tileMap = () =>
    profileMap(
      [
        { id: 'p0', name: 'Rx power' },
        { id: 'p1', name: 'Tx power' },
        { id: 'p2', name: 'Errors' },
      ],
      defaultScaleLink,
      designedAt(600, 600),
      legendAt(80, 60),
      nodesAt([200, 300], [400, 300]),
      withAnimation,
      (wm) => {
        wm.settings.statusLegend = {
          enabled: true,
          position: { x: 70, y: 70 },
          items: [
            { id: 'up', label: 'Link up', color: '#73BF69', shape: 'dot' },
            { id: 'degraded', label: 'Degraded', color: '#FF9830', shape: 'dot' },
            { id: 'down', label: 'Link down', color: '#F2495C', shape: 'dot' },
          ],
        } as unknown as Weathermap['settings']['statusLegend'];
      }
    );

  test.each(TILES)('%s: nothing covers the legend, and it still scrolls', (_, tile) => {
    fakeLayout(tile);
    const { container } = renderPanel(tileMap(), tile.W, tile.H);
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    expect(stack.querySelectorAll('[data-testid="color-scale"]')).toHaveLength(4);
    const legend = boxOf(stack);
    const anim = translated(tile.anim, container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!);
    const ts = textOf(
      translated(padded(tile.text), Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(isTimestamp)!)
    );
    expect(inside(legend, { width: tile.W, height: tile.H })).toBe(true);
    // The status legend and the animation legend can't both fit a tile this
    // small, whatever the color legend does: that is not checked here.
    expect([overlap(legend, anim), overlap(legend, ts), overlap(anim, ts)]).toEqual([false, false, false]);
    // Cut short above the animation legend, no shorter than its first block.
    expect(legend.top + legend.height).toBeLessThanOrEqual(anim.top);
    expect(legend.height).toBeGreaterThanOrEqual(px((stack.firstElementChild as HTMLElement).style.height));
    expect(emotionStyle(stack)['overflow-y']).toBe('auto');
  });

  // 599 x 450 in the browser: the animation legend's home runs under the
  // timestamp, and off it, it would run into the status legend, unless the
  // legend leaves it the top of the panel. Docked clear of where the
  // animation legend goes off the timestamp, the legend took the top-left
  // corner and pushed it onto the status legend.
  test('control: 581 x 392, the legend leaves the animation legend a spot clear of everything', () => {
    const tile: Tile = {
      W: 581,
      H: 392,
      anim: { left: 5.8, top: 338.1, width: 487, height: 50 },
      status: { width: 93, height: 68 },
      text: { left: 458, top: 368, width: 113, height: 19 },
    };
    fakeLayout(tile);
    const { container } = renderPanel(tileMap(), tile.W, tile.H);
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    const statusEl = container.querySelector<HTMLElement>('[data-testid="status-legend"]')!;
    const boxes: Record<string, Box> = {
      legend: boxOf(stack),
      anim: translated(tile.anim, container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!),
      status: {
        left: statusEl.style.left ? px(statusEl.style.left) : 0.7 * tile.W,
        top: statusEl.style.top ? px(statusEl.style.top) : 0.7 * tile.H,
        ...tile.status,
      },
      ts: textOf(
        translated(
          padded(tile.text),
          Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(isTimestamp)!
        )
      ),
    };
    const names = Object.keys(boxes);
    const covers = names.flatMap((a, i) =>
      names.slice(i + 1).flatMap((b) => (overlap(boxes[a], boxes[b]) ? [`${a} over ${b}`] : []))
    );
    expect(covers).toEqual([]);
    expect(inside(boxes.legend, { width: tile.W, height: tile.H })).toBe(true);
  });
});

// On a narrow panel with a query error, the compact legend and the notice
// (#545, #668). The notice is centered at the top; the legend docks clear of
// it there. Drawn first where it was placed, top-left, the legend met the
// notice, which moved beside its title (#668); docked clear, the notice goes
// back to the middle rather than stay beside a title no longer there.
describe('the compact legend and the query error notice (#545, #668)', () => {
  // The panel's width: 402 px, unless a test widens it.
  let W = 402;
  const H = 400;
  // Each message's notice: its size where it is centered.
  const NOTICES: Array<[string, { width: number; height: number }]> = [
    ['Bad gateway', { width: 254, height: 36 }],
    ['Timeout', { width: 12, height: 36 }],
    ['Slow query, one line', { width: 500, height: 36 }],
    ['Slow query, many lines', { width: 500, height: 200 }],
  ];
  const noticeSize = (message: string) => NOTICES.find(([m]) => message.includes(m))![1];
  const centered = (message: string): Box => ({
    left: (W - noticeSize(message).width) / 2,
    top: 8,
    ...noticeSize(message),
  });
  let rectSpy: jest.SpyInstance | undefined;
  afterEach(() => {
    rectSpy?.mockRestore();
    W = 402;
  });
  const noticeEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="weathermap-data-notice"]')!;
  // The notice where it shows: centered, or at the left it was moved to.
  const noticeBox = (el: HTMLElement): Box => {
    const box = centered(el.textContent ?? '');
    return el.style.left.endsWith('px') ? { ...box, left: px(el.style.left) } : box;
  };
  // Where the compact legend docks: the lone block, or the stack it is in.
  const docked = (block: HTMLElement) =>
    block.style.left !== '' ? block : block.closest<HTMLElement>('[data-testid="color-scale-stack"]');
  // `more`: the boxes of any other overlays the test lays out.
  const fakeLayout = (more: (el: HTMLElement) => Box | undefined = () => undefined) => {
    rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const block = this.parentElement;
      const dock = block?.dataset.testid === 'color-scale' ? docked(block) : null;
      const box =
        more(this) ??
        (this.dataset.testid === 'weathermap-data-notice'
          ? noticeBox(this)
          : this.querySelector(':scope > [data-testid="weathermap-data-notice"]')
            ? { left: 0, top: 0, width: W, height: H }
            : (this.dataset.testid === 'color-scale' || this.dataset.testid === 'color-scale-stack') &&
                this.style.left !== ''
              ? boxOf(this)
              : // The legend's title, inside the first block's padding.
                dock && this === block!.firstElementChild
                ? { left: px(dock.style.left) + 8, top: px(dock.style.top) + 6, width: 90, height: 16 }
                : { left: 0, top: 0, width: 0, height: 0 });
      return { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top } as DOMRect;
    });
  };
  const withError = (wm: Weathermap, message: string) =>
    ({
      ...panelProps(wm, W, H),
      data: { state: LoadingState.Error, series: [], error: { message }, timeRange },
    }) as PanelProps<SimpleOptions>;
  // The nodes in the middle: every corner and edge middle is free of them.
  const nodesInTheMiddle = nodesAt([300, 300], [400, 350]);

  test.each([
    ['one block', () => baseMap(legendAt(0, 0), nodesInTheMiddle)],
    ['a stack of profile blocks', () => profileMap([RX], onlyProfileLinks, legendAt(0, 0), nodesInTheMiddle)],
  ])('it docks clear of the notice where it is centered, and the notice stays there: %s', (_, map) => {
    fakeLayout();
    const { container } = render(<WeathermapPanel {...withError(map(), 'Bad gateway')} />);
    const legend = boxOf(compactLegendEl(container));
    expect(inside(legend, { width: W, height: H })).toBe(true);
    expect(overlap(legend, noticeBox(noticeEl(container)))).toBe(false);
    // Centered, with none of the inline style that moves it beside a title.
    expect(noticeEl(container).style.left).toBe('');
    expect(noticeEl(container).style.maxWidth).toBe('');
  });

  // A 600 px panel drawing a 1200 x 800 map: the bar is 200 px. Docked
  // where it was placed, the legend is clear of the first message's notice
  // and under the second's, wider or taller.
  test.each([
    ['wider', legendAt(0, 0), 'Timeout', 'Bad gateway'],
    ['taller', legendAt(0, 50), 'Slow query, one line', 'Slow query, many lines'],
  ])('a new message whose notice is %s: it docks again, clear of the notice as it is now', (_, placed, first, then) => {
    W = 600;
    fakeLayout();
    const wm = baseMap(designedAt(1200, 800), placed, nodesAt([600, 400], [700, 450]));
    const { container, rerender } = render(<WeathermapPanel {...withError(wm, first)} />);
    const before = boxOf(compactLegendEl(container));
    expect(overlap(before, centered(first))).toBe(false);
    expect(overlap(before, centered(then))).toBe(true);
    rerender(<WeathermapPanel {...withError(wm, then)} />);
    const legend = boxOf(compactLegendEl(container));
    expect(overlap(legend, centered(then))).toBe(false);
    expect(noticeEl(container).style.left).toBe('');
  });

  // As wm-animated-traffic is laid out at 599 x 450: the animation legend
  // along the bottom-left, the notice centered at the top, nodes at both
  // sides and above the animation legend. Docked along the bottom, the
  // legend covers no node itself, but pushes the animation legend up onto
  // one. The notice shows only with an error or no data, and a node it
  // hides is part of the map: the legend docks over the notice instead.
  test('where every spot covers the notice, a node, or pushes the animation legend onto a node: over the notice', () => {
    W = 600;
    const anim = { left: 6, top: H - 4 - 44, width: 470, height: 44 };
    const animationLegendEl = (container: HTMLElement) =>
      container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
    fakeLayout((el) => {
      if (el.dataset.testid !== 'animation-legend') {
        return undefined;
      }
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
      return m ? { ...anim, left: anim.left + Number(m[1]), top: anim.top + Number(m[2]) } : anim;
    });
    // Map coordinates are twice the panel's (1200 x 800 drawn in 600 x 400).
    const nodes: Array<[number, number]> = [
      [160, 400],
      [1040, 400],
      [480, 620],
    ];
    const wm = baseMap(designedAt(1200, 800), legendAt(0, 0), withAnimation, (map) => {
      while (map.nodes.length < nodes.length) {
        map.nodes.push({ ...structuredClone(map.nodes[0]), id: `node-${map.nodes.length}` });
      }
      nodesAt(...nodes)(map);
    });
    const { container } = render(<WeathermapPanel {...withError(wm, 'Bad gateway')} />);
    const legend = boxOf(compactLegendEl(container));
    expect(inside(legend, { width: W, height: H })).toBe(true);
    // Top-left, where it was placed, over the notice's left end.
    expect([legend.left, legend.top]).toEqual([4, 4]);
    expect(overlap(legend, centered('Bad gateway'))).toBe(true);
    // The animation legend stays where it is, on no node.
    expect(animationLegendEl(container).style.transform).toBe('');
  });
});
