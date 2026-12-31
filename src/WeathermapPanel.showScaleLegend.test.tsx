// Show Scale Legend (#800): settings.scale.showLegend. Saved as false, no form
// of the color legend is drawn: the full legend, the compact bar of a narrow
// panel, the stack of scale profile blocks. The links keep their colors, which
// clearing the thresholds and the title, how a map on the default scale got
// rid of its legend before, cost. Absent, and anything but false, draws it as
// before.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { ScaleProfile, SimpleOptions, Threshold, Weathermap } from './types';
import { getData2, theme } from './testData';
import { handleVersionedStateUpdates, needsMigration } from './utils';
import { normalizeRender } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
type Size = { width: number; height: number };
// The map is designed 600 px wide: shown 1000 px wide it has the full legend,
// shown 400 px wide, shrunk, the compact bar (#545).
const FULL: Size = { width: 1000, height: 600 };
const COMPACT: Size = { width: 400, height: 300 };
const SIZES: Array<[string, Size]> = [
  ['the full legend', FULL],
  ['the compact bar on a narrow panel', COMPACT],
];

// 25 of 100 is in the first band, 95 of 100 in the last.
const BANDS: Threshold[] = [
  { percent: 0, color: '#112233' },
  { percent: 50, color: '#445566' },
  { percent: 90, color: '#778899' },
];
const series = ['low', 'high'].map((name, i) =>
  toDataFrame({
    refId: name,
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name, type: FieldType.number, values: [[25, 95][i], [25, 95][i]] },
    ],
  })
);

const panelProps = (wm: Weathermap, size: Size, data: object = {}) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange, ...data },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    ...size,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

type Edit = (wm: Weathermap) => void;
const mapWith = (...edits: Edit[]) => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.scale = BANDS;
  wm.settings.scale.title = 'Traffic Load';
  wm.settings.statusLegend = {
    enabled: true,
    position: { x: 50, y: 50 },
    items: [{ color: '#73BF69', label: 'up' }],
  };
  wm.links.forEach((link) => {
    link.sides.A = { ...link.sides.A, query: 'low', bandwidth: 100 };
    link.sides.Z = { ...link.sides.Z, query: 'high', bandwidth: 100 };
  });
  edits.forEach((edit) => edit(wm));
  return wm;
};
const show =
  (value: unknown): Edit =>
  (wm) => {
    (wm.settings.scale as unknown as Record<string, unknown>).showLegend = value;
  };
const profileOn =
  (links: number[], profile: Partial<ScaleProfile> = {}): Edit =>
  (wm) => {
    wm.scaleProfiles = [{ id: 'rx', name: 'Optical Rx', thresholds: BANDS, legend: { show: true }, ...profile }];
    links.forEach((i) => (wm.links[i].scaleProfile = 'rx'));
  };

const LEGEND = '[data-testid="color-scale"], [data-testid="color-scale-stack"]';
const legendEls = (container: Element) => Array.from(container.querySelectorAll(LEGEND));
const restOfPanel = (container: HTMLElement) =>
  normalizeRender(container.firstElementChild!, {
    omit: ['[data-testid="color-scale"]', '[data-testid="color-scale-stack"]'],
  });
const panelOf = (wm: Weathermap, size: Size) => render(<WeathermapPanel {...panelProps(wm, size)} />).container;

describe('Show Scale Legend off draws no color legend (#800)', () => {
  test.each(SIZES)('%s: gone, and the rest of the panel, link colors included, is as it was', (_, size) => {
    const on = panelOf(mapWith(), size);
    const off = panelOf(mapWith(show(false)), size);
    expect(legendEls(on)).toHaveLength(1);
    expect(legendEls(off)).toEqual([]);
    expect(restOfPanel(off)).toEqual(restOfPanel(on));
    // Not vacuous: the links are drawn in the scale's colors.
    const strokes = Array.from(off.querySelectorAll('[data-testid="link"] polyline'), (el) =>
      el.getAttribute('stroke')
    );
    expect(strokes).toEqual(['#112233', '#778899', '#112233', '#778899']);
    expect(off.querySelector('[data-testid="status-legend"]')).toHaveTextContent('up');
  });

  test.each([
    ['one link on a profile', [0]],
    ['every link on a profile', [0, 1]],
  ])('%s: no profile block either, though the profile asks for one', (_, links) => {
    SIZES.forEach(([, size]) => {
      expect(legendEls(panelOf(mapWith(profileOn(links)), size)).length).toBeGreaterThan(0);
      expect(legendEls(panelOf(mapWith(profileOn(links), show(false)), size))).toEqual([]);
    });
  });
});

describe('only a saved false hides it', () => {
  // Hand-edited or half-saved JSON must not lose a legend by accident.
  test.each([
    ['true', true],
    ['undefined, what turning it back on sets', undefined],
    ['null', null],
    ['0', 0],
    ['an empty string', ''],
    ['the text "false"', 'false'],
  ])('%s draws the same panel as a map saved before the option', (_, value) => {
    SIZES.forEach(([, size]) => {
      const before = normalizeRender(panelOf(mapWith(), size).firstElementChild!);
      expect(normalizeRender(panelOf(mapWith(show(value)), size).firstElementChild!)).toEqual(before);
    });
  });

  test('false survives a save, a reload and the migration of an older map', () => {
    const saved: Weathermap = JSON.parse(JSON.stringify(mapWith(show(false))));
    expect(needsMigration(saved)).toBe(false);
    expect(handleVersionedStateUpdates(saved, theme).settings.scale.showLegend).toBe(false);
    const older = { ...JSON.parse(JSON.stringify(saved)), version: 1 } as Weathermap;
    expect(needsMigration(older)).toBe(true);
    expect(handleVersionedStateUpdates(older, theme).settings.scale.showLegend).toBe(false);
  });

  test('a map that never had it is not given one', () => {
    expect(handleVersionedStateUpdates(getData2(theme), theme).settings.scale).not.toHaveProperty('showLegend');
  });
});

test('hidden in the editor while an error shows, the legend lets the notice go back to its usual place', () => {
  // On a narrow panel the notice moves beside the legend's title (#668), with
  // inline styles. With the legend gone nothing is left to keep clear of.
  const wide = { left: 0, right: 402, top: 0, bottom: 400 };
  const title = { left: 20, right: 90, top: 10, bottom: 32 };
  const rect = (b: typeof wide) =>
    ({ ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top }) as DOMRect;
  const none = { left: 0, right: 0, top: 0, bottom: 0 };
  const elementRect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.dataset.testid === 'weathermap-data-notice') {
      const left = this.style.left ? parseFloat(this.style.left) : 74;
      return rect({ left, right: left + 254, top: 8, bottom: 26 });
    }
    return rect(this.querySelector(':scope > [data-testid="weathermap-data-notice"]') ? wide : none);
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      return rect((this.startContainer as HTMLElement).closest?.('[data-testid="scale-item"]') ? none : title);
    },
  });
  try {
    const narrow = { width: 402, height: 400 };
    const failed = { state: LoadingState.Error, series: [], error: { message: 'no such host' } };
    const small: Edit = (wm) => (wm.settings.panel.panelSize = { width: 200, height: 200 });
    const { rerender } = render(<WeathermapPanel {...panelProps(mapWith(small), narrow, failed)} />);
    const notice = screen.getByTestId('weathermap-data-notice');
    expect(notice.style.left).toBe('98px');

    rerender(<WeathermapPanel {...panelProps(mapWith(small, show(false)), narrow, failed)} />);
    expect(screen.getByTestId('weathermap-data-notice')).toBe(notice);
    expect(notice.getAttribute('style') ?? '').toBe('');

    rerender(<WeathermapPanel {...panelProps(mapWith(small), narrow, failed)} />);
    expect(notice.style.left).toBe('98px');
  } finally {
    elementRect.mockRestore();
    delete (Range.prototype as Partial<Range>).getBoundingClientRect;
  }
});
