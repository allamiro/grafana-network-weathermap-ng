// Maps saved without a tooltip text colour (older maps, or hand-written JSON)
// used to get 'white' filled in on load. The tooltip background of such a map
// comes from the current theme's canvas, so on the light theme the tooltip was
// white text on a near-white box. A missing text colour is now worked out from
// the tooltip background when the panel draws (black on the light canvas,
// white on the dark one), in memory only: the map written back keeps none. A
// saved text colour is drawn exactly as saved.
import React from 'react';
import {
  colorManipulator,
  createTheme,
  dateTime,
  FieldType,
  GrafanaTheme2,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { ThemeContext, TimeSeries } from '@grafana/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme as testTheme } from './testData';
import { CURRENT_VERSION, handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));
const chart = jest.mocked(TimeSeries);
beforeEach(() => chart.mockClear());

const light = createTheme({ colors: { mode: 'light' } });
const dark = createTheme({ colors: { mode: 'dark' } });

// A saved map with tooltip settings but no text colour and no background, as
// maps saved before those settings existed. `version` decides whether the
// panel migrates it on load (older) or draws it as saved (current).
const savedMap = (version: number, tooltip: Record<string, unknown> = {}): Weathermap => {
  const wm = JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(testTheme), testTheme)));
  wm.version = version;
  wm.links[0].sides.A.query = 'out';
  wm.links[0].sides.Z.query = 'in';
  wm.settings.tooltip = { fontSize: 9, inboundColor: '#00cf00', outboundColor: '#fade2a', ...tooltip };
  return wm;
};

const renderIn = (theme: GrafanaTheme2, weathermap: Weathermap) => {
  const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
  const onOptionsChange = jest.fn();
  const props = {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 2000] },
            { name: 'out', type: FieldType.number, values: [10, 20] },
            { name: 'in', type: FieldType.number, values: [30, 40] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: 'utc',
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  render(
    <ThemeContext.Provider value={theme}>
      <WeathermapPanel {...props} />
    </ThemeContext.Provider>
  );
  return onOptionsChange;
};

// Hover the first link; return the tooltip box's text and background colours
// as hex, and the colour the tooltip graph draws its value axis labels in.
const hoverTooltip = () => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
  const style = getComputedStyle(screen.getByTestId('weathermap-link-tooltip'));
  const props = chart.mock.calls[chart.mock.calls.length - 1][0];
  const axis = props.tweakAxis!({} as never, { type: FieldType.number } as never) as { color?: string };
  return {
    text: colorManipulator.asHexString(style.color).toLowerCase(),
    background: colorManipulator.asHexString(style.backgroundColor).toLowerCase(),
    axis: axis.color && colorManipulator.asHexString(axis.color).toLowerCase(),
  };
};

const contrast = (a: string, b: string) => colorManipulator.getContrastRatio(a, b);

describe('a saved map with no tooltip text colour', () => {
  test.each([
    ['an older map (migrated on load)', CURRENT_VERSION - 1],
    ['a current map (drawn as saved)', CURRENT_VERSION],
  ])('%s gets readable dark text on the light theme', (_, version) => {
    renderIn(light, savedMap(version));
    const { text, background, axis } = hoverTooltip();
    expect(background).toBe(colorManipulator.asHexString(light.colors.background.canvas).toLowerCase());
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
    expect(text).toBe('#000000');
    // The tooltip graph's axis labels follow the same colour.
    expect(axis).toBe('#000000');
  });

  test.each([CURRENT_VERSION - 1, CURRENT_VERSION])('version %s keeps white text on the dark theme', (version) => {
    renderIn(dark, savedMap(version));
    const { text, axis } = hoverTooltip();
    expect(text).toBe('#ffffff');
    expect(axis).toBe('#ffffff');
  });

  test('the text colour follows a saved tooltip background, not the theme', () => {
    renderIn(dark, savedMap(CURRENT_VERSION, { backgroundColor: '#f4f4f4' }));
    expect(hoverTooltip().text).toBe('#000000');
  });

  test.each([
    ['black', '#ffffff'],
    ['white', '#000000'],
    ['transparent', '#000000'],
    ['not-a-color', '#000000'],
  ])('a missing text colour handles CSS background %s safely', (backgroundColor, expected) => {
    const wm = savedMap(CURRENT_VERSION, { backgroundColor });
    const saved = JSON.stringify(wm);
    renderIn(light, wm);
    expect(hoverTooltip().text).toBe(expected);
    expect(JSON.stringify(wm)).toBe(saved);
  });

  test('the worked-out colour is never written back', () => {
    const onOptionsChange = renderIn(light, savedMap(CURRENT_VERSION - 1));
    // The pre-existing schema migration may persist, but never the derived colour.
    for (const [{ weathermap }] of onOptionsChange.mock.calls) {
      expect(weathermap.settings.tooltip.textColor).toBeUndefined();
    }
  });
});

test('a current map resolves its missing text colour without any write-back', () => {
  const onOptionsChange = renderIn(light, savedMap(CURRENT_VERSION));
  expect(hoverTooltip().text).toBe('#000000');
  expect(onOptionsChange).not.toHaveBeenCalled();
});

describe('a saved map with a tooltip text colour', () => {
  test.each([
    ['light', light],
    ['dark', dark],
  ])('draws it exactly as saved on the %s theme', (_, theme) => {
    renderIn(theme, savedMap(CURRENT_VERSION - 1, { textColor: 'white', backgroundColor: '#fbfbfb' }));
    const { text, axis } = hoverTooltip();
    expect(text).toBe('#ffffff');
    expect(axis).toBe('#ffffff');
  });

  test('keeps a coloured saved text colour as is', () => {
    const onOptionsChange = renderIn(light, savedMap(CURRENT_VERSION - 1, { textColor: '#ff7700' }));
    expect(hoverTooltip().text).toBe('#ff7700');
    for (const [{ weathermap }] of onOptionsChange.mock.calls) {
      expect(weathermap.settings.tooltip.textColor).toBe('#ff7700');
    }
  });
});
