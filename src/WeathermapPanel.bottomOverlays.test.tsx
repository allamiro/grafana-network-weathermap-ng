// The overlays along the bottom of a panel must not cover each other (#544):
// the color-scale legend when it is placed low, the animation legend, the
// corner timestamp, and the timeline bar. They are positioned independently
// in fixed pixels, so on a small panel (the edit-mode preview, a half-width
// dashboard) the animation legend ran under the timestamp and a low legend
// covered it.
//
// jsdom does no layout, so these tests give the panel a fake one: each
// overlay gets the box a browser would give it where it is anchored, through
// the layout offsets (offsetLeft/Top/Width/Height) the panel reads.
//
// Two kinds of test:
// - maps where nothing collides render exactly as on main: the snapshots in
//   __snapshots__/WeathermapPanel.bottomOverlays.test.tsx.snap were recorded
//   on main, before the fix. Don't re-record them for a change to this
//   feature; a failure means a map that was fine now renders differently.
// - maps where overlays collide: the movable overlays (timestamp, animation
//   legend) move clear, and the user-placed legends stay where they were put.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { normalizeRender } from './test/renderSnapshot';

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
type Box = { left: number; top: number; width: number; height: number };

// Sizes a browser gives the overlays (border boxes, in px). The timestamp and
// the color legend keep their padding transparent (10 px a side; 5 px above
// and below the timestamp's text), so only the part inside it is visible.
type Layout = {
  panel: Size;
  timestamp?: Size;
  animationLegend?: Size;
  // The legend's own size; where it goes comes from the map's scale position.
  legend?: Size;
  statusLegend?: Size;
  timelineHeight?: number;
  // The query-error notice, centered at the top (8 px down).
  dataNotice?: Size;
  // A scale-profile stack and its blocks (#469), in panel coordinates before
  // any scrolling inside the stack.
  stack?: Box;
  stackBlocks?: Box[];
};

const DEFAULT_SIZES = {
  timestamp: { width: 230, height: 26 },
  animationLegend: { width: 470, height: 44 },
  legend: { width: 130, height: 270 },
  statusLegend: { width: 120, height: 60 },
  timelineHeight: 46,
  dataNotice: { width: 300, height: 60 },
};

const TIMESTAMP = /^\w{3} \w{3} \d{2} \d{4} \d{2}:\d{2}:\d{2}/;
const isTimestamp = (el: HTMLElement) => el.children.length === 0 && TIMESTAMP.test(el.textContent ?? '');
const isPanelWrapper = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;

// Gives every overlay the box a browser would, measured from the panel's
// top-left corner. Every overlay's offsetParent is the panel, so its offsets
// are panel coordinates. Elements the layout doesn't name measure 0, as in
// plain jsdom.
const fakeLayout = (wm: Weathermap, layout: Layout) => {
  const { width: W, height: H } = layout.panel;
  const sizes = { ...DEFAULT_SIZES, ...layout };
  const pct = (v: number | undefined, of: number) => ((v ?? 0) / 100) * of;
  const boxOf = (el: HTMLElement): Box | undefined => {
    if (isPanelWrapper(el)) {
      return { left: 0, top: 0, width: W, height: H };
    }
    const testId = el.getAttribute('data-testid');
    const timeline = wm.settings.link.timeline?.enabled;
    if (testId === 'weathermap-timeline') {
      return { left: 0, top: H - sizes.timelineHeight, width: W, height: sizes.timelineHeight };
    }
    if (testId === 'weathermap-data-notice') {
      // Its visual box: jsdom doesn't resolve its translateX(-50%) into a
      // matrix, so the panel adds no translation of its own.
      const s = sizes.dataNotice;
      return { left: (W - s.width) / 2, top: 8, ...s };
    }
    if (testId === 'animation-legend') {
      const s = sizes.animationLegend;
      // bottom: 1%; left: 1%
      return { left: pct(1, W), top: H - pct(1, H) - s.height, ...s };
    }
    if (testId === 'color-scale-stack' && layout.stack) {
      return layout.stack;
    }
    const stackEl = el.closest('[data-testid="color-scale-stack"]');
    if (testId === 'color-scale' && stackEl && layout.stackBlocks) {
      return layout.stackBlocks[Array.from(stackEl.querySelectorAll('[data-testid="color-scale"]')).indexOf(el)];
    }
    if (testId === 'color-scale') {
      const s = sizes.legend;
      return { left: pct(wm.settings.scale.position.x, W), top: pct(wm.settings.scale.position.y, H), ...s };
    }
    if (testId === 'status-legend' && wm.settings.statusLegend) {
      const s = sizes.statusLegend;
      const { x, y } = wm.settings.statusLegend.position;
      return { left: pct(x, W), top: pct(y, H), ...s };
    }
    if (isTimestamp(el)) {
      const s = sizes.timestamp;
      // The corner, or just above the timeline bar.
      const bottom = timeline ? sizes.timelineHeight : 0;
      return { left: W - s.width, top: H - bottom - s.height, ...s };
    }
    return undefined;
  };
  const panelOf = (el: HTMLElement) => {
    let p = el.parentElement;
    while (p && !isPanelWrapper(p)) {
      p = p.parentElement;
    }
    return p;
  };
  const props: Array<[string, (el: HTMLElement) => unknown]> = [
    ['offsetLeft', (el) => boxOf(el)?.left ?? 0],
    ['offsetTop', (el) => boxOf(el)?.top ?? 0],
    ['offsetWidth', (el) => boxOf(el)?.width ?? 0],
    ['offsetHeight', (el) => boxOf(el)?.height ?? 0],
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
    saved.forEach(([name, descriptor]) => {
      if (descriptor) {
        Object.defineProperty(HTMLElement.prototype, name, descriptor);
      }
    });
};

let restoreLayout: (() => void) | undefined;
afterEach(() => {
  restoreLayout?.();
  restoreLayout = undefined;
});

const renderPanel = (wm: Weathermap, layout: Layout, queryError?: string) => {
  restoreLayout = fakeLayout(wm, layout);
  return render(<WeathermapPanel {...panelProps(wm, layout.panel.width, layout.panel.height, queryError)} />);
};

// The testData map with a five-band legend and the timestamp on.
const baseMap = (edit?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.scale = [
    { percent: 0, color: '#73BF69' },
    { percent: 25, color: '#FADE2A' },
    { percent: 50, color: '#FF9830' },
    { percent: 75, color: '#F2495C' },
    { percent: 90, color: '#C4162A' },
  ];
  wm.settings.panel.showTimestamp = true;
  edit?.(wm);
  return wm;
};
const withAnimation = (wm: Weathermap) => {
  wm.settings.animation = { enabled: true, respectReducedMotion: false, pauseInEditMode: true, showLegend: true };
};
const legendAt = (x: number, y: number) => (wm: Weathermap) => {
  wm.settings.scale.position = { x, y };
};

const panelSnapshot = (container: HTMLElement) =>
  normalizeRender(container.firstElementChild!, { omit: ['[data-testid="weathermap-timeline"] > div'] });

const timestampEl = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('div, span')).find(isTimestamp)!;
const animationLegendEl = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-testid="animation-legend"]')!;

describe('maps where no overlays collide render exactly as on main (#544)', () => {
  const cases: Array<[string, () => Weathermap, Layout]> = [
    ['legend top-left, timestamp in the corner', () => baseMap(), { panel: { width: 800, height: 600 } }],
    [
      'animation legend and timestamp side by side on a wide panel',
      () => baseMap(withAnimation),
      { panel: { width: 1200, height: 600 } },
    ],
    [
      'legend placed low on the left, with room for the timestamp',
      () => baseMap(legendAt(1, 58)),
      { panel: { width: 1100, height: 1000 } },
    ],
    [
      'legend in the bottom-right corner, just above the timestamp',
      // FTTx's legend placement on a full-width panel: the legend's text
      // ends above the timestamp's.
      () => baseMap(legendAt(91, 76)),
      { panel: { width: 1728, height: 780 }, legend: { width: 120, height: 160 } },
    ],
    [
      'legend and timestamp boxes meet only in their transparent padding',
      // The legend's box runs 9 px into the timestamp's, but its last label
      // ends above the timestamp's text: nothing visible overlaps.
      () => baseMap(legendAt(91, 76)),
      { panel: { width: 1728, height: 780 }, legend: { width: 120, height: 170 } },
    ],
    [
      'timeline bar with the timestamp above it',
      () => baseMap((wm) => (wm.settings.link.timeline = { enabled: true })),
      { panel: { width: 800, height: 600 } },
    ],
    [
      'status legend top-right',
      () =>
        baseMap((wm) => {
          wm.settings.statusLegend = {
            enabled: true,
            position: { x: 80, y: 2 },
            items: [{ color: '#73BF69', label: 'up' }],
          };
        }),
      { panel: { width: 800, height: 600 } },
    ],
    [
      'timestamp off, animation legend on a narrow panel',
      () =>
        baseMap((wm) => {
          withAnimation(wm);
          wm.settings.panel.showTimestamp = false;
        }),
      { panel: { width: 600, height: 400 } },
    ],
  ];

  test.each(cases)('%s', (_, map, layout) => {
    const { container } = renderPanel(map(), layout);
    expect(panelSnapshot(container)).toMatchSnapshot();
    // Nothing was moved.
    expect(timestampEl(container)?.style.transform ?? '').toBe('');
    expect(animationLegendEl(container)?.style.transform ?? '').toBe('');
  });

  // Plain jsdom measures every element as 0x0: nothing overlaps, nothing
  // moves, and every other suite's snapshot stays as it is.
  test('without a layout nothing moves', () => {
    const { container } = render(<WeathermapPanel {...panelProps(baseMap(withAnimation), 600, 400)} />);
    expect(timestampEl(container).style.transform).toBe('');
    expect(animationLegendEl(container).style.transform).toBe('');
  });
});

// Panel coordinates of an overlay after its CSS transform.
const translated = (box: Box, el: HTMLElement): Box => {
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
  return m ? { ...box, left: box.left + Number(m[1]), top: box.top + Number(m[2]) } : box;
};
const overlap = (a: Box, b: Box) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
  Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);
// The visible part of a box whose padding is transparent.
const inset = (b: Box, x: number, y: number): Box => ({
  left: b.left + x,
  top: b.top + y,
  width: b.width - 2 * x,
  height: b.height - 2 * y,
});
const inside = (b: Box, panel: Size) =>
  b.left >= 0 && b.top >= 0 && b.left + b.width <= panel.width && b.top + b.height <= panel.height;

describe('overlays that would collide move clear of each other (#544)', () => {
  test('the animation legend runs under the timestamp: the timestamp moves above it', () => {
    const panel = { width: 600, height: 400 };
    const { container } = renderPanel(baseMap(withAnimation), { panel });
    const ts = timestampEl(container);
    const anim = animationLegendEl(container);
    // The animation legend has room where it is and stays there.
    expect(anim.style.transform).toBe('');
    // 600 px is too narrow to fit both on the bottom line, so the timestamp
    // goes up: its text just clears the legend's top edge.
    const tsBox = translated(inset({ left: 370, top: 374, width: 230, height: 26 }, 10, 5), ts);
    const animBox = { left: 6, top: 400 - 4 - 44, width: 470, height: 44 };
    expect(ts.style.transform).toMatch(/^translate\(0px, -[\d.]+px\)$/);
    expect(overlap(tsBox, animBox)).toBe(false);
    expect(tsBox.top + tsBox.height).toBeGreaterThan(animBox.top - 10);
    expect(inside(tsBox, panel)).toBe(true);
  });

  test('a legend in the bottom-right corner covers the timestamp: the timestamp moves left of it', () => {
    // FTTx's legend placement on a half-width panel.
    const panel = { width: 860, height: 480 };
    const legend = { width: 120, height: 160 };
    const { container } = renderPanel(baseMap(legendAt(91, 76)), { panel, legend });
    const ts = timestampEl(container);
    const legendBox = inset({ left: 0.91 * 860, top: 0.76 * 480, ...legend }, 10, 10);
    const tsBox = translated(inset({ left: 630, top: 454, width: 230, height: 26 }, 10, 5), ts);
    // It stays on the bottom line, beside the legend.
    expect(ts.style.transform).toMatch(/^translate\(-[\d.]+px, 0px\)$/);
    expect(overlap(tsBox, legendBox)).toBe(false);
    expect(inside(tsBox, panel)).toBe(true);
  });

  test('a low legend on the left covers the animation legend: it moves right, and the timestamp clears both', () => {
    const panel = { width: 800, height: 500 };
    const { container } = renderPanel(
      baseMap((wm) => (withAnimation(wm), legendAt(1, 58)(wm))),
      { panel }
    );
    const legendBox = inset({ left: 8, top: 290, ...DEFAULT_SIZES.legend }, 10, 10);
    const anim = animationLegendEl(container);
    const animBox = translated({ left: 8, top: 500 - 5 - 44, width: 470, height: 44 }, anim);
    const ts = timestampEl(container);
    const tsBox = translated(inset({ left: 570, top: 474, width: 230, height: 26 }, 10, 5), ts);
    // The legend was placed by the user and stays put.
    expect(container.querySelector<HTMLElement>('[data-testid="color-scale"]')!.style.transform).toBe('');
    expect(anim.style.transform).toMatch(/^translate\([\d.]+px, 0px\)$/);
    expect(overlap(animBox, legendBox)).toBe(false);
    expect(overlap(tsBox, legendBox)).toBe(false);
    expect(overlap(tsBox, animBox)).toBe(false);
    expect(inside(animBox, panel)).toBe(true);
    expect(inside(tsBox, panel)).toBe(true);
  });

  test('the timeline bar covers the animation legend: the legend moves above the bar', () => {
    const panel = { width: 1200, height: 600 };
    const { container } = renderPanel(
      baseMap((wm) => {
        withAnimation(wm);
        wm.settings.link.timeline = { enabled: true };
      }),
      { panel }
    );
    const anim = animationLegendEl(container);
    const animBox = translated({ left: 12, top: 600 - 6 - 44, width: 470, height: 44 }, anim);
    const bar = { left: 0, top: 600 - 46, width: 1200, height: 46 };
    expect(anim.style.transform).toMatch(/^translate\(0px, -[\d.]+px\)$/);
    expect(overlap(animBox, bar)).toBe(false);
    // The timestamp above the bar is clear of both and stays put.
    const ts = timestampEl(container);
    expect(ts.style.transform).toBe('');
    const tsBox = inset({ left: 970, top: 600 - 46 - 26, width: 230, height: 26 }, 10, 5);
    expect(overlap(tsBox, animBox)).toBe(false);
  });

  test('the timestamp never moves onto the query-error notice', () => {
    // Going up above the animation legend would put the timestamp's text
    // under the notice at the top, and there is no other free spot.
    const panel = { width: 600, height: 120 };
    const { container } = renderPanel(baseMap(withAnimation), { panel }, 'Datasource Prometheus was not found');
    expect(container.querySelector('[data-testid="weathermap-data-notice"]')).not.toBeNull();
    const ts = timestampEl(container);
    const notice = { left: 150, top: 8, width: 300, height: 60 };
    const tsBox = translated(inset({ left: 370, top: 94, width: 230, height: 26 }, 10, 5), ts);
    expect(overlap(tsBox, notice)).toBe(false);
  });

  test('scrolling the scale-profile stack re-measures what it shows', () => {
    // A narrow default block at the top of the stack, and a wide profile
    // block below the stack's visible area. Scrolled 60 px, the wide block
    // comes into view under the timestamp.
    const panel = { width: 800, height: 500 };
    const map = baseMap((wm) => {
      wm.scaleProfiles = [
        {
          id: 'p-opt',
          name: 'Optics',
          mode: 'value',
          thresholds: [{ percent: -30, color: '#F2495C' }],
          legend: { title: 'Rx power', show: true },
        },
      ];
      wm.links[0].scaleProfile = 'p-opt';
    });
    const { container } = renderPanel(map, {
      panel,
      stack: { left: 8, top: 300, width: 700, height: 190 },
      stackBlocks: [
        { left: 8, top: 300, width: 120, height: 170 },
        { left: 8, top: 520, width: 700, height: 170 },
      ],
    });
    const stack = container.querySelector<HTMLElement>('[data-testid="color-scale-stack"]')!;
    const ts = timestampEl(container);
    // Nothing visible covers the timestamp yet.
    expect(ts.style.transform).toBe('');

    Object.defineProperty(stack, 'scrollTop', { configurable: true, value: 60 });
    fireEvent.scroll(stack);

    // The wide block now shows from y 460 (470 inside its padding) to the
    // stack's bottom at 490, across the timestamp.
    const shown = { left: 18, top: 470, width: 680, height: 20 };
    const tsBox = translated(inset({ left: 570, top: 474, width: 230, height: 26 }, 10, 5), ts);
    expect(ts.style.transform).not.toBe('');
    expect(overlap(tsBox, shown)).toBe(false);
  });

  test('when there is no free spot inside the panel, nothing moves', () => {
    // Too small for the timestamp to go beside or above the animation legend.
    const panel = { width: 300, height: 60 };
    const { container } = renderPanel(baseMap(withAnimation), { panel, animationLegend: { width: 290, height: 44 } });
    expect(timestampEl(container).style.transform).toBe('');
    expect(animationLegendEl(container).style.transform).toBe('');
  });
});
