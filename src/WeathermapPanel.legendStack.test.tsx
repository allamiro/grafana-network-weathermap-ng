// The stack of legend blocks (#469) after review:
// - it must not cost a render: every hover renders the panel once, as on
//   main, with or without profiles;
// - it stays above the timeline bar and the animation legend instead of
//   covering them (or being covered);
// - near the panel's bottom or right edge it moves so the first block stays
//   visible;
// - its backing is opaque even when the panel color is transparent.
import React from 'react';
import {
  colorManipulator,
  createTheme,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates, isLayerVisible } from 'utils';
import { emotionStyle } from 'test/renderSnapshot';

// The panel body asks once per render whether value labels are visible
// (MapNode and the editor ask about other layers), so the number of
// isLayerVisible(wm, 'valueLabels') calls is the number of panel renders.
// It exists on main too, which is what the counts are compared with. A
// wrapped module export, as in the perf test, because jest.spyOn on an ES
// export is unreliable under @swc/jest.
jest.mock('utils', () => {
  const actual = jest.requireActual('utils');
  return { ...actual, isLayerVisible: jest.fn(actual.isLayerVisible) };
});
const isLayerVisibleMock = isLayerVisible as jest.Mock;
const panelRenders = () => isLayerVisibleMock.mock.calls.filter((c) => c[1] === 'valueLabels').length;

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic', type: FieldType.number, values: [1, 60] },
      { name: 'rx', type: FieldType.number, values: [-30, -23] },
    ],
  }),
];
const panelProps = (wm: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 300,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const baseMap = (withProfile: boolean) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.sides.A = { ...link.sides.A, query: 'traffic', bandwidth: 100 };
  link.sides.Z = { ...link.sides.Z, query: 'rx' };
  if (withProfile) {
    wm.scaleProfiles = [{ id: 'rx', name: 'Rx', mode: 'value', unit: 'dBm', signedValues: true, thresholds: [] }];
    link.scaleProfile = 'rx';
  }
  return wm;
};

const hoverTenTimes = () => {
  const polyline = screen.getAllByTestId('link')[0].querySelector('polyline')!;
  isLayerVisibleMock.mockClear();
  for (let i = 0; i < 10; i++) {
    fireEvent.mouseMove(polyline, { clientX: 100 + i, clientY: 150 });
  }
  const renders = panelRenders();
  // Leave the link, so the tooltip chart doesn't update after the test.
  fireEvent.mouseOut(polyline);
  return renders;
};

describe('the legend stack costs no extra render (#469)', () => {
  test('no profiles: 10 hovers are 10 renders of the panel, as on main', () => {
    render(<WeathermapPanel {...panelProps(baseMap(false))} />);
    // Each hover is one state update, one render. Measured on e706a91, where
    // the legend's layout effect set state after every commit: 20.
    expect(hoverTenTimes()).toBe(10);
  });

  test('a profile in use (the stack is drawn and fitted): still one render per hover', () => {
    render(<WeathermapPanel {...panelProps(baseMap(true))} />);
    expect(screen.getByTestId('color-scale-stack')).toBeInTheDocument();
    expect(hoverTenTimes()).toBe(10);
  });
});

// jsdom has no layout: give the panel, its overlays and the first block the
// boxes a browser would, then let the panel render again so the stack is
// fitted against them.
type Box = { top: number; left: number; width: number; height: number };
const stubBox = (el: Element, b: Box) => {
  el.getBoundingClientRect = () =>
    ({ ...b, x: b.left, y: b.top, right: b.left + b.width, bottom: b.top + b.height, toJSON: () => b }) as DOMRect;
};
const stubSize = (el: Element, width: number, height: number) => {
  Object.defineProperty(el, 'offsetWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
};
// `scale`: under an ancestor scaled by it (transform: scale(), zoom), every
// box on screen is that many times its CSS size, across and down, the
// panel's included; the layout sizes (offsetWidth, offsetHeight) are in CSS
// pixels. `origin`: where the panel's top-left corner is on the page. The
// boxes given here are in CSS pixels, from the panel's top-left corner.
type Scale = { x: number; y: number };
const fitWith = (opts: {
  timeline?: Box;
  animationLegend?: Box;
  timestamp?: Box;
  firstBlock: [number, number];
  scale?: Scale;
  origin?: { left: number; top: number };
}) => {
  const scale = opts.scale ?? { x: 1, y: 1 };
  const origin = opts.origin ?? { left: 0, top: 0 };
  const onScreen = (b: Box): Box => ({
    top: origin.top + b.top * scale.y,
    left: origin.left + b.left * scale.x,
    width: b.width * scale.x,
    height: b.height * scale.y,
  });
  const stack = screen.getByTestId('color-scale-stack');
  stubBox(stack.parentElement!, onScreen({ top: 0, left: 0, width: 600, height: 300 }));
  if (opts.scale || opts.origin) {
    stubSize(stack.parentElement!, 600, 300);
  }
  stubSize(stack, opts.firstBlock[0], opts.firstBlock[1]);
  stubSize(stack.firstElementChild!, opts.firstBlock[0], opts.firstBlock[1]);
  if (opts.timeline) {
    stubBox(screen.getByTestId('weathermap-timeline'), onScreen(opts.timeline));
  }
  if (opts.animationLegend) {
    stubBox(screen.getByTestId('animation-legend'), onScreen(opts.animationLegend));
  }
  if (opts.timestamp) {
    stubBox(screen.getByText(/\d{2}:\d{2}:\d{2}/), onScreen(opts.timestamp));
  }
  // Any render runs the fit again; a hover and leaving the link are two.
  const polyline = screen.getAllByTestId('link')[0].querySelector('polyline')!;
  fireEvent.mouseMove(polyline, { clientX: 10, clientY: 10 });
  fireEvent.mouseOut(polyline);
  return stack;
};

describe('the legend stack fits the panel (#469)', () => {
  test('it ends above the timeline bar and the animation legend', () => {
    const wm = baseMap(true);
    wm.settings.scale.position = { x: 0, y: 10 };
    wm.settings.link.timeline = { enabled: true };
    wm.settings.animation = { enabled: true, respectReducedMotion: false };
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stack = fitWith({
      // The timeline bar takes the bottom 32 px; the animation legend, at
      // the bottom left under the stack, the bottom 70 px.
      timeline: { top: 268, left: 0, width: 600, height: 32 },
      animationLegend: { top: 230, left: 6, width: 150, height: 66 },
      firstBlock: [200, 120],
    });
    // 300 px panel: 30 px down (10 %), 70 px reserved at the bottom, 8 px gap.
    expect(stack.style.maxHeight).toBe('192px');
    expect(stack.style.maxWidth).toBe('592px');
    expect(stack.style.transform).toBe('');
  });

  test('an animation legend that is not under the stack reserves nothing', () => {
    const wm = baseMap(true);
    wm.settings.scale.position = { x: 70, y: 10 };
    wm.settings.animation = { enabled: true, respectReducedMotion: false };
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stack = fitWith({
      animationLegend: { top: 230, left: 6, width: 150, height: 66 },
      firstBlock: [150, 120],
    });
    // Stack from x=420: the legend at x 6-156 isn't under it.
    expect(stack.style.maxHeight).toBe('262px');
  });

  test('a legend placed at the bottom right edge moves so its first block stays visible', () => {
    const wm = baseMap(true);
    wm.settings.scale.position = { x: 98, y: 100 };
    wm.settings.link.timeline = { enabled: true };
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stack = fitWith({
      timeline: { top: 268, left: 0, width: 600, height: 32 },
      firstBlock: [180, 120],
    });
    // Without the move there is no room at all (300 - 300 - 32 - 8 < 0):
    // it goes up 160 px and left 176 px, ending above the timeline bar.
    expect(stack.style.maxHeight).toBe('120px');
    expect(stack.style.maxWidth).toBe('180px');
    expect(stack.style.transform).toBe('translate(-176px, -160px)');
  });

  test('an animation legend that is only under the stack once it moves left still counts', () => {
    const wm = baseMap(true);
    wm.settings.scale.position = { x: 98, y: 100 };
    wm.settings.animation = { enabled: true, respectReducedMotion: false };
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stack = fitWith({
      // x 300-450: clear of where the stack starts (x 588), under it once it
      // has moved 176 px left (x 412-592).
      animationLegend: { top: 230, left: 300, width: 150, height: 66 },
      firstBlock: [180, 120],
    });
    expect(stack.style.transform).toBe('translate(-176px, -198px)');
    expect(stack.style.maxHeight).toBe('120px');
  });

  test('the corner timestamp under the stack is kept clear too', () => {
    const wm = baseMap(true);
    wm.settings.scale.position = { x: 70, y: 10 };
    wm.settings.panel.showTimestamp = true;
    render(<WeathermapPanel {...panelProps(wm)} />);
    // Bottom right, 24 px tall, under a stack that starts at x=420.
    stubBox(screen.getByText(/\d{2}:\d{2}:\d{2}/), { top: 276, left: 400, width: 200, height: 24 });
    const stack = fitWith({ firstBlock: [150, 120] });
    expect(stack.style.maxHeight).toBe('238px');
  });

  // The panel's box and the overlays' are on screen; the stack's size and
  // translate are in CSS pixels. Under a scaled ancestor the two differ, and
  // a fit worked out on screen was off by the scale: at 1.1 the stack ran
  // 10 % past the room it reserves, over the timeline bar and the timestamp;
  // at 0.8 it stopped 20 % short. Each fit is the same as on an unscaled
  // panel. The panel is away from the page's corner, as in a dashboard.
  describe.each([
    ['scaled to 0.8', { x: 0.8, y: 0.8 }],
    ['zoomed to 1.1', { x: 1.1, y: 1.1 }],
    ['scaled to 0.8 down only', { x: 1, y: 0.8 }],
  ])('under an ancestor %s', (_, factor) => {
    const scale = { scale: factor, origin: { left: 37, top: 53 } };
    // The fit's numbers, to the floating point error the page offset brings.
    const fit = (stack: HTMLElement) => {
      const shift = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\)$/.exec(stack.style.transform);
      return [
        parseFloat(stack.style.maxHeight),
        parseFloat(stack.style.maxWidth),
        shift ? [parseFloat(shift[1]), parseFloat(shift[2])] : stack.style.transform,
      ];
    };
    const near = (n: number) => expect.closeTo(n, 6);
    test('it ends exactly above the timeline bar and the animation legend', () => {
      const wm = baseMap(true);
      wm.settings.scale.position = { x: 0, y: 10 };
      wm.settings.link.timeline = { enabled: true };
      wm.settings.animation = { enabled: true, respectReducedMotion: false };
      render(<WeathermapPanel {...panelProps(wm)} />);
      const stack = fitWith({
        timeline: { top: 268, left: 0, width: 600, height: 32 },
        animationLegend: { top: 230, left: 6, width: 150, height: 66 },
        firstBlock: [200, 120],
        ...scale,
      });
      // 300 px panel: 30 px down (10 %), 70 px reserved at the bottom, 8 px gap.
      expect(fit(stack)).toEqual([near(192), near(592), '']);
    });

    test('it ends exactly above the corner timestamp under it', () => {
      const wm = baseMap(true);
      wm.settings.scale.position = { x: 70, y: 10 };
      wm.settings.panel.showTimestamp = true;
      render(<WeathermapPanel {...panelProps(wm)} />);
      const stack = fitWith({
        timestamp: { top: 276, left: 400, width: 200, height: 24 },
        firstBlock: [150, 120],
        ...scale,
      });
      expect(fit(stack)[0]).toEqual(near(238));
    });

    test('an animation legend that is not under the stack reserves nothing', () => {
      const wm = baseMap(true);
      wm.settings.scale.position = { x: 70, y: 10 };
      wm.settings.animation = { enabled: true, respectReducedMotion: false };
      render(<WeathermapPanel {...panelProps(wm)} />);
      // The stack from x=420; the legend ends at x=400. Read on screen and
      // taken as CSS pixels, at zoom 1.1 it would end at 440, under the stack.
      const stack = fitWith({
        animationLegend: { top: 230, left: 250, width: 150, height: 66 },
        firstBlock: [150, 120],
        ...scale,
      });
      expect(fit(stack)[0]).toEqual(near(262));
    });

    test('a legend placed at the bottom right edge moves exactly far enough', () => {
      const wm = baseMap(true);
      wm.settings.scale.position = { x: 98, y: 100 };
      wm.settings.link.timeline = { enabled: true };
      render(<WeathermapPanel {...panelProps(wm)} />);
      const stack = fitWith({
        timeline: { top: 268, left: 0, width: 600, height: 32 },
        firstBlock: [180, 120],
        ...scale,
      });
      expect(fit(stack)).toEqual([near(120), near(180), [near(-176), near(-160)]]);
    });
  });

  test('a transparent or half-transparent panel color still gives an opaque backing', () => {
    // The panel draws with Grafana's own theme (dark by default here).
    const base = colorManipulator.asRgbString(createTheme().colors.background.primary);
    const backing = (color: string) => {
      const wm = baseMap(true);
      wm.settings.panel.backgroundColor = color;
      const { unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      const value = emotionStyle(screen.getByTestId('color-scale-stack')).background;
      unmount();
      return value;
    };
    // (The keyword 'transparent' isn't a panel color the editor saves, and
    // the panel's corner timestamp can't read it; opaqueOver handles it, see
    // utils.scaleProfiles.test.ts.)
    for (const color of ['#00000000', '#ffffff00', 'rgba(0, 0, 0, 0)']) {
      expect(backing(color)).toBe(base);
    }
    // Half white over the dark background: half way between them.
    const [r, g, b] = colorManipulator.decomposeColor(base).values;
    const half = (c: number) => Math.round(c + (255 - c) * 0.5);
    expect(backing('rgba(255, 255, 255, 0.5)')).toBe(`rgb(${half(r)}, ${half(g)}, ${half(b)})`);
    // An opaque color is kept as it is.
    expect(backing('#123456')).toBe('#123456');
  });
});

describe('the compact legend costs no extra render (#545)', () => {
  // Designed 1250 px wide, drawn in this 600 px panel: the legend is compact.
  const compactMap = (withProfile: boolean) => {
    const wm = baseMap(withProfile);
    wm.settings.panel.panelSize = { width: 1250, height: 870 };
    wm.scale = [
      { percent: 0, color: '#73BF69' },
      { percent: 50, color: '#F2495C' },
    ];
    // Its one link is on the profile, so the profile's block is the only
    // one drawn (#588): give it bands to draw.
    wm.scaleProfiles?.forEach((profile) => {
      profile.thresholds = [
        { percent: -40, color: '#F2495C' },
        { percent: -20, color: '#73BF69' },
      ];
    });
    return wm;
  };

  test.each([
    ['without profiles', false],
    ['with a profile in use', true],
  ])('%s: 10 hovers are 10 renders of the panel', (_, withProfile) => {
    render(<WeathermapPanel {...panelProps(compactMap(withProfile))} />);
    expect(screen.getAllByTestId('scale-band').length).toBeGreaterThan(0);
    expect(hoverTenTimes()).toBe(10);
  });

  // The overlays the compact legend docks clear of are measured only while
  // it shows: a panel with the full legend renders exactly as before, even
  // with those overlays laid out.
  test('control: a full legend with an overlay laid out: 10 hovers are 10 renders', () => {
    const wm = baseMap(false);
    wm.settings.animation = { enabled: true, respectReducedMotion: false };
    render(<WeathermapPanel {...panelProps(wm)} />);
    const anim = screen.getByTestId('animation-legend');
    // The panel and the animation legend, laid out as a browser would.
    stubBox(anim.parentElement!, { top: 0, left: 0, width: 600, height: 300 });
    stubBox(anim, { top: 252, left: 6, width: 470, height: 44 });
    expect(screen.queryByTestId('scale-band')).toBeNull();
    expect(hoverTenTimes()).toBe(10);
  });

  test('with an overlay it docks clear of measured, still one render per hover once settled', () => {
    const wm = compactMap(false);
    // Placed bottom-left, where the animation legend is.
    wm.settings.scale.position = { x: 0, y: 95 };
    wm.settings.animation = { enabled: true, respectReducedMotion: false };
    render(<WeathermapPanel {...panelProps(wm)} />);
    const legend = screen.getByTestId('color-scale');
    const anim = screen.getByTestId('animation-legend');
    // The panel and the animation legend, laid out as a browser would.
    stubBox(anim.parentElement!, { top: 0, left: 0, width: 600, height: 300 });
    stubBox(anim, { top: 252, left: 6, width: 470, height: 44 });
    // One render measures it and docks the legend clear of it...
    const polyline = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    fireEvent.mouseMove(polyline, { clientX: 10, clientY: 10 });
    fireEvent.mouseOut(polyline);
    expect(parseFloat(legend.style.top) + parseFloat(legend.style.height)).toBeLessThanOrEqual(252);
    // ...after which a hover that moves nothing costs no second render.
    expect(hoverTenTimes()).toBe(10);
  });
});
