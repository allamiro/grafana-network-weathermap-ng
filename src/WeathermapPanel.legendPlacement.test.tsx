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
import fs from 'fs';
import path from 'path';
import { dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicNode, handleVersionedStateUpdates } from './utils';
import { normalizeRender } from './test/renderSnapshot';
import { labelBoxes, mapSvg } from './test/labelBoxes';
import { legendProblems, mapContent, mapFit } from './test/legendBoxes';
import { clearOfContent } from 'legendContent';

// The real clearOfContent, with its calls kept: what the panel gives the
// legend placement to keep clear of, and what comes back (#557).
jest.mock('legendContent', () => {
  const actual = jest.requireActual('legendContent');
  return { ...actual, clearOfContent: jest.fn(actual.clearOfContent) };
});
const clearOfContentMock = clearOfContent as jest.Mock;

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const panelProps = (wm: Weathermap, width: number, height: number, queryError?: string) =>
  ({
    id: 1,
    data: queryError
      ? { state: LoadingState.Error, error: { message: queryError }, series: [], timeRange }
      : { state: LoadingState.Done, series: [], timeRange },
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
  // The corner timestamp's text, inside its 10 px x 5 px padding. Without
  // it the timestamp takes no room, as when it is turned off.
  timestamp?: Size;
  // The animation legend's size, at the panel's bottom-left corner.
  animationLegend?: Size;
  // A scaled ancestor (CSS transform: scale(), or zoom): every box on screen,
  // the panel's included, is this many times its size in CSS pixels, so a
  // left, top or translate of N px moves a legend N x this many px on screen.
  // The layout offsets (offsetWidth and the like) are in CSS pixels.
  ancestorScale?: number;
  // A sub-pixel wobble in the animation legend's laid-out box, as fractional
  // layouts give: every other time it is read, its top is this much lower.
  wobble?: number;
  // Float noise in the status legend's box, as Chromium and WebKit give under
  // a scaled ancestor: its left is laid out on a 1/64 px step, and its width
  // reads this much more or less depending on which side of a step it lands.
  jitter?: number;
  // The stack of scale profile blocks (#469): its first block's size, and the
  // height of all its blocks. Laid out at the scale's saved spot, as
  // fitLegendStack sizes and moves it: max-height, max-width and translate.
  stack?: { block: Size; content: number };
  // A status legend whose width never settles: put left of `at`, it reads
  // `by` px narrower, else `by` px wider. Kept inside the panel at its right
  // edge, it then moves one way and back without end.
  flicker?: { by: number; at: number };
  // The query error notice's size: centered at the top, 8 px down.
  dataNotice?: Size;
};

const DEFAULT_SIZES = {
  legend: { width: 130, height: 270 },
  statusLegend: { maxContent: 120, minContent: 70, height: 60, wrappedHeight: 100 },
  timelineHeight: 46,
};

type Box = { left: number; top: number; width: number; height: number };
const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
// The timestamp's padding, theme.spacing(0.625, 1.25).
const STAMP_PADDING = { x: 10, y: 5 };
const isPanelWrapper = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;

// How far each element is scrolled, across fake layouts (a resize keeps it).
const scrolled = new WeakMap<HTMLElement, number>();

const fakeLayout = (wm: Weathermap, layout: Layout) => {
  const { width: W, height: H } = layout.panel;
  const sizes = { ...DEFAULT_SIZES, ...layout };
  let animationLegendReads = 0;
  let statusLegendLeft = Infinity;
  // An inline pixel position (a moved legend), else the saved percentage.
  const sideOf = (el: HTMLElement, side: 'left' | 'top', pct: number, of: number) =>
    el.style[side] ? parseFloat(el.style[side]) : (pct / 100) * of;
  const boxOf = (el: HTMLElement): Box | undefined => {
    if (isPanelWrapper(el)) {
      return { left: 0, top: 0, width: W, height: H };
    }
    const testId = el.getAttribute('data-testid');
    if (testId === 'weathermap-data-notice' && layout.dataNotice) {
      return { left: (W - layout.dataNotice.width) / 2, top: 8, ...layout.dataNotice };
    }
    if (testId === 'color-scale-stack' && layout.stack) {
      const { x, y } = wm.settings.scale.position;
      const limit = (value: string) => (value ? parseFloat(value) : Infinity);
      const shift = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
      const height = Math.min(layout.stack.content, limit(el.style.maxHeight));
      // Laid out, a stack scrolled further than its blocks now run past its
      // height is scrolled back, as a browser clamps it.
      scrolled.set(el, Math.min(scrolled.get(el) ?? 0, layout.stack.content - height));
      return {
        left: (x / 100) * W + (shift ? parseFloat(shift[1]) : 0),
        top: (y / 100) * H + (shift ? parseFloat(shift[2]) : 0),
        width: Math.min(layout.stack.block.width, limit(el.style.maxWidth)),
        height,
      };
    }
    if (layout.stack && el.parentElement?.getAttribute('data-testid') === 'color-scale-stack') {
      return { left: 0, top: 0, ...layout.stack.block };
    }
    if (testId === 'weathermap-timeline') {
      return { left: 0, top: H - sizes.timelineHeight, width: W, height: sizes.timelineHeight };
    }
    if (layout.timestamp && el.childElementCount === 0 && STAMP.test(el.textContent ?? '')) {
      // In the panel's bottom-right corner, or just above the timeline bar;
      // and the translate it is moved by, if any (#544).
      const bottom = el.closest('[data-testid="weathermap-timeline"]') ? H - sizes.timelineHeight : H;
      const width = layout.timestamp.width + 2 * STAMP_PADDING.x;
      const height = layout.timestamp.height + 2 * STAMP_PADDING.y;
      const shift = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
      return {
        left: W - width + (shift ? parseFloat(shift[1]) : 0),
        top: bottom - height + (shift ? parseFloat(shift[2]) : 0),
        width,
        height,
      };
    }
    if (testId === 'animation-legend' && layout.animationLegend) {
      // bottom: 1%, or calc(1% + the bar's height) above the bar (#677);
      // left: 1%; and the translate it is moved by, if any.
      const lifted = /calc\(1% \+ ([\d.]+)px\)/.exec(el.style.bottom);
      const shift = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
      animationLegendReads++;
      const wobble = layout.wobble && animationLegendReads % 2 === 0 ? layout.wobble : 0;
      const { width, height } = layout.animationLegend;
      return {
        left: 0.01 * W + (shift ? parseFloat(shift[1]) : 0),
        top: H - 0.01 * H - (lifted ? parseFloat(lifted[1]) : 0) - height + (shift ? parseFloat(shift[2]) : 0) + wobble,
        width,
        height,
      };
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
      const snapped = Math.floor(left * 64);
      // Where it was last put, not where it is measured at for a moment.
      if (el.style.left && el.style.left !== '0px') {
        statusLegendLeft = parseFloat(el.style.left);
      }
      const { flicker } = layout;
      const noise =
        (layout.jitter ? (snapped % 2 === 0 ? layout.jitter : -layout.jitter) : 0) +
        (flicker ? (statusLegendLeft < flicker.at ? -flicker.by : flicker.by) : 0);
      return {
        left: layout.jitter ? snapped / 64 : left,
        top: sideOf(el, 'top', y, H),
        width: width + noise,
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
  const saved = [...props.map(([name]) => name), 'getBoundingClientRect', 'scrollTop'].map(
    (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const
  );
  // How far an element is scrolled: kept, unlike jsdom's, which is always 0.
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get(this: HTMLElement) {
      return scrolled.get(this) ?? 0;
    },
    set(this: HTMLElement, value: number) {
      scrolled.set(this, value);
    },
  });
  props.forEach(([name, get]) =>
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get() {
        return get(this);
      },
    })
  );
  // The panel's box is at the page's top-left corner, so a box in panel
  // pixels is its box on the page, scaled by any scaled ancestor.
  const scale = layout.ancestorScale ?? 1;
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement) {
      const box = boxOf(this) ?? { left: 0, top: 0, width: 0, height: 0 };
      const [left, top, width, height] = [box.left, box.top, box.width, box.height].map((v) => v * scale);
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
// What the fake layout replaces, as it was before any test faked it.
const unfaked = ['offsetLeft', 'offsetTop', 'offsetWidth', 'offsetHeight', 'getBoundingClientRect', 'scrollTop'].map(
  (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const
);
afterEach(() => {
  restoreLayout?.();
  restoreLayout = undefined;
  // No test leaves a fake layout behind for the tests after it: one faked
  // over another and restored once leaves the first in place.
  unfaked.forEach(([name, before]) => {
    const now = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    expect([name, now?.get, now?.set, now?.value]).toEqual([name, before?.get, before?.set, before?.value]);
  });
});

const renderPanel = (wm: Weathermap, layout: Layout, queryError?: string) => {
  restoreLayout = fakeLayout(wm, layout);
  const utils = render(<WeathermapPanel {...panelProps(wm, layout.panel.width, layout.panel.height, queryError)} />);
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
// A map designed no wider than the panel it is shown in: drawn at its size,
// not shrunk, so its legend is the full one, not the compact legend a narrow
// panel drawing the map shrunk shows (#545).
const designedFor = (width: number) => (wm: Weathermap) => {
  wm.settings.panel.panelSize = { width, height: wm.settings.panel.panelSize.height };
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
    const wm = baseMap(legendAt(95, 95), statusLegendAt(95, 95), designedFor(300));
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
    const { container } = renderPanel(baseMap(legendAt(40, 60), withTimeline, designedFor(242)), {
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

// Every legend is a label laid over the map, so a node or link under it is
// hovered and clicked as anywhere else on the map. The color scale took the
// pointer (#710), as the corner timestamp did before #657.
describe('no legend laid over the map takes the pointer (#710)', () => {
  const withAnimation = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true };
  };
  // An element and everything in it: pointer-events is inherited, so a child
  // that sets its own value takes the pointer back.
  const takesThePointer = (el: Element) =>
    [el, ...Array.from(el.querySelectorAll('*'))].filter((e) => getComputedStyle(e).pointerEvents !== 'none');

  test.each([
    ['without the timeline', [] as Array<(wm: Weathermap) => void>],
    ['with the timeline', [withTimeline]],
  ])('%s', (_, edits) => {
    const wm = baseMap(legendAt(40, 40), statusLegendAt(5, 5), withAnimation, ...edits);
    const { container, getByText } = render(<WeathermapPanel {...panelProps(wm, 800, 600)} />);
    const labels = {
      'color scale': legendEl(container),
      'status legend': statusEl(container),
      'animation legend': container.querySelector('[data-testid="animation-legend"]'),
      timestamp: getByText(STAMP),
    };
    Object.entries(labels).forEach(([name, el]) => {
      // Guard against passing vacuously: each one is drawn.
      expect({ [name]: el }).toEqual({ [name]: expect.any(HTMLElement) });
      expect({ [name]: takesThePointer(el!).map((e) => e.outerHTML.slice(0, 80)) }).toEqual({ [name]: [] });
    });
  });
});

// No legend covers the corner timestamp (#711). It sits in the panel's
// bottom-right corner, or just above the timeline bar: a color scale saved
// near that corner, or moved into it to fit the panel (#620), and the
// animation legend on a narrow panel covered it. A legend over its text moves
// the least distance off it; nothing else moves.
describe('no legend covers the corner timestamp (#711)', () => {
  // "1970-01-01 00:00:02" at 12 px.
  const TIMESTAMP = { width: 113, height: 16 };
  const ANIMATION_LEGEND = { width: 560, height: 46 };
  const withAnimation = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true };
  };
  const withoutTimestamp = (wm: Weathermap) => {
    wm.settings.panel.showTimestamp = false;
  };
  const animationEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
  // How far above the room's bottom the animation legend's CSS puts it: 1 %
  // of the panel, plus the timeline bar's height as the panel measured it
  // (#677), in CSS pixels.
  const animationLift = (container: HTMLElement, panelHeight: number) => {
    const lifted = /calc\(1% \+ ([\d.]+)px\)/.exec(animationEl(container).style.bottom);
    return 0.01 * panelHeight + (lifted ? parseFloat(lifted[1]) - DEFAULT_SIZES.timelineHeight : 0);
  };
  // The timestamp's text, inside its padding, where the fake layout puts it
  // on screen, under an ancestor scaled by `scale`.
  const timestampText = (container: HTMLElement, scale = 1): Box => {
    const el = Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(
      (e) => e.childElementCount === 0 && STAMP.test(e.textContent ?? '')
    )!;
    const { left, top, width, height } = boxOf(el);
    return {
      left: left + STAMP_PADDING.x * scale,
      top: top + STAMP_PADDING.y * scale,
      width: width - 2 * STAMP_PADDING.x * scale,
      height: height - 2 * STAMP_PADDING.y * scale,
    };
  };

  describe.each([
    ['without the timeline', [] as Array<(wm: Weathermap) => void>, 600],
    ['with the timeline', [withTimeline], 600 - DEFAULT_SIZES.timelineHeight],
  ])('%s', (_, edits, roomBottom) => {
    // The timestamp's text: 10 px in from the right edge, 5 px up from the
    // room's bottom.
    const textTop = roomBottom - STAMP_PADDING.y - TIMESTAMP.height;

    test("a color scale saved at 92 % / 92 % is kept inside, then moved up off the timestamp (#620's corner)", () => {
      const { container } = renderPanel(baseMap(legendAt(92, 92), ...edits), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
      });
      const legend = legendEl(container);
      expect(overlap(boxOf(legend), timestampText(container))).toBe(false);
      // Into the right edge, as before; then up, the least distance, by the gap.
      expect(legend.style.left).toBe('470px');
      expect(legend.style.top).toBe(`${textTop - 270 - 4}px`);
    });

    test('a color scale that fits where it was put but covers the timestamp moves up off it', () => {
      const { container } = renderPanel(baseMap(legendAt(80, 50), ...edits), {
        panel: { width: 600, height: 600 },
        legend: { width: 100, height: textTop - 300 + 10 },
        timestamp: TIMESTAMP,
      });
      const legend = legendEl(container);
      expect(overlap(boxOf(legend), timestampText(container))).toBe(false);
      expect(legend.style.left).toBe('');
      expect(legend.style.top).toBe(`${300 - 10 - 4}px`);
    });

    test('a status legend saved over the timestamp moves up off it', () => {
      const { container } = renderPanel(baseMap(statusLegendAt(80, 90), ...edits), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
      });
      const status = statusEl(container);
      expect(overlap(boxOf(status), timestampText(container))).toBe(false);
      expect(status.style.top).toBe(`${textTop - 60 - 4}px`);
    });

    test('the animation legend on a narrow panel moves up off the timestamp', () => {
      const { container } = renderPanel(baseMap(withAnimation, ...edits), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
        animationLegend: ANIMATION_LEGEND,
      });
      const legend = animationEl(container);
      expect(overlap(boxOf(legend), timestampText(container))).toBe(false);
      // Its bottom was 1 % (6 px) above the room's: up to 4 px above the text.
      const up = roomBottom - 6 - (textTop - 4);
      expect(legend.style.transform).toBe(`translate(0px, -${up}px)`);
    });

    test('control: on a wide panel the animation legend stays where it was', () => {
      const { container } = renderPanel(baseMap(withAnimation, ...edits), {
        panel: { width: 1200, height: 600 },
        timestamp: TIMESTAMP,
        animationLegend: ANIMATION_LEGEND,
      });
      expect(animationEl(container).style.transform).toBe('');
      expect(overlap(boxOf(animationEl(container)), timestampText(container))).toBe(false);
    });

    test('control: with the timestamp turned off nothing moves for it', () => {
      // The animation legend ends short of the color scale in the corner, so
      // it has nothing else to move off (#544).
      const { container } = renderPanel(baseMap(legendAt(92, 92), withAnimation, withoutTimestamp, ...edits), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
        animationLegend: { width: 400, height: 46 },
      });
      expect(animationEl(container).style.transform).toBe('');
      expect(legendEl(container).style.top).toBe(`${roomBottom - 270}px`);
    });
  });

  // The animation legend's shift is worked out from where its CSS puts it,
  // read with the shift taken off, not from where the last shift left it.
  // Under a scaled ancestor a translate of N px doesn't move it N px, so
  // undoing the last shift by arithmetic never settled: each render moved it
  // further (up to 1.25 x at scale 0.8), or, in Firefox, without end, until
  // React stopped the panel with "Maximum update depth exceeded".
  describe('the animation legend is moved once, and stays', () => {
    // Its bottom is 6 px (1 %) above the room's, the text's top 21 px: up to
    // 4 px above the text.
    const up = STAMP_PADDING.y + TIMESTAMP.height + 4 - 6;

    test('under an ancestor scaled to 0.8', () => {
      const { container } = renderPanel(baseMap(withAnimation), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
        animationLegend: ANIMATION_LEGEND,
        ancestorScale: 0.8,
      });
      expect(animationEl(container).style.transform).toBe(`translate(0px, -${up}px)`);
    });

    test('under an ancestor zoomed to 1.1', () => {
      const { container } = renderPanel(baseMap(withAnimation, withTimeline), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
        animationLegend: ANIMATION_LEGEND,
        ancestorScale: 1.1,
      });
      // From wherever its CSS puts it above the bar.
      const upFromHome = up + 6 - animationLift(container, 600);
      expect(animationEl(container).style.transform).toBe(`translate(0px, -${upFromHome}px)`);
    });

    test('a sub-pixel wobble in its laid-out box does not re-render the panel without end', () => {
      // Shifts within half a pixel of the one applied are the same shift.
      const { container } = renderPanel(baseMap(withAnimation), {
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
        animationLegend: ANIMATION_LEGEND,
        wobble: 0.3,
      });
      const shift = /^translate\(0px, (-[\d.]+)px\)$/.exec(animationEl(container).style.transform);
      expect(shift).not.toBeNull();
      expect(Math.abs(parseFloat(shift![1]) + up)).toBeLessThanOrEqual(0.5);
    });
  });

  // The boxes the browser reports are on screen, and a moved legend is given
  // its left, top or translate in CSS pixels. Under a scaled ancestor the two
  // differ, so a spot worked out on screen and applied in CSS pixels landed
  // off by the scale: at 0.8 the animation legend stopped short, over the
  // timestamp's text, and a legend kept inside the panel stopped short of its
  // edge. Each one lands exactly where it does on an unscaled panel: its CSS
  // position is the same, and on screen it is the gap, scaled, from what it
  // keeps clear of.
  describe.each([
    ['scaled to 0.8', 0.8],
    ['zoomed to 1.1', 1.1],
  ])('under an ancestor %s, every moved legend lands where it should', (_, scale) => {
    const GAP = 4;
    describe.each([
      ['without the timeline', [] as Array<(wm: Weathermap) => void>, 600],
      ['with the timeline', [withTimeline], 600 - DEFAULT_SIZES.timelineHeight],
    ])('%s', (__, edits, roomBottom) => {
      const textTop = roomBottom - STAMP_PADDING.y - TIMESTAMP.height;
      const layout = (more: Partial<Layout> = {}): Layout => ({
        panel: { width: 600, height: 600 },
        timestamp: TIMESTAMP,
        ancestorScale: scale,
        ...more,
      });

      test('the color scale, kept inside the panel and then moved up off the timestamp', () => {
        const { container } = renderPanel(baseMap(legendAt(92, 92), ...edits), layout());
        const legend = legendEl(container);
        expect([legend.style.left, legend.style.top]).toEqual(['470px', `${textTop - 270 - GAP}px`]);
        const onScreen = boxOf(legend);
        const text = timestampText(container, scale);
        expect(overlap(onScreen, text)).toBe(false);
        expect(text.top - (onScreen.top + onScreen.height)).toBeCloseTo(GAP * scale, 6);
        // And it ends on the panel's right edge.
        expect(onScreen.left + onScreen.width).toBeCloseTo(600 * scale, 6);
      });

      test('the status legend, moved up off the timestamp', () => {
        const { container } = renderPanel(baseMap(statusLegendAt(80, 90), ...edits), layout());
        const status = statusEl(container);
        expect(status.style.top).toBe(`${textTop - 60 - GAP}px`);
        const onScreen = boxOf(status);
        const text = timestampText(container, scale);
        expect(overlap(onScreen, text)).toBe(false);
        expect(text.top - (onScreen.top + onScreen.height)).toBeCloseTo(GAP * scale, 6);
      });

      test('the animation legend, moved up off the timestamp', () => {
        const { container } = renderPanel(
          baseMap(withAnimation, ...edits),
          layout({ animationLegend: ANIMATION_LEGEND })
        );
        const legend = animationEl(container);
        // Up from wherever its CSS puts it: 6 px (1 %) above the room's
        // bottom, or above the bar as the panel measured it.
        const up = roomBottom - animationLift(container, 600) - (textTop - GAP);
        expect(legend.style.transform).toBe(`translate(0px, -${up}px)`);
        const onScreen = boxOf(legend);
        const text = timestampText(container, scale);
        expect(overlap(onScreen, text)).toBe(false);
        expect(text.top - (onScreen.top + onScreen.height)).toBeCloseTo(GAP * scale, 6);
      });
    });

    // A spot read a hair either side of a 1/64 px step from one render to the
    // next is the same spot: compared exactly, the status legend's spot
    // flipped on every render and React stopped the panel with "Maximum
    // update depth exceeded" (Chromium and WebKit, scale 0.8).
    test('float noise in a moved legend does not re-render the panel without end', () => {
      const wm = baseMap(legendAt(95, 10), statusLegendAt(85, 5));
      const layout = { panel: { width: 600, height: 600 }, ancestorScale: scale, jitter: 3e-5 };
      let container: HTMLElement | undefined;
      expect(() => ({ container } = renderPanel(wm, layout))).not.toThrow();
      // Moved left of the color scale, which was kept inside the panel.
      const left = parseFloat(statusEl(container!).style.left);
      expect(Math.abs(left - (470 - 120 - 4))).toBeLessThanOrEqual(0.5);
    });

    test('a status legend squeezed against the right edge moves left to it, at its own size (#620)', () => {
      const { container } = renderPanel(baseMap(statusLegendAt(85, 5)), {
        panel: { width: 600, height: 600 },
        ancestorScale: scale,
      });
      const status = statusEl(container);
      expect(status.style.left).toBe('480px');
      const onScreen = boxOf(status);
      expect(onScreen.left + onScreen.width).toBeCloseTo(600 * scale, 6);
      expect(onScreen.width).toBeCloseTo(120 * scale, 6);
    });
  });

  test('control: a map whose legends are clear of the timestamp renders exactly as before', () => {
    // The animation legend only above the bar (#677), the others untouched.
    const { container } = renderPanel(baseMap(legendAt(2, 2), statusLegendAt(70, 70), withAnimation, withTimeline), {
      panel: { width: 1200, height: 600 },
      timestamp: TIMESTAMP,
      animationLegend: ANIMATION_LEGEND,
    });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(statusEl(container).getAttribute('style')).toBeNull();
    expect(animationEl(container).getAttribute('style')).toBe(`bottom: calc(1% + ${DEFAULT_SIZES.timelineHeight}px);`);
  });
});

// The legend stack of scale profiles (#469) and the legends placed around it
// (#620, #711) used to be worked out by two passes after each render, each
// reading what the other last did: the stack ended above the animation legend
// where it showed, and the animation legend moved off the stack where it
// showed. On some layouts the two chased each other: the animation legend
// went up above the stack and the stack moved up off it, so the animation
// legend could drop back, so the stack dropped back, and so on, until React
// gave up ("Maximum update depth exceeded"). The stack is now fitted inside
// the placement, from where everything sits before it is moved.
describe('the legend stack and the legends around it settle (#711)', () => {
  const withAnimation = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
  };
  // Every link on one profile: the stack shows that profile's block alone.
  const withProfile = (wm: Weathermap) => {
    wm.scaleProfiles = [{ id: 'rx', name: 'Rx', mode: 'value', unit: 'dBm', signedValues: true, thresholds: [] }];
    wm.links.forEach((link) => (link.scaleProfile = 'rx'));
  };
  const stackEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
  const animationEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
  const timestampText = (container: HTMLElement): Box => {
    const el = Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(
      (e) => e.childElementCount === 0 && STAMP.test(e.textContent ?? '')
    )!;
    const b = boxOf(el);
    return {
      left: b.left + STAMP_PADDING.x,
      top: b.top + STAMP_PADDING.y,
      width: b.width - 2 * STAMP_PADDING.x,
      height: b.height - 2 * STAMP_PADDING.y,
    };
  };
  // A 600 x 600 panel; the profile block, 134 x 140, saved at 80 % / 60 %,
  // runs past the right edge, so the stack moves 22 px left; the status
  // legend at 70 % / 70 % is under it; the animation legend, along the
  // bottom, runs under the timestamp and the stack.
  const layout: Layout = {
    panel: { width: 600, height: 600 },
    stack: { block: { width: 134, height: 140 }, content: 140 },
    statusLegend: { maxContent: 142.75, minContent: 90, height: 68, wrappedHeight: 100 },
    animationLegend: { width: 474.63, height: 50 },
    timestamp: { width: 110.54, height: 14 },
  };
  const map = () => baseMap(legendAt(80, 60), statusLegendAt(70, 70), withAnimation, withProfile);

  test('it renders, and nothing covers anything', () => {
    const { container } = renderPanel(map(), layout);
    const boxes = {
      stack: boxOf(stackEl(container)),
      status: boxOf(statusEl(container)),
      animation: boxOf(animationEl(container)),
      timestamp: timestampText(container),
    };
    const names = Object.keys(boxes) as Array<keyof typeof boxes>;
    const covering = names.flatMap((a, i) =>
      names.slice(i + 1).flatMap((b) => (overlap(boxes[a], boxes[b]) ? [`${a} over ${b}`] : []))
    );
    expect(covering).toEqual([]);
    // Inside the panel.
    Object.values(boxes).forEach((box) => {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.left + box.width).toBeLessThanOrEqual(600);
      expect(box.top + box.height).toBeLessThanOrEqual(600);
    });
  });

  test('the stack stays where it was put: not moved up off where the animation legend no longer is', () => {
    const { container } = renderPanel(map(), layout);
    // Moved left to fit the panel, not up: the status legend and the
    // animation legend keep clear of it instead.
    expect(stackEl(container).style.transform).toBe('translate(-22px, 0px)');
    expect(statusEl(container).style.top).toBe(`${360 + 140 + 4}px`);
    // The animation legend goes up above the stack, to y 306: there it lies
    // over the map's two nodes (their boxes from y 291 to 309), so it goes
    // on up above them too (#557).
    expect(animationEl(container).style.transform).toBe(`translate(0px, ${291 - 4 - 50 - 544}px)`);
  });

  test('control: the stack still ends above where the animation legend is moved to, as before', () => {
    // A taller stack at 60 % / 30 %, down to 8 px above the animation legend,
    // which is 8 px under the timestamp's text and can't move left off it:
    // it moves up, the stack ends 8 px above it there.
    const { container } = renderPanel(baseMap(legendAt(60, 30), withAnimation, withProfile), {
      ...layout,
      stack: { block: { width: 134, height: 140 }, content: 400 },
      animationLegend: { width: 481.5, height: 50 },
    });
    expect(animationEl(container).style.transform).toBe(`translate(0px, ${581 - 4 - 50 - 544}px)`);
    expect(stackEl(container).style.maxHeight).toBe(`${527 - 8 - 180}px`);
    expect(overlap(boxOf(stackEl(container)), boxOf(animationEl(container)))).toBe(false);
  });

  test('a render more changes nothing', () => {
    const { container, rerenderAt } = renderPanel(map(), layout);
    const styles = () =>
      [stackEl(container), statusEl(container), animationEl(container)].map((el) => el.getAttribute('style'));
    const before = styles();
    rerenderAt(layout.panel);
    expect(styles()).toEqual(before);
  });

  // Where the legends go depends on the layout alone, not on how the panel
  // got there. On a 420 x 300 panel the first render is drawn before the
  // timeline bar's height is known (#717), and a placement that started from
  // where the last one left the animation legend ended elsewhere than one
  // after a resize: up above the status legend, with the stack squeezed
  // above it, against just above the bar.
  test('the same spots however the panel got to its size: first drawn there, or resized to it', () => {
    const small: Layout = {
      panel: { width: 420, height: 300 },
      timelineHeight: 36,
      stack: { block: { width: 134, height: 140 }, content: 140 },
      statusLegend: { maxContent: 142.75, minContent: 90, height: 68, wrappedHeight: 100 },
      animationLegend: { width: 415.81, height: 68 },
      timestamp: { width: 113, height: 14 },
    };
    const smallMap = () =>
      baseMap(legendAt(80, 60), statusLegendAt(70, 70), withAnimation, withProfile, withTimeline, designedFor(420));
    const styles = (container: HTMLElement) =>
      [stackEl(container), statusEl(container), animationEl(container)].map((el) => el.getAttribute('style'));
    const first = renderPanel(smallMap(), small);
    const drawnThere = styles(first.container);
    first.unmount();
    restoreLayout?.();
    const resized = renderPanel(smallMap(), { ...small, panel: { width: 700, height: 300 } });
    resized.rerenderAt(small.panel);
    expect(styles(resized.container)).toEqual(drawnThere);
    // Just above the bar, off the timestamp; the stack above the animation
    // legend, its block in full.
    expect(drawnThere[2]).toBe('bottom: calc(1% + 36px); transform: translate(0px, -20px);');
    expect(stackEl(resized.container).style.maxHeight).toBe('140px');
  });

  // Fitting the stack in passes reads its box after each fit. A pass that
  // let it be taller had the browser scroll it back as far as it could then
  // scroll, and a later pass that made it shorter again didn't scroll it
  // forward: each render (a hover, say) took a scrolled stack back.
  test('a render keeps where the stack is scrolled to', () => {
    // The stack at 60 % / 30 %, its blocks 400 px, ends 8 px above the
    // animation legend, moved up off the timestamp: 339 px tall.
    const tall: Layout = {
      ...layout,
      stack: { block: { width: 134, height: 140 }, content: 400 },
      animationLegend: { width: 481.5, height: 50 },
    };
    const { container, rerenderAt } = renderPanel(baseMap(legendAt(60, 30), withAnimation, withProfile), tall);
    expect(stackEl(container).style.maxHeight).toBe('339px');
    // Scrolled to its end.
    stackEl(container).scrollTop = 400 - 339;
    rerenderAt(tall.panel);
    expect(stackEl(container).scrollTop).toBe(400 - 339);
  });
});

// A safety net. A layout that still never settles, here a status legend
// whose width reads 3 px less where it was last put and 3 px more where it
// is put then, so at the right edge it is kept inside at one spot and then
// the other, stops being moved after a few renders, and the panel renders.
// It is held only for that turn of the event loop: a later render places the
// legends again.
test('a legend that never settles stops moving after a few renders, and the panel renders (#711)', async () => {
  let renders = 0;
  const onRender = () => renders++;
  const wm = baseMap(statusLegendAt(95, 10));
  restoreLayout = fakeLayout(wm, { panel: { width: 600, height: 600 }, flicker: { by: 3, at: 480 } });
  const panel = () => (
    <React.Profiler id="panel" onRender={onRender}>
      <WeathermapPanel {...panelProps(wm, 600, 600)} />
    </React.Profiler>
  );
  const { container, rerender } = render(panel());
  expect(renders).toBeLessThanOrEqual(12);
  // Kept inside, at one of its two spots: 120 px wide, give or take 3.
  const left = parseFloat(statusEl(container).style.left);
  expect([600 - 123, 600 - 117]).toContainEqual(left);

  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  wm.settings.statusLegend!.position = { x: 50, y: 50 };
  rerender(panel());
  expect(statusEl(container).style.left).toBe('');
});

// The safety net counts renders in a row only: a legend moved again and
// again, by one resize after another, is placed every time.
test('control: a legend is placed again on every resize, however many (#711)', () => {
  const { container, rerenderAt } = renderPanel(baseMap(legendAt(91, 10)), { panel: { width: 600, height: 600 } });
  for (let i = 0; i < 12; i++) {
    rerenderAt({ width: 1728, height: 600 });
    expect(legendEl(container).style.left).toBe('');
    rerenderAt({ width: 600, height: 600 });
    expect(legendEl(container).style.left).toBe(`${600 - 130}px`);
  }
});

// The overlays along the bottom keep off each other (#544). On a small panel
// (the edit preview, a half-width dashboard) the animation legend ran under a
// legend placed low on the left, and the timestamp stayed under a legend
// with no room to move off it. The animation legend now keeps clear of every
// other overlay, as it keeps clear of the timestamp (#711); the timestamp
// moves only as a last resort; one mechanism places them all.
describe('the overlays along the bottom keep off each other (#544)', () => {
  const TIMESTAMP = { width: 113, height: 16 };
  const withAnimation = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
  };
  const withoutTimestamp = (wm: Weathermap) => {
    wm.settings.panel.showTimestamp = false;
  };
  const animationEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
  const timestampEl = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(
      (e) => e.childElementCount === 0 && STAMP.test(e.textContent ?? '')
    );
  // The timestamp's text, inside its padding, where it shows on screen (the
  // fake layout lays it out with its translate), under a scaled ancestor too.
  const timestampText = (container: HTMLElement, scale = 1): Box => {
    const b = boxOf(timestampEl(container)!);
    const [x, y] = [STAMP_PADDING.x * scale, STAMP_PADDING.y * scale];
    return { left: b.left + x, top: b.top + y, width: b.width - 2 * x, height: b.height - 2 * y };
  };

  // Recorded before the change (on the branch it applies to, in #696's
  // timestamp format). Don't re-record them for a change to this feature.
  describe('maps where nothing collides render exactly as before', () => {
    const cases: Array<[string, () => Weathermap, Layout, string | undefined]> = [
      [
        'legend top-left, timestamp in the corner',
        () => baseMap(legendAt(2, 2)),
        { panel: { width: 800, height: 600 }, timestamp: TIMESTAMP },
        undefined,
      ],
      [
        'animation legend and timestamp side by side on a wide panel',
        () => baseMap(withAnimation),
        { panel: { width: 1200, height: 600 }, timestamp: TIMESTAMP, animationLegend: { width: 470, height: 44 } },
        undefined,
      ],
      [
        'legend placed low on the left, with room for both below it',
        () => baseMap(legendAt(1, 58), withAnimation),
        { panel: { width: 1100, height: 1000 }, timestamp: TIMESTAMP, animationLegend: { width: 470, height: 44 } },
        undefined,
      ],
      [
        'timeline bar with the timestamp and the animation legend above it',
        () => baseMap(withAnimation, withTimeline),
        { panel: { width: 1200, height: 600 }, timestamp: TIMESTAMP, animationLegend: { width: 470, height: 44 } },
        undefined,
      ],
      [
        'status legend top-right',
        () => baseMap(statusLegendAt(80, 2), withAnimation),
        { panel: { width: 800, height: 600 }, timestamp: TIMESTAMP, animationLegend: { width: 470, height: 44 } },
        undefined,
      ],
      [
        'timestamp off, animation legend on a narrow panel',
        () => baseMap(withAnimation, withoutTimestamp),
        { panel: { width: 600, height: 400 }, timestamp: TIMESTAMP, animationLegend: { width: 470, height: 44 } },
        undefined,
      ],
      [
        'a query error notice at the top, the overlays at the bottom',
        () => baseMap(withAnimation),
        {
          panel: { width: 1200, height: 600 },
          timestamp: TIMESTAMP,
          animationLegend: { width: 470, height: 44 },
          dataNotice: { width: 300, height: 60 },
        },
        'Datasource Prometheus was not found',
      ],
    ];

    test.each(cases)('%s', (_, map, layout, queryError) => {
      const { container } = renderPanel(map(), layout, queryError);
      expect(panelSnapshot(container)).toMatchSnapshot();
      expect(timestampEl(container)?.style.transform ?? '').toBe('');
      expect(animationEl(container)?.style.transform ?? '').toBe('');
    });
  });

  test('a legend placed low on the left covers the animation legend: it moves right, clear of it and the timestamp', () => {
    const { container } = renderPanel(baseMap(legendAt(1, 50), withAnimation), {
      panel: { width: 800, height: 500 },
      timestamp: TIMESTAMP,
      animationLegend: { width: 470, height: 44 },
    });
    const legend = boxOf(legendEl(container));
    const anim = boxOf(animationEl(container));
    // Kept inside the panel (#620), the legend runs from x 8 to 138: the
    // animation legend moves right of it, by the gap, along the bottom.
    expect(animationEl(container).style.transform).toBe(`translate(${8 + 130 + 4 - 8}px, 0px)`);
    expect(overlap(anim, legend)).toBe(false);
    expect(overlap(anim, timestampText(container))).toBe(false);
    // The legend, placed by the user, doesn't move for it.
    expect(legendEl(container).style.left).toBe('');
  });

  test('a status legend over the animation legend: it moves clear of it', () => {
    const { container } = renderPanel(baseMap(statusLegendAt(5, 85), withAnimation), {
      panel: { width: 800, height: 500 },
      timestamp: TIMESTAMP,
      animationLegend: { width: 470, height: 44 },
    });
    const anim = boxOf(animationEl(container));
    expect(animationEl(container).style.transform).not.toBe('');
    expect(overlap(anim, boxOf(statusEl(container)))).toBe(false);
    expect(overlap(anim, timestampText(container))).toBe(false);
  });

  test('the animation legend never moves onto the query error notice', () => {
    // A short panel: just above the timestamp, where it would go, is the
    // notice; there is no other free spot, so it stays.
    const { container } = renderPanel(
      baseMap(withAnimation),
      {
        panel: { width: 600, height: 120 },
        timestamp: TIMESTAMP,
        animationLegend: { width: 560, height: 44 },
        dataNotice: { width: 300, height: 60 },
      },
      'Datasource Prometheus was not found'
    );
    const notice = boxOf(container.querySelector<HTMLElement>('[data-testid="weathermap-data-notice"]')!);
    expect(overlap(boxOf(animationEl(container)), notice)).toBe(false);
  });

  test('control: with the timestamp off, the animation legend still never moves onto the notice', () => {
    // A 500 x 210 status legend low on the left covers it. Every spot above
    // the status legend is on the notice (x 150 to 450, y 8 to 68), and
    // right of it there is no room: it stays.
    const { container } = renderPanel(
      baseMap(legendAt(80, 2), statusLegendAt(1, 30), withAnimation, withoutTimestamp),
      {
        panel: { width: 600, height: 300 },
        timestamp: TIMESTAMP,
        legend: { width: 100, height: 40 },
        statusLegend: { maxContent: 500, minContent: 300, height: 210, wrappedHeight: 210 },
        animationLegend: { width: 300, height: 44 },
        dataNotice: { width: 300, height: 60 },
      },
      'Datasource Prometheus was not found'
    );
    const notice = boxOf(container.querySelector<HTMLElement>('[data-testid="weathermap-data-notice"]')!);
    expect(overlap(boxOf(animationEl(container)), notice)).toBe(false);
    expect(animationEl(container).getAttribute('style')).toBeNull();
  });

  test('with the timestamp off, a legend placed low on the left still moves the animation legend', () => {
    const { container } = renderPanel(baseMap(legendAt(1, 50), withAnimation, withoutTimestamp), {
      panel: { width: 800, height: 500 },
      timestamp: TIMESTAMP,
      animationLegend: { width: 470, height: 44 },
    });
    expect(animationEl(container).style.transform).toBe(`translate(${8 + 130 + 4 - 8}px, 0px)`);
    expect(overlap(boxOf(animationEl(container)), boxOf(legendEl(container)))).toBe(false);
  });

  test('the stack of scale profile blocks counts as the color scale does: the animation legend keeps clear of it, and it ends above the animation legend', () => {
    // A status legend low on the left covers the animation legend. Straight
    // up, above the status legend, is the stack: it goes right of the status
    // legend instead, as far up as keeps it off the timestamp's text (from
    // y 379). The stack ends above where it goes (#469), its first block
    // (100 px) in full.
    const withProfile = (wm: Weathermap) => {
      wm.scaleProfiles = [{ id: 'rx', name: 'Rx', mode: 'value', unit: 'dBm', signedValues: true, thresholds: [] }];
      wm.links.forEach((link) => (link.scaleProfile = 'rx'));
    };
    const { container } = renderPanel(baseMap(legendAt(25, 50), statusLegendAt(1, 80), withAnimation, withProfile), {
      panel: { width: 640, height: 400 },
      timestamp: TIMESTAMP,
      animationLegend: { width: 470, height: 44 },
      stack: { block: { width: 150, height: 100 }, content: 100 },
    });
    const boxes = {
      stack: boxOf(container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!),
      status: boxOf(statusEl(container)),
      animation: boxOf(animationEl(container)),
      timestamp: timestampText(container),
    };
    expect(animationEl(container).style.transform).toBe(`translate(${120 + 4}px, ${379 - 4 - 44 - (396 - 44)}px)`);
    expect(boxes.stack.top + boxes.stack.height).toBeLessThanOrEqual(boxes.animation.top - 8);
    expect(boxes.stack.height).toBe(100);
    const names = Object.keys(boxes) as Array<keyof typeof boxes>;
    const covering = names.flatMap((a, i) =>
      names.slice(i + 1).flatMap((b) => (overlap(boxes[a], boxes[b]) ? [`${a} over ${b}`] : []))
    );
    expect(covering).toEqual([]);
  });

  // A 210 x 190 legend on a 300 x 200 panel, from x 90 to the right edge:
  // too tall to go above the timestamp's text, too wide to go left of it.
  test.each([
    ['', 1],
    [', under a scaled ancestor, in CSS pixels', 0.8],
  ])('a legend with no room to move off the timestamp: the timestamp moves off it, along the bottom%s', (_, scale) => {
    const { container } = renderPanel(baseMap(legendAt(30, 5), designedFor(300)), {
      panel: { width: 300, height: 200 },
      legend: { width: 210, height: 190 },
      timestamp: { width: 80, height: 15 },
      ancestorScale: scale,
    });
    const legend = boxOf(legendEl(container));
    expect(legendEl(container).getAttribute('style')).toBeNull();
    // Its text, from x 210, goes left of the legend, by the gap.
    expect(timestampEl(container)!.style.transform).toBe(`translate(${90 - 4 - 80 - 210}px, 0px)`);
    expect(overlap(timestampText(container, scale), legend)).toBe(false);
  });

  test('the timestamp moved into the column of the stack of scale profile blocks: the stack ends above it, as in its corner', () => {
    // A 205 x 185 status legend from x 90 covers the timestamp's text and
    // has no room to move off it: the timestamp moves left of it, along the
    // bottom, under the stack (x 3 to 83, from y 10, its blocks 160 px).
    const withProfile = (wm: Weathermap) => {
      wm.scaleProfiles = [{ id: 'rx', name: 'Rx', mode: 'value', unit: 'dBm', signedValues: true, thresholds: [] }];
      wm.links.forEach((link) => (link.scaleProfile = 'rx'));
    };
    const layout: Layout = {
      panel: { width: 300, height: 200 },
      timestamp: { width: 80, height: 15 },
      statusLegend: { maxContent: 205, minContent: 150, height: 185, wrappedHeight: 185 },
      stack: { block: { width: 80, height: 60 }, content: 160 },
    };
    const { container, rerenderAt } = renderPanel(
      baseMap(legendAt(1, 5), statusLegendAt(30, 5), withProfile, designedFor(300)),
      layout
    );
    const stackEl = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    expect(timestampEl(container)!.style.transform).toBe(`translate(${90 - 4 - 80 - 210}px, 0px)`);
    // The stack ends 8 px above the timestamp, its padding included (from
    // y 200 - 25), as it does above the timestamp in its corner.
    expect(stackEl.style.maxHeight).toBe(`${175 - 8 - 10}px`);
    const boxes = { stack: boxOf(stackEl), status: boxOf(statusEl(container)), timestamp: timestampText(container) };
    expect(overlap(boxes.stack, boxes.timestamp)).toBe(false);
    expect(overlap(boxes.status, boxes.timestamp)).toBe(false);
    // Settled: a render more changes nothing.
    const styles = () => [stackEl, statusEl(container), timestampEl(container)!].map((el) => el.getAttribute('style'));
    const before = styles();
    rerenderAt(layout.panel);
    expect(styles()).toEqual(before);
  });

  test('control: the timestamp stays where it is when a legend moved off it', () => {
    const { container } = renderPanel(baseMap(legendAt(92, 92)), {
      panel: { width: 600, height: 600 },
      timestamp: TIMESTAMP,
    });
    expect(legendEl(container).style.top).not.toBe('');
    expect(timestampEl(container)!.getAttribute('style')).toBeNull();
  });
});

// The legends keep clear of what the map draws (#557): its nodes, links,
// value pills and port labels. A legend is placed at a saved percentage of
// the panel at its own pixel size, so one saved beside the map on a wide
// panel lay over it on a smaller one, and nothing moved it. Now one that
// covers some of the map moves the least distance to a spot clear of it; one
// that covers none stays exactly where it was (the snapshots above, recorded
// on main, still hold).
//
// The testData map on a 600 x 600 panel is drawn at its own size, so panel
// pixels are map units: Node A's box is x 187 to 213, y 291 to 309, Node B's
// x 387 to 413; the link between them runs along y 300, 8 px wide, with its
// arrowheads meeting at x 300; its value pills are x 251.3 to 266.8 and
// x 333.2 to 348.7, y 292 to 308. What a legend covers is read from the
// markup, by the same boxes the saved-map check uses (test/legendBoxes.ts),
// not from what the panel worked out.
describe('the legends keep clear of the map content (#557)', () => {
  const PANEL = { width: 600, height: 600 };
  const withAnimation = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
  };
  const animationEl = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
  // A legend saved with its top-left corner at this pixel of the 600 x 600 panel.
  const legendAtPx = (left: number, top: number) => legendAt((left / 600) * 100, (top / 600) * 100);
  const statusLegendAtPx = (left: number, top: number) => statusLegendAt((left / 600) * 100, (top / 600) * 100);
  // What the legends cover of the map as drawn, by the markup: `name × what`.
  const covered = (container: HTMLElement, mapArea = PANEL) => {
    const svg = mapSvg(container)!;
    const legends = [
      { name: 'color scale', el: legendEl(container) },
      { name: 'status legend', el: statusEl(container) },
      { name: 'animation legend', el: animationEl(container) },
    ].flatMap(({ name, el }) => (el ? [{ name, box: boxOf(el) }] : []));
    return legendProblems(mapContent(svg), legends, mapFit(svg, mapArea, false)).map((p) => p.key);
  };
  beforeEach(() => clearOfContentMock.mockClear());

  test('a color scale saved clear of the map has no style at all, and covers nothing', () => {
    // From y 12 to 282: 9 px above the nodes.
    const { container, rerenderAt } = renderPanel(baseMap(legendAtPx(150, 12)), { panel: PANEL });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(covered(container)).toEqual([]);
    rerenderAt(PANEL);
    expect(legendEl(container).getAttribute('style')).toBeNull();
  });

  test.each([
    ['', 1],
    [', under a scaled ancestor, in CSS pixels', 0.8],
  ])('a color scale saved over a node moves the least distance clear of it: only its top, down%s', (_, scale) => {
    // 130 x 100 at (150, 260): over Node A, the link and a value pill. Down
    // to the gap under Node A is 53 px; up is 73, left 97.
    const { container } = renderPanel(baseMap(legendAtPx(150, 260)), {
      panel: PANEL,
      legend: { width: 130, height: 100 },
      ancestorScale: scale,
    });
    expect(legendEl(container).style.top).toBe(`${309 + 4}px`);
    expect(legendEl(container).style.left).toBe('');
    // Under the scaled ancestor the fake layout reports boxes on screen.
    const box = boxOf(legendEl(container));
    expect(box.top / scale).toBeCloseTo(313, 6);
    expect(box.left / scale).toBeCloseTo(150, 6);
  });

  test('before it moved it covered the node, the link and the pill; after, nothing', () => {
    const { container } = renderPanel(baseMap(legendAtPx(150, 260)), {
      panel: PANEL,
      legend: { width: 130, height: 100 },
    });
    expect(covered(container)).toEqual([]);
    // Where it was saved, by the same check: what the move is for.
    const svg = mapSvg(container)!;
    const saved = [{ name: 'color scale', box: { left: 150, top: 260, width: 130, height: 100 } }];
    expect(legendProblems(mapContent(svg), saved, mapFit(svg, PANEL, false)).map((p) => p.key)).toEqual([
      'color scale × link "Node A–Node B"',
      'color scale × node "Node A"',
      'color scale × value "n/a"',
    ]);
  });

  test('over a link alone, between its pills: it moves off the line, the gap from its edge', () => {
    // 60 x 60 at (270, 270): over the link's line and its arrowheads (y 296
    // to 304), and 3 px from each pill (y 292 to 308), nearer than the gap,
    // which it keeps from them too once it moves. Up to the gap above the
    // pills is 42 px, as far as down: a tie goes up.
    const { container } = renderPanel(baseMap(legendAtPx(270, 270)), {
      panel: PANEL,
      legend: { width: 60, height: 60 },
    });
    const box = boxOf(legendEl(container));
    expect(legendEl(container).style.top).not.toBe('');
    expect(covered(container)).toEqual([]);
    // Above the line or below it, at least the gap from its edge.
    expect(box.top + 60 <= 296 - 4 || box.top >= 304 + 4).toBe(true);
    expect(box).toEqual({ left: 270, top: 292 - 4 - 60, width: 60, height: 60 });
    expect(legendEl(container).style.left).toBe('');
  });

  test('over an arrowhead alone, wider than its line: it moves off the arrowhead', () => {
    // Arrowheads 24 px wide on the 8 px line: y 288 to 312, where they meet
    // at x 288 to 312. 40 x 40 at (274, 262): what it paints ends at y 292,
    // 4 px over the top of A's arrowhead and above the line (from y 296),
    // 7 px from the nearer pill. Up, to the gap above the arrowhead.
    const wideArrows = (wm: Weathermap) => {
      wm.links.forEach((link) => {
        link.arrows = { ...link.arrows, width: 24 };
      });
    };
    const { container } = renderPanel(baseMap(legendAtPx(274, 262), wideArrows), {
      panel: PANEL,
      legend: { width: 40, height: 40 },
    });
    expect(legendEl(container).style.top).toBe(`${288 - 4 - 40}px`);
    expect(legendEl(container).style.left).toBe('');
    expect(covered(container)).toEqual([]);
    restoreLayout?.();
    // The line alone, with the arrowheads as wide as it is, does not move it.
    const narrow = renderPanel(baseMap(legendAtPx(274, 262)), { panel: PANEL, legend: { width: 40, height: 40 } });
    expect(legendEl(narrow.container).getAttribute('style')).toBeNull();
  });

  test('over a value pill alone: it moves off the pill', () => {
    // 40 x 40 at (240, 266): what it paints, inside its 10 px of padding,
    // ends at y 296, 4 px over the top of the pill (from y 292) and not over
    // the link's line (from y 296). Up, to the gap above the pill.
    const { container } = renderPanel(baseMap(legendAtPx(240, 266)), {
      panel: PANEL,
      legend: { width: 40, height: 40 },
    });
    expect(legendEl(container).style.top).toBe(`${292 - 4 - 40}px`);
    expect(legendEl(container).style.left).toBe('');
    expect(covered(container)).toEqual([]);
  });

  test('content under its unpainted padding alone does not move it; with a background, the padding is painted, and it does', () => {
    // 40 x 40 at (240, 254): its last 2 px over the top of the pill (from
    // y 292). The color scale has 10 px of padding and no background: what
    // it paints ends at y 284, and hides none of the pill.
    const bare = renderPanel(baseMap(legendAtPx(240, 254)), { panel: PANEL, legend: { width: 40, height: 40 } });
    expect(legendEl(bare.container).getAttribute('style')).toBeNull();
    restoreLayout?.();
    // With a background color its whole box is painted: 2 px of the pill
    // are under it. Up, to the gap above the pill.
    const withBackground = (wm: Weathermap) => {
      wm.settings.scale.backgroundColor = '#222222';
    };
    const filled = renderPanel(baseMap(legendAtPx(240, 254), withBackground), {
      panel: PANEL,
      legend: { width: 40, height: 40 },
    });
    expect(legendEl(filled.container).style.top).toBe(`${292 - 4 - 40}px`);
    expect(legendEl(filled.container).style.left).toBe('');
    expect(covered(filled.container)).toEqual([]);
  });

  test('over a port label alone: it moves off the label', () => {
    const withPortLabels = (wm: Weathermap) => {
      wm.links[0].sides.A.portLabel = 'xe-0/0/1';
      wm.links[0].sides.Z.portLabel = 'xe-0/0/2';
    };
    // Where the A side's port label is drawn, from a first render.
    const first = renderPanel(baseMap(withPortLabels, legendAtPx(20, 20)), {
      panel: PANEL,
      legend: { width: 40, height: 40 },
    });
    const port = mapContent(mapSvg(first.container)!).boxes.find((b) => b.kind === 'port')!;
    const [x1, x2] = [Math.min(...port.corners.map((c) => c.x)), Math.max(...port.corners.map((c) => c.x))];
    const [y1, y2] = [Math.min(...port.corners.map((c) => c.y)), Math.max(...port.corners.map((c) => c.y))];
    first.unmount();
    restoreLayout?.();
    // A 10 x 10 legend with its last 2 px over the label's top edge, in the
    // middle of the label: over nothing else.
    const left = (x1 + x2) / 2 - 5;
    const { container } = renderPanel(baseMap(withPortLabels, legendAtPx(left, y1 - 8)), {
      panel: PANEL,
      legend: { width: 10, height: 10 },
    });
    const svg = mapSvg(container)!;
    const saved = [{ name: 'color scale', box: { left, top: y1 - 8, width: 10, height: 10 } }];
    expect(legendProblems(mapContent(svg), saved, mapFit(svg, PANEL, false)).map((p) => p.key)).toEqual([
      'color scale × port "xe-0/0/1"',
    ]);
    expect(covered(container)).toEqual([]);
    // Up, to the gap above the label.
    const box = boxOf(legendEl(container));
    expect(y2).toBeGreaterThan(y1);
    expect(box.left).toBeCloseTo(left, 6);
    expect(box.top).toBeCloseTo(y1 - 4 - 10, 6);
  });

  test('the status legend over a node moves the least clear of it', () => {
    // 120 x 60 at (150, 260): up to the gap above Node A is 33 px.
    const { container } = renderPanel(baseMap(legendAtPx(450, 12), statusLegendAtPx(150, 260)), { panel: PANEL });
    expect(statusEl(container).style.top).toBe(`${291 - 4 - 60}px`);
    expect(statusEl(container).style.left).toBe('');
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(covered(container)).toEqual([]);
  });

  test('the status legend keeps clear of the color scale as it moves off a node', () => {
    // The color scale, 130 x 100, just above where the status legend would
    // go: so the status legend goes down, under the node, instead.
    const { container } = renderPanel(baseMap(legendAtPx(150, 150), statusLegendAtPx(150, 260)), {
      panel: PANEL,
      legend: { width: 130, height: 100 },
    });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(statusEl(container).style.top).toBe(`${309 + 4}px`);
    expect(overlap(boxOf(legendEl(container)), boxOf(statusEl(container)))).toBe(false);
    expect(covered(container)).toEqual([]);
  });

  test('the animation legend over the nodes moves up off them, by a shift', () => {
    // Both nodes low on the map, at y 570: under the animation legend,
    // which is 400 x 50 from (6, 544). Up, to the gap above the nodes.
    const low = (wm: Weathermap) => wm.nodes.forEach((node) => (node.position = [node.position[0], 570]));
    const { container } = renderPanel(baseMap(low, withAnimation, legendAtPx(450, 12)), {
      panel: PANEL,
      animationLegend: { width: 400, height: 50 },
    });
    expect(animationEl(container).style.transform).toBe(`translate(0px, ${561 - 4 - 50 - 544}px)`);
    expect(covered(container)).toEqual([]);
    // Control: with the nodes where they were, it has no shift.
    restoreLayout?.();
    const control = renderPanel(baseMap(withAnimation, legendAtPx(450, 12)), {
      panel: PANEL,
      animationLegend: { width: 400, height: 50 },
    });
    expect(animationEl(control.container).style.transform).toBe('');
  });

  test('a legend with no clear spot in the panel stays where it was saved, with no style', () => {
    // 400 x 400: anywhere it fits in the panel it lies over the link.
    const { container } = renderPanel(baseMap(legendAtPx(100, 100)), {
      panel: PANEL,
      legend: { width: 400, height: 400 },
    });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(covered(container)).not.toEqual([]);
  });

  test('it never moves under the timeline bar', () => {
    // The bar takes the panel's last 46 px, so the map is drawn in the
    // 600 x 600 above it. 130 x 290 at (150, 290): what it paints, from
    // y 300, is 9 px over Node A's bottom. Down would end at y 603, under
    // the bar: so left of Node A.
    const tall = { width: 600, height: 646 };
    const saved = legendAt((150 / tall.width) * 100, (290 / tall.height) * 100);
    const { container } = renderPanel(baseMap(withTimeline, saved), {
      panel: tall,
      legend: { width: 130, height: 290 },
    });
    const box = boxOf(legendEl(container));
    expect(box.top + box.height).toBeLessThanOrEqual(600);
    expect(legendEl(container).style.left).toBe(`${187 - 4 - 130}px`);
    expect(legendEl(container).style.top).toBe('');
    expect(covered(container)).toEqual([]);
    // Control: 280 tall it fits above the bar, and goes down.
    restoreLayout?.();
    const control = renderPanel(baseMap(withTimeline, saved), {
      panel: tall,
      legend: { width: 130, height: 280 },
    });
    expect(legendEl(control.container).style.top).toBe(`${309 + 4}px`);
    expect(legendEl(control.container).style.left).toBe('');
  });

  test('it goes back to where it was saved when the node moves out from under it', () => {
    const wm = baseMap(legendAtPx(150, 260));
    const layout = { panel: PANEL, legend: { width: 130, height: 100 } };
    const { container, rerender } = renderPanel(wm, layout);
    expect(legendEl(container).style.top).toBe('313px');
    // The same map with both nodes 200 px lower.
    const moved = baseMap(legendAtPx(150, 260), (m) =>
      m.nodes.forEach((node) => (node.position = [node.position[0], 500]))
    );
    rerender(<WeathermapPanel {...panelProps(moved, 600, 600)} />);
    expect(legendEl(container).style.top).toBe('');
    expect(legendEl(container).style.left).toBe('');
    expect(boxOf(legendEl(container))).toEqual({ left: 150, top: 260, width: 130, height: 100 });
    expect(covered(container)).toEqual([]);
  });

  test('hovering renders the panel again without working anything out again: the same content, the same spot', () => {
    const { container } = renderPanel(baseMap(legendAtPx(150, 260)), {
      panel: PANEL,
      legend: { width: 130, height: 100 },
    });
    expect(legendEl(container).style.top).toBe('313px');
    const contents = () => clearOfContentMock.mock.calls.map((call) => call[4]);
    const spots = () => clearOfContentMock.mock.results.map((result) => result.value);
    const [content, spot] = [contents().at(-1), spots().at(-1)];
    expect(content.boxes.length).toBeGreaterThan(0);
    clearOfContentMock.mockClear();
    const link = container.querySelector('[data-testid="link"] polyline')!;
    for (let i = 0; i < 10; i++) {
      fireEvent.mouseMove(link, { clientX: 250 + i, clientY: 300 });
    }
    // Asked on every render, and handed the content and the spot it had.
    expect(contents().length).toBeGreaterThanOrEqual(10);
    expect(contents().every((c) => c === content)).toBe(true);
    expect(spots().every((s) => s === spot)).toBe(true);
    expect(legendEl(container).style.top).toBe('313px');
  });

  test('the content is what the map draws in the panel: each node, each pill, each arrowhead and each segment of each link', () => {
    renderPanel(baseMap(legendAtPx(150, 260)), { panel: PANEL, legend: { width: 130, height: 100 } });
    const content = clearOfContentMock.mock.calls.at(-1)![4];
    const has = (box: Box) =>
      content.boxes.some((b: Box) =>
        (['left', 'top', 'width', 'height'] as const).every((side) => Math.abs(b[side] - box[side]) < 0.06)
      );
    // The two nodes, and the two pills (with their 1 px border).
    expect(has({ left: 187, top: 291, width: 26, height: 18 })).toBe(true);
    expect(has({ left: 387, top: 291, width: 26, height: 18 })).toBe(true);
    expect(has({ left: 251.25, top: 292, width: 15.5, height: 16 })).toBe(true);
    expect(has({ left: 333.25, top: 292, width: 15.5, height: 16 })).toBe(true);
    // The two arrowheads, either side of where they meet.
    expect(has({ left: 288, top: 296, width: 10, height: 8 })).toBe(true);
    expect(has({ left: 302, top: 296, width: 10, height: 8 })).toBe(true);
    expect(content.boxes).toHaveLength(6);
    // The link, node to node, half its 8 px either side.
    expect(content.lines).toEqual([{ x1: 209, y1: 300, x2: 391, y2: 300, half: 4 }]);
  });

  // In the panel editor a waypoint of the link is dragged 100 px down, from
  // (300, 300) to (300, 400): the link now runs from Node A down to it and
  // back up to Node B. While it is held the link's labels are drawn where
  // they are laid out, the A side's at x 251.3 to 266.8, y 347 to 363, half
  // under node C (x 239.5 to 260.5, y 341 to 359); let go of, they are
  // cleared, and that label moves on down its line, off C, to x 261.5 to 277,
  // y 358.2 to 374.2. The host here does not hand the saved options back, so
  // nothing but the end of the drag says the labels are somewhere else: the
  // legend was left placed for the labels as they were held (#722).
  describe('a waypoint let go of: the legend is placed for the labels as they are drawn then', () => {
    const firePointer = (el: Element, type: string, opts: MouseEventInit = {}) =>
      fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));
    const bent = (wm: Weathermap) => {
      wm.links[0].waypoints = [{ x: 300, y: 300 }];
      wm.nodes.push(generateBasicNode('C', [250, 350], theme));
      // The whole of its box is painted, padding and all.
      wm.settings.scale.backgroundColor = '#222222';
    };
    const valueLabels = (container: HTMLElement) =>
      labelBoxes(mapSvg(container)!)
        .filter((b) => b.kind === 'value')
        .map((b) => b.corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '));
    let editing: jest.SpyInstance;
    beforeEach(() => {
      editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    });
    afterEach(() => editing.mockRestore());
    // The map with a 40 x 40 legend saved at (left, top), its waypoint dragged and held.
    const dragged = (left: number, top: number) => {
      const view = renderPanel(baseMap(bent, legendAtPx(left, top)), {
        panel: PANEL,
        legend: { width: 40, height: 40 },
      });
      const first = legendEl(view.container).getAttribute('style');
      const handle = view.container.querySelector('[data-testid="waypoint-handle"]')!;
      firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
      firePointer(handle, 'pointermove', { clientX: 100, clientY: 150 });
      firePointer(handle, 'pointermove', { clientX: 100, clientY: 200 });
      // Guard: the A side's label is held where it is laid out, on the new line.
      expect(valueLabels(view.container)[0]).toBe('251.3,347.0 266.8,347.0 266.8,363.0 251.3,363.0');
      const release = () => {
        firePointer(handle, 'pointerup', { clientX: 100, clientY: 200 });
        // Guard: let go of, it is cleared of node C.
        expect(valueLabels(view.container)[0]).toBe('261.5,358.2 277.0,358.2 277.0,374.2 261.5,374.2');
      };
      return { ...view, first, release };
    };

    test('a label cleared onto where the legend sits: the legend moves off it', () => {
      // From (224, 371) to (264, 411): under the held label (which ends at
      // y 363) and beside the line, over neither; 2.5 px by 3.2 px over the
      // bottom-left corner of the label where it is cleared to.
      const drag = dragged(224, 371);
      expect(drag.first).toBeNull();
      expect(legendEl(drag.container).getAttribute('style')).toBeNull();
      expect(covered(drag.container)).toEqual([]);
      drag.release();
      expect(covered(drag.container)).toEqual([]);
      // Left, to the gap from the label's left edge.
      expect(legendEl(drag.container).style.left).toBe(`${261.5 - 4 - 40}px`);
      expect(legendEl(drag.container).style.top).toBe('');
    });

    test('a label cleared away from under the legend: the legend goes back to where it was saved', () => {
      // From (263, 311) to (303, 351): 3.8 px by 4 px over the top-right
      // corner of the held label, and over nothing once the label is cleared.
      const drag = dragged(263, 311);
      expect(drag.first).toBeNull();
      // Guard: held, the label is under it where it was saved, and it has moved off it.
      expect(boxOf(legendEl(drag.container))).not.toEqual({ left: 263, top: 311, width: 40, height: 40 });
      expect(covered(drag.container)).toEqual([]);
      drag.release();
      expect(legendEl(drag.container).style.left).toBe('');
      expect(legendEl(drag.container).style.top).toBe('');
      expect(boxOf(legendEl(drag.container))).toEqual({ left: 263, top: 311, width: 40, height: 40 });
      expect(covered(drag.container)).toEqual([]);
    });

    test('hovering after it renders the panel again without working anything out again', () => {
      const drag = dragged(224, 371);
      drag.release();
      const contents = () => clearOfContentMock.mock.calls.map((call) => call[4]);
      const spots = () => clearOfContentMock.mock.results.map((result) => result.value);
      const [content, spot] = [contents().at(-1), spots().at(-1)];
      clearOfContentMock.mockClear();
      const link = drag.container.querySelector('[data-testid="link"] polyline')!;
      for (let i = 0; i < 10; i++) {
        fireEvent.mouseMove(link, { clientX: 250 + i, clientY: 350 });
      }
      expect(contents().length).toBeGreaterThanOrEqual(10);
      expect(contents().every((c) => c === content)).toBe(true);
      expect(spots().every((s) => s === spot)).toBe(true);
      expect(legendEl(drag.container).style.left).toBe(`${261.5 - 4 - 40}px`);
    });
  });

  test('on a panel of another shape the content is where the map is drawn, fitted and centred', () => {
    // 1000 x 500: the 600 x 600 map is drawn 500 px square, 250 px in.
    renderPanel(baseMap(legendAtPx(150, 260)), { panel: { width: 1000, height: 500 } });
    const content = clearOfContentMock.mock.calls.at(-1)![4];
    const k = 500 / 600;
    expect(content.lines).toHaveLength(1);
    const [line] = content.lines;
    expect(line.x1).toBeCloseTo(250 + 209 * k, 6);
    expect(line.y1).toBeCloseTo(300 * k, 6);
    expect(line.x2).toBeCloseTo(250 + 391 * k, 6);
    expect(line.half).toBeCloseTo(4 * k, 6);
  });
});

// The corner timestamp keeps clear of what the map draws too (#722): on the
// IX peering demo at half a dashboard's width its text sat 6 px under a node,
// where the bottom link runs in, its padding touching both; at a third, over
// that link. Where its box, its text and the padding round it, is nearer
// than the gap to a node, a link or a value pill, it slides along the bottom
// edge to the nearest spot clear of them, as far as the other bottom corner;
// with no such spot it stays in its corner.
describe('the corner timestamp keeps clear of the map content (#722)', () => {
  const PANEL = { width: 600, height: 600 };
  // "1970-01-01 00:00:02" at 12 px: its text 10 px in from the right edge
  // and 5 px up from the room's bottom, x 477 to 590, y 579 to 595, in its
  // 10 x 5 px padding.
  const TIMESTAMP = { width: 113, height: 16 };
  const GAP = 4;
  const stampEl = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(
      (e) => e.childElementCount === 0 && STAMP.test(e.textContent ?? '')
    )!;
  const stampText = (container: HTMLElement): Box => {
    const { left, top, width, height } = boxOf(stampEl(container));
    return {
      left: left + STAMP_PADDING.x,
      top: top + STAMP_PADDING.y,
      width: width - 2 * STAMP_PADDING.x,
      height: height - 2 * STAMP_PADDING.y,
    };
  };
  // Both nodes on one row: Node A at `left`, Node B off the panel's right
  // edge, so the link and its Z value pill run under the corner.
  const onRow = (left: number, y: number) => (wm: Weathermap) => {
    wm.nodes[0].position = [left, y];
    wm.nodes[1].position = [700, y];
  };
  // On the row its text is on, y 587.
  const alongBottom = (left: number) => onRow(left, 587);
  // What its box covers of the map as drawn, by the markup, grown by the
  // gap it keeps: `timestamp × what`.
  const near = (container: HTMLElement) => {
    const svg = mapSvg(container)!;
    const text = stampText(container);
    const [x, y] = [STAMP_PADDING.x + GAP, STAMP_PADDING.y + GAP];
    const grown = { left: text.left - x, top: text.top - y, width: text.width + 2 * x, height: text.height + 2 * y };
    return legendProblems(mapContent(svg), [{ name: 'timestamp', box: grown }], mapFit(svg, PANEL, false)).map(
      (p) => p.key
    );
  };

  test('control: a map drawn clear of the corner renders it exactly as before, with no style', () => {
    const { container } = renderPanel(baseMap(), { panel: PANEL, timestamp: TIMESTAMP });
    expect(stampEl(container).getAttribute('style')).toBeNull();
    expect(near(container)).toEqual([]);
  });

  test.each([
    ['', [] as Array<(wm: Weathermap) => void>, PANEL],
    [', above the timeline bar', [withTimeline], { width: 600, height: 646 }],
  ])(
    'a link under the corner: it slides left along the bottom to the nearest spot clear of the map%s',
    (_, edits, panel) => {
      const { container } = renderPanel(baseMap(alongBottom(300), ...edits), { panel, timestamp: TIMESTAMP });
      // Before, its text covered the link and its pill.
      const svg = mapSvg(container)!;
      const corner = [{ name: 'timestamp', box: { left: 477, top: 579, width: 113, height: 16 } }];
      expect(legendProblems(mapContent(svg), corner, mapFit(svg, PANEL, false)).map((p) => p.key)).toEqual(
        expect.arrayContaining(['timestamp × link "Node A–Node B"'])
      );
      // Left along its row, its padding the gap past Node A (x 287 to 313):
      // nothing nearer is clear of the link, its pills and the node.
      const left = 287 - GAP - STAMP_PADDING.x - 113;
      expect(stampEl(container).style.transform).toBe(`translate(${left - 477}px, 0px)`);
      expect(stampText(container)).toEqual({ left, top: 579, width: 113, height: 16 });
      expect(near(container)).toEqual([]);
    }
  );

  test('a node 6 px above its text, in its padding and the gap, as on IX peering: it moves; the gap away, it stays', () => {
    // Node A's box at y 555 to 573, x 517 to 543, and its link on to the
    // right: 1 px above the timestamp's padding (y 574 up).
    const { container } = renderPanel(baseMap(onRow(530, 564)), { panel: PANEL, timestamp: TIMESTAMP });
    expect(stampText(container)).toEqual({ left: 517 - GAP - STAMP_PADDING.x - 113, top: 579, width: 113, height: 16 });
    expect(near(container)).toEqual([]);
    restoreLayout?.();
    // 3 px higher, its box ends the gap above the padding: it stays.
    const control = renderPanel(baseMap(onRow(530, 561)), { panel: PANEL, timestamp: TIMESTAMP });
    expect(stampEl(control.container).getAttribute('style')).toBeNull();
    expect(near(control.container)).toEqual([]);
  });

  test('as far as the other bottom corner; with no spot clear along the bottom, the top-right corner; along neither, its text alone clear; with no room for that, it stays', () => {
    // Node A at x 137 to 163: clear left of it with its text at 10, the
    // other corner, 10 px in from the left edge as it is from the right.
    const { container } = renderPanel(baseMap(alongBottom(150)), { panel: PANEL, timestamp: TIMESTAMP });
    expect(stampText(container).left).toBe(137 - GAP - STAMP_PADDING.x - 113);
    restoreLayout?.();
    // Node A at x 136 to 162: there is no room left of it. Along the top it
    // is clear in the top-right corner, its text as far in from the top as
    // it was from the bottom: y 5.
    const up = renderPanel(baseMap(alongBottom(149)), { panel: PANEL, timestamp: TIMESTAMP });
    expect(stampEl(up.container).style.transform).toBe('translate(0px, -574px)');
    expect(stampText(up.container)).toEqual({ left: 477, top: 5, width: 113, height: 16 });
    expect(near(up.container)).toEqual([]);
    restoreLayout?.();
    // The query error notice across the top, x 100 to 500, y 8 to 38: no
    // spot along the top is clear of it either. Left of Node A its text has
    // the gap, with its padding nearer than that: there, not over the link.
    const withNotice = (left: number) =>
      renderPanel(
        baseMap(alongBottom(left)),
        { panel: PANEL, timestamp: TIMESTAMP, dataNotice: { width: 400, height: 30 } },
        'Query failed'
      );
    const text = withNotice(149);
    expect(text.getByTestId('weathermap-data-notice')).toBeInTheDocument();
    expect(stampText(text.container)).toEqual({ left: 136 - GAP - 113, top: 579, width: 113, height: 16 });
    text.unmount();
    restoreLayout?.();
    // Node A at x 126 to 152: not its text either, 10 px in, so it stays.
    const control = withNotice(139);
    expect(control.getByTestId('weathermap-data-notice')).toBeInTheDocument();
    expect(stampEl(control.container).getAttribute('style')).toBeNull();
    expect(stampText(control.container).left).toBe(477);
  });

  // On IX peering at half width it landed 12 px before the color scale's
  // "0%", on the same line, and read as one line with it.
  test('beside a legend on its row: its padding keeps the gap from the legend, so their texts are 24 px apart', () => {
    // The status legend low on the left, x 150 to 270, y 540 to 600; Node A
    // at x 407 to 433 with its link on to the right, under the corner. Just
    // left of Node A its text would be 10 px right of the legend, its padding
    // touching it: so left of the legend, its padding the gap from it.
    const { container } = renderPanel(baseMap(alongBottom(420), statusLegendAt(25, 90)), {
      panel: PANEL,
      timestamp: TIMESTAMP,
    });
    const legend = boxOf(statusEl(container));
    expect(legend).toEqual({ left: 150, top: 540, width: 120, height: 60 });
    const text = stampText(container);
    expect(text).toEqual({ left: 150 - GAP - STAMP_PADDING.x - 113, top: 579, width: 113, height: 16 });
    expect(near(container)).toEqual([]);
    // Its text to the legend's, inside the legend's 10 px padding: its
    // padding, the gap and the legend's padding, 24 px.
    const legendPadding = parseFloat(getComputedStyle(statusEl(container)).paddingLeft);
    expect(legendPadding).toBe(10);
    expect(legend.left + legendPadding - (text.left + text.width)).toBeGreaterThanOrEqual(24);
  });

  test('control: turned off, it shows no text, and nothing moves', () => {
    const { container } = renderPanel(
      baseMap(alongBottom(300), (wm) => (wm.settings.panel.showTimestamp = false)),
      { panel: PANEL, timestamp: TIMESTAMP }
    );
    expect(container.querySelector('[style*="translate"]')).toBeNull();
  });
});

// A color scale with no thresholds and no Scale Title, the state the editor's
// Color Scale -> Clear All leaves, was still drawn: an invisible box of
// padding, 20 x 30 px in a browser, which the placement measured and moved
// the status legend clear of (#722). Seen on the rack port board, whose
// status legend is saved at 1 % / 1 %: it showed 10 px right of there. A
// scale with nothing to show is not drawn, so there is nothing to keep clear
// of (WeathermapPanel.emptyScale.test.tsx has what counts as nothing).
describe('a color scale with nothing to show is no obstacle to the other legends (#722)', () => {
  // The rack port board as the demo dashboard saves it, in the panel it has
  // in a browser window 1440 px wide.
  const rackPorts = (...edits: Array<(wm: Weathermap) => void>) => {
    const file = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', 'wm-rack-ports.json');
    const wm: Weathermap = JSON.parse(fs.readFileSync(file, 'utf8')).panels[0].options.weathermap;
    edits.forEach((edit) => edit(wm));
    return wm;
  };
  const PANEL = { width: 1390, height: 770 };
  // As Chrome lays them out there: the empty scale is its padding and its
  // empty title line, and the status legend has three rows.
  const SIZES = {
    legend: { width: 20, height: 30 },
    statusLegend: { maxContent: 121.5, minContent: 104, height: 68, wrappedHeight: 68 },
  };
  const savedAt = { left: 13.9, top: 7.7, width: 121.5, height: 68 };

  test('the rack port board is saved with no thresholds, no Scale Title, and both legends top-left', () => {
    const wm = rackPorts();
    expect([wm.scale, wm.settings.scale.title, wm.settings.scale.position]).toEqual([[], '', { x: 0, y: 0 }]);
    expect(wm.settings.statusLegend).toMatchObject({ enabled: true, position: { x: 1, y: 1 } });
  });

  test('its status legend sits where it was saved, with no style, and no color scale is drawn', () => {
    const { container, rerenderAt } = renderPanel(rackPorts(), { panel: PANEL, ...SIZES });
    expect({
      colorScale: legendEl(container),
      statusLegendStyle: statusEl(container).getAttribute('style'),
      statusLegend: boxOf(statusEl(container)),
    }).toEqual({ colorScale: null, statusLegendStyle: null, statusLegend: savedAt });
    // And stays there on a render more.
    rerenderAt(PANEL);
    expect(statusEl(container).getAttribute('style')).toBeNull();
  });

  test('in the panel editor too', () => {
    const search = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      const { container } = renderPanel(rackPorts(), { panel: PANEL, ...SIZES });
      expect([legendEl(container), statusEl(container).getAttribute('style')]).toEqual([null, null]);
    } finally {
      search.mockRestore();
    }
  });

  test('the animation legend is not moved for it either', () => {
    // An empty scale saved low on the left, where the animation legend sits.
    const animated = (wm: Weathermap) => {
      wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
    };
    const { container } = renderPanel(rackPorts(animated, legendAt(2, 95)), {
      panel: PANEL,
      ...SIZES,
      animationLegend: { width: 300, height: 40 },
    });
    const animationLegend = container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;
    expect([legendEl(container), animationLegend.style.transform]).toEqual([null, '']);
  });

  test('control: with a Scale Title the scale is drawn, and the status legend moves clear of it, as before', () => {
    const titled = (wm: Weathermap) => {
      wm.settings.scale.title = 'Load';
    };
    // "Load" at 14 px, in the scale's padding.
    const { container } = renderPanel(rackPorts(titled), { panel: PANEL, ...SIZES, legend: { width: 54, height: 52 } });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(statusEl(container).style.left).toBe(`${54 + 4}px`);
    expect(statusEl(container).style.top).toBe('');
  });

  test('control: with thresholds and no title the scale is drawn, and the status legend moves clear of it, as before', () => {
    const banded = (wm: Weathermap) => {
      wm.scale = [
        { percent: 0, color: '#73BF69' },
        { percent: 80, color: '#F2495C' },
      ];
    };
    const { container } = renderPanel(rackPorts(banded), {
      panel: PANEL,
      ...SIZES,
      legend: { width: 130, height: 250 },
    });
    expect(legendEl(container).getAttribute('style')).toBeNull();
    expect(statusEl(container).style.left).toBe(`${130 + 4}px`);
  });
});

// Show Scale Legend (#800) hides the color scale of a map that has one: the
// other legends get its room back, and make room again when it is shown.
describe('a hidden color scale gives its room back (#800)', () => {
  const PANEL = { width: 600, height: 600 };
  const animated = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
  };
  const hidden = (wm: Weathermap) => {
    wm.settings.scale.showLegend = false;
  };

  test('the status legend moved clear of it returns to its saved spot, and moves off again', () => {
    const edits = [legendAt(2, 2), statusLegendAt(6, 8)];
    const saved = { left: 36, top: 48, width: 120, height: 60 };
    const moved = { ...saved, left: 12 + 130 + 4 };
    const { container, rerender } = renderPanel(baseMap(...edits), { panel: PANEL });
    expect(boxOf(statusEl(container))).toEqual(moved);

    rerender(<WeathermapPanel {...panelProps(baseMap(...edits, hidden), PANEL.width, PANEL.height)} />);
    expect(legendEl(container)).toBeNull();
    expect(boxOf(statusEl(container))).toEqual(saved);

    rerender(<WeathermapPanel {...panelProps(baseMap(...edits), PANEL.width, PANEL.height)} />);
    expect(boxOf(statusEl(container))).toEqual(moved);
  });

  test('the animation legend moved clear of it returns to the corner', () => {
    const edits = [legendAt(2, 60), animated];
    const shiftOf = (container: HTMLElement) =>
      container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!.style.transform;
    const { container, rerender } = renderPanel(baseMap(...edits), {
      panel: PANEL,
      animationLegend: { width: 300, height: 40 },
    });
    expect(shiftOf(container)).not.toBe('');

    rerender(<WeathermapPanel {...panelProps(baseMap(...edits, hidden), PANEL.width, PANEL.height)} />);
    expect([legendEl(container), shiftOf(container)]).toEqual([null, '']);
  });
});
