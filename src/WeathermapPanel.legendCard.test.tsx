// The status legend's card (#722): in the light theme its colors follow a
// dark map's background, and the link type markers in it are big enough to
// read.
//
// Every demo map is drawn on a dark background. In the light theme the
// status and animation legends were white cards on it, which stood out more
// than the map did and disagreed with the color scale, whose text follows
// the map's background. And the legend's link type markers ("F", "P",
// "Cu") were 7.5 and 6 px, whatever the map's labels.
import React from 'react';
import {
  colorManipulator,
  createTheme,
  getDefaultRelativeTimeRange,
  getTimeZone,
  GrafanaTheme2,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { ThemeContext } from '@grafana/ui';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme as testTheme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';
import { legendCardTheme } from 'legendCard';

const DARK = createTheme({ colors: { mode: 'dark' } });
const LIGHT = createTheme({ colors: { mode: 'light' } });

const frame = (name: string) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values: [10, 20], config: { displayNameFromDS: name } },
    ],
  });

const mapWith = (background: string, mutate?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(testTheme), testTheme);
  wm.links[0].sides.A.query = 'A QUERY';
  wm.links[0].sides.Z.query = 'Z QUERY';
  wm.settings.panel.backgroundColor = background;
  wm.settings.statusLegend = {
    enabled: true,
    position: { x: 1, y: 1 },
    items: [{ color: '#73BF69', label: 'up' }],
    linkTypes: true,
  };
  wm.settings.animation = { ...wm.settings.animation, enabled: true, showLegend: true };
  mutate?.(wm);
  return wm;
};

const renderIn = (theme: GrafanaTheme2, wm: Weathermap) =>
  render(
    <ThemeContext.Provider value={theme}>
      <WeathermapPanel
        {...({
          id: 1,
          data: {
            state: LoadingState.Done,
            series: [frame('A QUERY'), frame('Z QUERY')],
            timeRange: getDefaultRelativeTimeRange(),
          },
          timeRange: getDefaultRelativeTimeRange(),
          timeZone: getTimeZone(),
          options: { weathermap: wm },
          width: 800,
          height: 600,
          fieldConfig: {},
          renderCounter: 1,
          title: 'T',
          eventBus: {},
          onOptionsChange: jest.fn(),
        } as unknown as PanelProps<SimpleOptions>)}
      />
    </ThemeContext.Provider>
  );

const hex = (color: string) => colorManipulator.asHexString(color).toLowerCase();
const card = (testId: string) => {
  const style = getComputedStyle(screen.getByTestId(testId));
  return { background: hex(style.backgroundColor), text: style.color ? hex(style.color) : '' };
};

describe('the legend cards follow the map background (#722)', () => {
  test.each(['status-legend', 'animation-legend'])(
    'the %s on a dark map in the light theme is a dark card with light text',
    (testId) => {
      renderIn(LIGHT, mapWith('#111217'));
      const { background, text } = card(testId);
      expect(background).toBe(hex(DARK.colors.background.secondary));
      expect(text).toBe(hex(DARK.colors.text.primary));
      expect(colorManipulator.getContrastRatio(text, background)).toBeGreaterThanOrEqual(4.5);
    }
  );

  // A map whose background matches the theme keeps exactly the card it had:
  // the theme's own colors, and no text color of the status legend's own
  // (it takes the panel's, as it always did). So does every map in the dark
  // theme, Grafana's default, a light one included.
  test.each([
    ['a dark map in the dark theme', DARK, '#111217'],
    ['a light map in the light theme', LIGHT, '#ffffff'],
    ['a map with no background color of its own', LIGHT, ''],
    ['a light map in the dark theme', DARK, '#ffffff'],
  ])('%s keeps the theme card', (_name, theme, background) => {
    renderIn(theme, mapWith(background));
    expect(card('status-legend').background).toBe(hex(theme.colors.background.secondary));
    expect(screen.getByTestId('status-legend').style.color).toBe('');
    expect(card('animation-legend')).toEqual({
      background: hex(theme.colors.background.secondary),
      text: hex(theme.colors.text.primary),
    });
  });
});

test('control: a backdrop that is no color it can read keeps the theme card (#722)', () => {
  expect(legendCardTheme(LIGHT, 'not a color')).toBe(LIGHT);
  expect(legendCardTheme(LIGHT, '#111217')).not.toBe(LIGHT);
});

describe("the status legend's link type markers are big enough to read (#722)", () => {
  const marker = () => {
    const rows = screen.getAllByTestId('status-legend-link-type');
    return rows.map((row) => ({
      text: row.querySelector('text')!.textContent,
      font: parseFloat(row.querySelector('text')!.getAttribute('font-size')!),
      r: parseFloat(row.querySelector('circle')!.getAttribute('r')!),
      svgHeight: parseFloat(row.querySelector('svg')!.getAttribute('height')!),
    }));
  };
  const typed = (minOnScreen: number | undefined, link: number) => (wm: Weathermap) => {
    wm.links.push({ ...structuredClone(wm.links[0]), id: 'second' });
    Object.assign(wm.links[0], { type: 'fiber' });
    Object.assign(wm.links[1], { type: 'copper' });
    wm.settings.fontSizing = { ...wm.settings.fontSizing, link, minOnScreen };
  };

  test('with Minimum Label Size on, at least that size, as every other label', () => {
    renderIn(DARK, mapWith('#111217', typed(9, 7)));
    const [fiber, copper] = marker();
    expect(fiber).toMatchObject({ text: 'F', font: 9 });
    expect(copper).toMatchObject({ text: 'Cu', font: 9 });
    // The circle holds its letters, and the sample is as tall as the circle.
    expect(fiber.r).toBeGreaterThanOrEqual(fiber.font * 0.8);
    expect(copper.r).toBeGreaterThanOrEqual(copper.font);
    expect(copper.svgHeight).toBe(2 * copper.r + 2);
  });

  test("with it off, at least the map's value label size", () => {
    renderIn(DARK, mapWith('#111217', typed(undefined, 10)));
    expect(marker().map((m) => [m.text, m.font])).toEqual([
      ['F', 10],
      ['Cu', 10],
    ]);
  });

  test("no bigger than the legend's own text, however big the value labels", () => {
    renderIn(DARK, mapWith('#111217', typed(undefined, 20)));
    expect(marker().map((m) => [m.text, m.font])).toEqual([
      ['F', 12],
      ['Cu', 12],
    ]);
  });

  test('the names beside the markers line up: every sample is as wide as the widest', () => {
    // 7 px labels: "Cu" grows to 7 px, a circle of 7; "F" stays 7.5 px in 6.
    renderIn(DARK, mapWith('#111217', typed(undefined, 7)));
    const rows = screen.getAllByTestId('status-legend-link-type');
    expect(marker().map((m) => [m.text, m.font])).toEqual([
      ['F', 7.5],
      ['Cu', 7],
    ]);
    const widths = rows.map((row) => row.querySelector('svg')!.getAttribute('width'));
    expect(widths).toEqual(['46', '46']);
  });

  test('a map whose labels are smaller keeps its markers exactly as they were', () => {
    renderIn(DARK, mapWith('#111217', typed(undefined, 5)));
    expect(marker()).toEqual([
      { text: 'F', font: 7.5, r: 6, svgHeight: 14 },
      { text: 'Cu', font: 6, r: 6, svgHeight: 14 },
    ]);
  });
});

// The status legend's color swatches are dots (#722). Drawn with the theme's
// default radius, they were round only where that radius is half their size
// or more: Grafana 12 and 13 (6 px), not Grafana 11 (2 px), where they were
// squares. The Unknown swatch, a dashed outline, is the same shape.
describe("the status legend's swatches are round on every Grafana (#722)", () => {
  const round = (el: Element) => {
    const style = getComputedStyle(el);
    const radius = style.borderRadius;
    const size = Math.min(parseFloat(style.width), parseFloat(style.height));
    return radius.endsWith('%') ? parseFloat(radius) >= 50 : parseFloat(radius) >= size / 2;
  };
  const unknownToo = (wm: Weathermap) => {
    wm.settings.missingData = 'unknown';
    wm.links[0].sides.A.query = 'NOT RETURNED';
  };
  test.each([
    ['Grafana 11 (2 px radius)', 2],
    ['Grafana 12 and 13 (6 px radius)', 6],
  ])('%s', (_name, borderRadius) => {
    const theme = createTheme({ colors: { mode: 'dark' }, shape: { borderRadius } });
    expect(theme.shape.radius.default).toBe(`${borderRadius}px`);
    renderIn(theme, mapWith('#111217', unknownToo));
    const legend = screen.getByTestId('status-legend');
    const swatch = legend.querySelector(':scope > div > span')!;
    expect(swatch).toHaveStyle({ backgroundColor: '#73BF69' });
    expect(parseFloat(getComputedStyle(swatch).width)).toBeGreaterThan(0);
    expect(round(swatch)).toBe(true);
    const unknown = screen.getByTestId('status-legend-unknown').querySelector('span')!;
    expect(round(unknown)).toBe(true);
  });

  test('control: a square swatch is told from a round one', () => {
    const el = document.createElement('span');
    el.style.cssText = 'width: 10px; height: 10px; border-radius: 2px';
    document.body.appendChild(el);
    expect(round(el)).toBe(false);
    el.style.borderRadius = '100%';
    expect(round(el)).toBe(true);
    el.remove();
  });
});
