// The legends a user places, the color scale and the status legend, stay
// inside the panel, above the timeline bar, and off each other (#620). Each
// is placed at a saved percentage of the panel at its own pixel size, so on a
// smaller panel (the edit preview, a narrow dashboard) it ran off the right
// edge, over the timeline bar, or over the other legend.
//
// jsdom does no layout, so these tests give the panel a fake one: the boxes
// the browser lays out (getBoundingClientRect), and the layout offsets
// (offsetLeft/Top/Width/Height), which a browser rounds to whole pixels. The
// status
// legend is sized as a browser sizes it: absolutely positioned with no width
// of its own, it is narrowed to the room right of its left side, down to its
// longest word, and wraps its rows when narrowed.
//
// Two kinds of test:
// - maps whose legends fit render exactly as on main: the snapshots in
//   __snapshots__/WeathermapPanel.legendPlacement.test.tsx.snap were recorded
//   on main, before the fix. Don't re-record them for a change to this
//   feature; a failure means a map that was fine now renders differently.
// - maps whose legends don't fit: the legend moves the least it must, and
//   only the side that has to move is given a pixel position.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { normalizeRender } from './test/renderSnapshot';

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

type Size = { width: number; height: number };
type Layout = {
  panel: Size;
  // The color scale's own size: it is as wide as its content wherever it is.
  legend?: Size;
  // The status legend's widths: unwrapped, and its longest word (the least a
  // browser narrows it to). Wrapped, it is `wrappedHeight` tall.
  statusLegend?: { maxContent: number; minContent: number; height: number; wrappedHeight: number };
  timelineHeight?: number;
};

const DEFAULT_SIZES = {
  legend: { width: 130, height: 270 },
  statusLegend: { maxContent: 120, minContent: 70, height: 60, wrappedHeight: 100 },
  timelineHeight: 46,
};

type Box = { left: number; top: number; width: number; height: number };
const isPanelWrapper = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;

const fakeLayout = (wm: Weathermap, layout: Layout) => {
  const { width: W, height: H } = layout.panel;
  const sizes = { ...DEFAULT_SIZES, ...layout };
  // An inline pixel position (a moved legend), else the saved percentage.
  const sideOf = (el: HTMLElement, side: 'left' | 'top', pct: number, of: number) =>
    el.style[side] ? parseFloat(el.style[side]) : (pct / 100) * of;
  const boxOf = (el: HTMLElement): Box | undefined => {
    if (isPanelWrapper(el)) {
      return { left: 0, top: 0, width: W, height: H };
    }
    const testId = el.getAttribute('data-testid');
    if (testId === 'weathermap-timeline') {
      return { left: 0, top: H - sizes.timelineHeight, width: W, height: sizes.timelineHeight };
    }
    if (testId === 'color-scale') {
      const { x, y } = wm.settings.scale.position;
      return { left: sideOf(el, 'left', x, W), top: sideOf(el, 'top', y, H), ...sizes.legend };
    }
    if (testId === 'status-legend' && wm.settings.statusLegend) {
      const { x, y } = wm.settings.statusLegend.position;
      const s = sizes.statusLegend;
      const left = sideOf(el, 'left', x, W);
      // Shrink-to-fit: the room right of it, between its longest word and
      // its unwrapped width.
      const width = Math.min(s.maxContent, Math.max(s.minContent, W - left));
      return {
        left,
        top: sideOf(el, 'top', y, H),
        width,
        height: width < s.maxContent ? s.wrappedHeight : s.height,
      };
    }
    return undefined;
  };
  const props: Array<[string, (el: HTMLElement) => unknown]> = [
    ['offsetLeft', (el) => Math.round(boxOf(el)?.left ?? 0)],
    ['offsetTop', (el) => Math.round(boxOf(el)?.top ?? 0)],
    ['offsetWidth', (el) => Math.round(boxOf(el)?.width ?? 0)],
    ['offsetHeight', (el) => Math.round(boxOf(el)?.height ?? 0)],
  ];
  const saved = [...props.map(([name]) => name), 'getBoundingClientRect'].map(
    (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const
  );
  props.forEach(([name, get]) =>
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get() {
        return get(this);
      },
    })
  );
  // The panel's box is at the page's top-left corner, so a box in panel
  // pixels is its box on the page.
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement) {
      const { left, top, width, height } = boxOf(this) ?? { left: 0, top: 0, width: 0, height: 0 };
      return { left, top, width, height, x: left, y: top, right: left + width, bottom: top + height };
    },
  });
  return () =>
    saved.forEach(([name, descriptor]) => {
      if (descriptor) {
        Object.defineProperty(HTMLElement.prototype, name, descriptor);
      } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      }
    });
};

let restoreLayout: (() => void) | undefined;
afterEach(() => {
  restoreLayout?.();
  restoreLayout = undefined;
});

const renderPanel = (wm: Weathermap, layout: Layout) => {
  restoreLayout = fakeLayout(wm, layout);
  const utils = render(<WeathermapPanel {...panelProps(wm, layout.panel.width, layout.panel.height)} />);
  const rerenderAt = (panel: Size) => {
    restoreLayout?.();
    restoreLayout = fakeLayout(wm, { ...layout, panel });
    utils.rerender(<WeathermapPanel {...panelProps(wm, panel.width, panel.height)} />);
  };
  return { ...utils, rerenderAt };
};

// The testData map with a five-band legend, and optionally a status legend
// and the timeline bar.
const baseMap = (...edits: Array<(wm: Weathermap) => void>) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.scale = [
    { percent: 0, color: '#73BF69' },
    { percent: 25, color: '#FADE2A' },
    { percent: 50, color: '#FF9830' },
    { percent: 75, color: '#F2495C' },
    { percent: 90, color: '#C4162A' },
  ];
  edits.forEach((edit) => edit(wm));
  return wm;
};
const legendAt = (x: number, y: number) => (wm: Weathermap) => {
  wm.settings.scale.position = { x, y };
};
const statusLegendAt = (x: number, y: number) => (wm: Weathermap) => {
  wm.settings.statusLegend = {
    enabled: true,
    position: { x, y },
    items: [
      { color: '#73BF69', label: 'Link up' },
      { color: '#F2495C', label: 'Link down' },
    ],
  };
};
const withTimeline = (wm: Weathermap) => {
  wm.settings.link.timeline = { enabled: true };
};

const panelSnapshot = (container: HTMLElement) =>
  normalizeRender(container.firstElementChild!, { omit: ['[data-testid="weathermap-timeline"] > div'] });

const legendEl = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
const statusEl = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-testid="status-legend"]')!;
// Where a legend shows, as the fake layout lays it out.
const boxOf = (el: HTMLElement): Box => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};
const overlap = (a: Box, b: Box) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

describe('maps whose legends fit render exactly as on main (#620)', () => {
  const cases: Array<[string, () => Weathermap, Layout]> = [
    [
      'the default spots, top-left',
      () => baseMap(statusLegendAt(1, 1), legendAt(0, 30)),
      { panel: { width: 800, height: 600 } },
    ],
    [
      'color scale top-left, status legend top-right',
      () => baseMap(legendAt(2, 2), statusLegendAt(80, 2)),
      { panel: { width: 1200, height: 600 } },
    ],
    [
      'both above the timeline bar',
      () => baseMap(legendAt(2, 40), statusLegendAt(70, 70), withTimeline),
      { panel: { width: 1200, height: 600 } },
    ],
    [
      // 1050 + 130 = 1180: 20 px to spare.
      'color scale near the right edge',
      () => baseMap(legendAt(87.5, 10)),
      { panel: { width: 1200, height: 600 } },
    ],
    [
      // 960 + 120 = 1080: exactly at the right edge, not narrowed.
      'status legend flush with the right edge',
      () => baseMap(statusLegendAt(88.888888, 5)),
      { panel: { width: 1080, height: 600 } },
    ],
    [
      // The status legend's box ends where the color scale's begins.
      'the two legends side by side, touching',
      () => baseMap(legendAt(10, 10), statusLegendAt(0, 10)),
      { panel: { width: 1200, height: 600 } },
    ],
  ];

  test.each(cases)('%s', (_, map, layout) => {
    const { container } = renderPanel(map(), layout);
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('with no layout (jsdom), even a legend placed off the panel', () => {
    const wm = baseMap(legendAt(95, 95), statusLegendAt(95, 95));
    const { container } = render(<WeathermapPanel {...panelProps(wm, 300, 200)} />);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });
});

describe('a legend that does not fit moves the least it must (#620)', () => {
  test('a color scale running off the right edge moves left to it, and keeps its height', () => {
    // FTTx's legend at 91 % on a 600 px panel: 546 + 130 = 676, 76 px over.
    const { container } = renderPanel(baseMap(legendAt(91, 10)), { panel: { width: 600, height: 600 } });
    const legend = legendEl(container);
    expect(legend.style.left).toBe('470px');
    expect(legend.style.top).toBe('');
    expect(boxOf(legend)).toEqual({ left: 470, top: 60, width: 130, height: 270 });
  });

  test('a color scale running off the bottom moves up to it', () => {
    const { container } = renderPanel(baseMap(legendAt(5, 80)), { panel: { width: 800, height: 400 } });
    const legend = legendEl(container);
    expect(legend.style.left).toBe('');
    expect(legend.style.top).toBe('130px');
  });

  test('a legend running into the timeline bar moves up above it', () => {
    // wireless-backhaul's legend at 3 % / 66 % in a 1048 x 421 edit preview.
    const { container } = renderPanel(baseMap(legendAt(3, 66), statusLegendAt(60, 80), withTimeline), {
      panel: { width: 1048, height: 421 },
      legend: { width: 156, height: 180 },
    });
    const barTop = 421 - DEFAULT_SIZES.timelineHeight;
    const legend = boxOf(legendEl(container));
    const status = boxOf(statusEl(container));
    expect(legend.top + legend.height).toBe(barTop);
    expect(status.top + status.height).toBe(barTop);
    // Neither had to move sideways.
    expect(legendEl(container).style.left).toBe('');
    expect(statusEl(container).style.left).toBe('');
  });

  test('a status legend squeezed against the right edge moves left and unwraps', () => {
    // At 85 % of 600 px the browser narrows it to the 90 px left there, and
    // wraps its rows: it fits, but not at its own size.
    const { container } = renderPanel(baseMap(statusLegendAt(85, 5)), { panel: { width: 600, height: 600 } });
    const status = statusEl(container);
    expect(status.style.left).toBe('480px');
    expect(boxOf(status)).toEqual({ left: 480, top: 30, width: 120, height: 60 });
  });

  test('a status legend wider than the room left of the edge moves left to fit', () => {
    // 390 px wide: at 90 % only 39 px are left, less than its longest word.
    const { container } = renderPanel(baseMap(statusLegendAt(90, 5)), { panel: { width: 390, height: 600 } });
    const status = boxOf(statusEl(container));
    expect(status.left + status.width).toBe(390);
    expect(status.width).toBe(120);
  });

  test('a status legend over the color scale moves clear of it, the color scale stays', () => {
    // Rack Interactive's edit preview: both near the top-left.
    const { container } = renderPanel(baseMap(legendAt(2, 2), statusLegendAt(6, 8)), {
      panel: { width: 600, height: 600 },
    });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    const legend = boxOf(legendEl(container));
    const status = boxOf(statusEl(container));
    expect(overlap(legend, status)).toBe(false);
    // The nearest clear spot: just right of the color scale, at its own height.
    expect(status).toEqual({ left: 12 + 130 + 4, top: 48, width: 120, height: 60 });
  });

  test('a legend taller than the room above the bar keeps its top in the panel', () => {
    const { container } = renderPanel(baseMap(legendAt(5, 20), withTimeline), {
      panel: { width: 800, height: 300 },
    });
    expect(boxOf(legendEl(container)).top).toBe(0);
  });

  test('sizes in fractions of a pixel: a legend moved to an edge ends on it, not a rounded pixel past it', () => {
    // A 242.8 x 291.6 edit preview whose bar starts at 246.6: rounded, the
    // panel would be 243 wide and the bar would start at 247, so a legend
    // moved by rounded sizes would end past both by a fraction of a pixel.
    const { container } = renderPanel(baseMap(legendAt(40, 60), withTimeline), {
      panel: { width: 242.8, height: 291.6 },
      legend: { width: 172.4, height: 100.4 },
      timelineHeight: 45,
    });
    const legend = boxOf(legendEl(container));
    expect(legend.left + legend.width).toBeLessThanOrEqual(242.8 + 1e-9);
    expect(legend.top + legend.height).toBeLessThanOrEqual(246.6 + 1e-9);
    // Moved no further than it must: it ends on the edge and on the bar.
    expect(legend.left + legend.width).toBeCloseTo(242.8, 6);
    expect(legend.top + legend.height).toBeCloseTo(246.6, 6);
  });

  test('a panel made big enough again puts the legend back where it was saved', () => {
    const { container, rerenderAt } = renderPanel(baseMap(legendAt(91, 10)), { panel: { width: 600, height: 600 } });
    expect(legendEl(container).style.left).toBe('470px');
    rerenderAt({ width: 1728, height: 600 });
    // React leaves an empty style attribute behind; no position is set.
    expect(legendEl(container).style.left).toBe('');
    expect(legendEl(container).style.top).toBe('');
    expect(boxOf(legendEl(container))).toEqual({ left: 1572.48, top: 60, width: 130, height: 270 });
  });

  test('a disabled status legend is not measured and the color scale is placed alone', () => {
    const wm = baseMap(legendAt(91, 10), statusLegendAt(91, 10), (m) => (m.settings.statusLegend!.enabled = false));
    const { container } = renderPanel(wm, { panel: { width: 600, height: 600 } });
    expect(statusEl(container)).toBeNull();
    expect(legendEl(container).style.left).toBe('470px');
  });
});
