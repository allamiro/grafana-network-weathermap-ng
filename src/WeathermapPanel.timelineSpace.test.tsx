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
