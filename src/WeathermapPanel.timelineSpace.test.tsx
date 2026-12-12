// The Timeline Slider bar sits over the panel's bottom edge. The map used to
// be drawn in the whole panel underneath it, so the bar covered the bottom of
// the map: nodes there could not be seen, hovered or clicked (#616). The map
// is now drawn in the height above the bar. Maps without the bar fill the
// panel exactly as before.
//
// jsdom has no layout, so the bar's height is faked: 45 px, its height in
// Grafana (a 32 px slider box, 6 px padding above and below, a 1 px border).
import React from 'react';
import { dateTime, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { normalizeRender } from './test/renderSnapshot';

const T = Date.UTC(2026, 2, 1, 12, 0, 0);
const FROM = T - 60 * 60_000;
const WIDTH = 600;
const HEIGHT = 400;

const mapWith = (opts: { timeline?: boolean } = {}) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  if (opts.timeline) {
    wm.settings.link.timeline = { enabled: true };
  }
  return wm;
};

// A "now" range, so the bar's label stays "Live (latest)" whatever else
// changes it.
const propsFor = (weathermap: Weathermap, from = FROM): PanelProps<SimpleOptions> => {
  const timeRange = { from: dateTime(from), to: dateTime(T), raw: { from: 'now-1h', to: 'now' } };
  return {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [from, T] },
            { name: 'value', type: FieldType.number, values: [1, 2] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: 'utc',
    options: { weathermap },
    width: WIDTH,
    height: HEIGHT,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

let barHeight = 45;
let rectSpy: jest.SpyInstance | undefined;
const fakeBarLayout = () => {
  const real = HTMLElement.prototype.getBoundingClientRect;
  rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'weathermap-timeline') {
      const top = HEIGHT - barHeight;
      return { x: 0, y: top, left: 0, top, width: WIDTH, height: barHeight, right: WIDTH, bottom: HEIGHT } as DOMRect;
    }
    return real.call(this);
  });
};
afterEach(() => {
  rectSpy?.mockRestore();
  rectSpy = undefined;
  barHeight = 45;
});

const svgOf = (container: HTMLElement) => container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
const svgHeight = (container: HTMLElement) => Number(svgOf(container).getAttribute('height'));

// Where the map's viewBox lands in the panel: the svg's default
// preserveAspectRatio (xMidYMid meet) scales the viewBox to fit the svg's box
// and centers it. Everything the map draws is inside the viewBox.
const drawnArea = (container: HTMLElement) => {
  const svg = svgOf(container);
  const w = Number(svg.getAttribute('width'));
  const h = Number(svg.getAttribute('height'));
  const [, , vbW, vbH] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const scale = Math.min(w / vbW, h / vbH);
  const top = (h - vbH * scale) / 2;
  return { scale, top, bottom: top + vbH * scale };
};

describe('the map is drawn above the timeline bar (#616)', () => {
  test('the map ends where the bar begins, so the bar covers none of it', () => {
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }))} />);
    const barTop = HEIGHT - barHeight;
    expect(svgHeight(container)).toBe(barTop);
    expect(drawnArea(container).bottom).toBeLessThanOrEqual(barTop);
    // Only the height gives way: the map keeps the panel's width.
    expect(Number(svgOf(container).getAttribute('width'))).toBe(WIDTH);
  });

  test('a bar of a fractional height leaves no seam above it', () => {
    barHeight = 44.6;
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }))} />);
    const barTop = HEIGHT - barHeight;
    // The map reaches under the bar by less than a pixel, never short of it.
    expect(svgHeight(container)).toBeGreaterThanOrEqual(barTop);
    expect(svgHeight(container)).toBeLessThan(barTop + 1);
  });

  test('turning the timeline off gives the map the whole panel back', () => {
    fakeBarLayout();
    const { container, rerender } = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }))} />);
    expect(svgHeight(container)).toBe(HEIGHT - barHeight);
    rerender(<WeathermapPanel {...propsFor(mapWith())} />);
    expect(svgHeight(container)).toBe(HEIGHT);
  });

  // Panning converts pointer pixels into map units with the map's scale. With
  // the map drawn above the bar its scale is smaller, so the conversion has to
  // use the height the map is drawn in, or the map lags behind the pointer.
  test.each([
    ['with the timeline bar', true],
    ['without it (control)', false],
  ])('a drag moves the map exactly with the pointer, %s', (_, timeline) => {
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(mapWith({ timeline }))} />);
    const svg = svgOf(container);
    const panY = () => {
      const t = container.querySelectorAll('svg[id^="nw-"] > g')[1].getAttribute('transform')!;
      return Number(/translate\(\s*[-\d.e]+\s*,\s*([-\d.e]+)\s*\)/.exec(t)![1]);
    };
    const before = panY();
    const dy = 40;
    fireEvent.mouseDown(svg, { ctrlKey: true, buttons: 1 });
    const move = new MouseEvent('mousemove', { bubbles: true, ctrlKey: true, buttons: 1 });
    Object.defineProperty(move, 'movementX', { value: 0 });
    Object.defineProperty(move, 'movementY', { value: dy });
    fireEvent(svg, move);
    fireEvent.mouseUp(svg, { ctrlKey: true });
    // Map units moved, times the map's on-screen scale: the pixels it moved.
    expect((panY() - before) * drawnArea(container).scale).toBeCloseTo(dy, 6);
  });

  // Controls: these passed before the fix and must keep passing.
  test('without the timeline the map fills the panel, as before', () => {
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(mapWith())} />);
    expect(svgHeight(container)).toBe(HEIGHT);
  });

  test('a timeline that cannot be drawn (empty range) takes no space', () => {
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }), T)} />);
    expect(container.querySelector('[data-testid="weathermap-timeline"]')).toBeNull();
    expect(svgHeight(container)).toBe(HEIGHT);
  });
});

// The built-in animation legend sat at the panel's bottom-left corner
// whether or not the bar showed, so it covered the bar's time label (#677).
// It now sits above the bar, as the corner timestamp does.
describe('the animation legend sits above the timeline bar (#677)', () => {
  const animated = (opts: { timeline?: boolean } = {}) => {
    const wm = mapWith(opts);
    wm.settings.animation = { enabled: true };
    return wm;
  };
  // The legend's offset from the panel's bottom edge: its CSS `bottom`, which
  // is 1% of the panel, plus the bar's height while the bar shows.
  const legendLift = (container: HTMLElement) => {
    const legend = container.querySelector('[data-testid="animation-legend"]') as HTMLElement;
    expect(legend).not.toBeNull();
    const bottom = legend.style.bottom.replace(/\s+/g, ' ');
    if (bottom === '') {
      return { inline: false, px: 0 };
    }
    const match = /^calc\(1% \+ ([\d.]+)px\)$/.exec(bottom);
    expect(match).not.toBeNull();
    return { inline: true, px: Number(match![1]) };
  };

  test("live, it clears the bar, so the bar's time label shows", () => {
    fakeBarLayout();
    const { container, getByText } = render(<WeathermapPanel {...propsFor(animated({ timeline: true }))} />);
    expect(getByText('Live (latest)')).toBeInTheDocument();
    // Its bottom edge is at or above the bar's top edge.
    expect(legendLift(container).px).toBeGreaterThanOrEqual(barHeight);
  });

  test('a taller bar lifts it further', () => {
    barHeight = 60;
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(animated({ timeline: true }))} />);
    expect(legendLift(container).px).toBeGreaterThanOrEqual(60);
  });

  test('turning the timeline off brings it back to the corner, as before', () => {
    fakeBarLayout();
    const { container, rerender } = render(<WeathermapPanel {...propsFor(animated({ timeline: true }))} />);
    expect(legendLift(container).inline).toBe(true);
    rerender(<WeathermapPanel {...propsFor(animated())} />);
    expect(legendLift(container)).toEqual({ inline: false, px: 0 });
  });
});

// Under a scaled ancestor (a transform: scale(), or zoom) every box on
// screen is scaled, and a CSS pixel isn't a screen pixel. The bar's height was
// read on screen and given to the map and the animation legend in CSS pixels:
// at 0.8 the map reached 9 px under a 45 px bar and the legend sat 9 px into
// it; at 1.1 a seam was left above the bar. It is now read in CSS pixels.
describe('under a scaled ancestor the bar is measured in CSS pixels', () => {
  const animated = () => {
    const wm = mapWith({ timeline: true });
    wm.settings.animation = { enabled: true };
    return wm;
  };
  const isPanel = (el: HTMLElement) => el.querySelector(':scope > svg[id^="nw-"]') !== null;
  let restore: (() => void) | undefined;
  // The panel and the bar on screen at `scale` times their CSS size (or
  // `scaleY` times down); the panel's layout size (offsetWidth,
  // offsetHeight) in CSS pixels.
  const fakeScaledLayout = (scale: number, scaleY = scale) => {
    const real = HTMLElement.prototype.getBoundingClientRect;
    rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const box = (left: number, top: number, width: number, height: number) =>
        ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
      if (this.dataset.testid === 'weathermap-timeline') {
        return box(0, (HEIGHT - barHeight) * scaleY, WIDTH * scale, barHeight * scaleY);
      }
      if (isPanel(this)) {
        return box(0, 0, WIDTH * scale, HEIGHT * scaleY);
      }
      return real.call(this);
    });
    const saved = (['offsetWidth', 'offsetHeight'] as const).map(
      (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)!] as const
    );
    saved.forEach(([name, descriptor]) =>
      Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get(this: HTMLElement) {
          return isPanel(this) ? (name === 'offsetWidth' ? WIDTH : HEIGHT) : descriptor.get!.call(this);
        },
      })
    );
    restore = () =>
      saved.forEach(([name, descriptor]) => Object.defineProperty(HTMLElement.prototype, name, descriptor));
  };
  afterEach(() => {
    restore?.();
    restore = undefined;
  });
  const legendBottom = (container: HTMLElement) =>
    (container.querySelector('[data-testid="animation-legend"]') as HTMLElement).style.bottom;

  test.each([
    ['scaled to 0.8', 0.8, 0.8, 45],
    ['zoomed to 1.1', 1.1, 1.1, 45],
    // 60 x 1.1 on screen, divided by 1.1, is 59.99999999999999: not 59.
    ['zoomed to 1.1, a 60 px bar', 1.1, 1.1, 60],
    // The bar's height takes the scale down, not across.
    ['scaled to 0.8 down only', 1, 0.8, 45],
  ])('%s: the map ends where the bar begins, and the animation legend sits on it', (_, scale, scaleY, bar) => {
    barHeight = bar;
    fakeScaledLayout(scale, scaleY);
    const { container } = render(<WeathermapPanel {...propsFor(animated())} />);
    expect(svgHeight(container)).toBe(HEIGHT - bar);
    expect(legendBottom(container)).toBe(`calc(1% + ${bar}px)`);
  });
});

// The bar's number box showed the slider's 0 to 500 step index ("490"), a
// number that means nothing to a viewer and was clipped to "50" on a narrow
// panel. The time label beside the track already says where the handle is.
describe('the timeline bar shows the time, not the slider step index', () => {
  const bar = () => {
    const { container, getByRole } = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }))} />);
    return { container, slider: getByRole('slider') };
  };

  test("Grafana's number box beside the track is hidden", () => {
    const { container } = bar();
    const track = container.querySelector('[data-testid="weathermap-timeline-track"]')!;
    const box = track.querySelector('.rc-slider + div') as HTMLElement;
    // Grafana's box holds the step index; it is there, but not shown.
    expect(box.querySelector('input')).toHaveValue('500');
    // jsdom applies style rules in document order, not by specificity, so read
    // the rule itself: one that matches the box and hides it. In a browser it
    // wins over Grafana's own display (two classes and a tag against one class).
    const hiding = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
      .filter((rule) => rule.style.display === 'none' && box.matches(rule.selectorText));
    expect(hiding.map((rule) => rule.selectorText)).toEqual([expect.stringMatching(/\.rc-slider ?\+ ?div$/)]);
  });

  test("the track leaves room for the handle at either end, now the box isn't there", () => {
    const { container } = bar();
    const track = container.querySelector('[data-testid="weathermap-timeline-track"]')!;
    const { paddingLeft, paddingRight, marginLeft, marginRight } = getComputedStyle(track);
    // theme.spacing(1.5): 12 px. As padding: Grafana's slider takes its
    // parent's margin ("inherit"), and a margin here overflowed the bar by it.
    expect([paddingLeft, paddingRight]).toEqual(['12px', '12px']);
    expect([marginLeft, marginRight]).toEqual(['', '']);
  });

  test('the handle still moves with the arrow keys, and the label gives the time', () => {
    const { container, slider } = bar();
    expect(getComputedStyle(slider).display).not.toBe('none');
    fireEvent.keyDown(slider, { key: 'ArrowLeft', keyCode: 37 });
    const label = container.querySelector('[data-testid="weathermap-timeline"] > span')!;
    // One step of 500 back from the end of a one-hour range: 7.2 s earlier.
    expect(label.textContent).toBe('2026-03-01 11:59:52');
  });
});

// Recorded before the fix. A map without the timeline renders the same DOM,
// attribute for attribute and style for style; so does a map with it while no
// layout is measured (jsdom), which is how every other test sees it.
describe('maps the fix must not change (#616)', () => {
  const omit = ['[data-testid="weathermap-timeline"] > div'];
  test('without the timeline, with the bar layout faked', () => {
    fakeBarLayout();
    const { container } = render(<WeathermapPanel {...propsFor(mapWith())} />);
    expect(normalizeRender(container.firstElementChild!, { omit })).toMatchSnapshot();
  });

  test('with the timeline, before any layout', () => {
    const { container } = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }))} />);
    expect(normalizeRender(container.firstElementChild!, { omit })).toMatchSnapshot();
  });
});

// The handle's aria-valuenow is the slider's 0 to 500 step index. With the
// number box hidden (#705), a screen reader heard "250", not a time. The
// handle now says the time label's text.
describe('the timeline handle says the time, not the step index', () => {
  const bar = () => {
    const utils = render(<WeathermapPanel {...propsFor(mapWith({ timeline: true }))} />);
    const label = () => utils.container.querySelector('[data-testid="weathermap-timeline"] > span')!.textContent;
    return { ...utils, slider: utils.getByRole('slider'), label };
  };
  const stepBack = (slider: HTMLElement) => fireEvent.keyDown(slider, { key: 'ArrowLeft', keyCode: 37 });

  test('live, it says "Live (latest)", as the label does', () => {
    const { slider, label } = bar();
    expect(slider).toHaveAttribute('aria-valuenow', '500');
    expect(label()).toBe('Live (latest)');
    expect(slider).toHaveAttribute('aria-valuetext', 'Live (latest)');
  });

  test('stepped back, it says the time the label shows', () => {
    const { slider, label } = bar();
    // One step of 500 back from the end of a one-hour range: 7.2 s earlier.
    stepBack(slider);
    expect(label()).toBe('2026-03-01 11:59:52');
    expect(slider).toHaveAttribute('aria-valuetext', '2026-03-01 11:59:52');
    stepBack(slider);
    expect(slider).toHaveAttribute('aria-valuetext', '2026-03-01 11:59:45');
  });

  test('back to live with the Live button, it says "Live (latest)" again', () => {
    const { slider, getByRole } = bar();
    stepBack(slider);
    fireEvent.click(getByRole('button', { name: 'Live' }));
    expect(getByRole('slider')).toHaveAttribute('aria-valuetext', 'Live (latest)');
  });
});
