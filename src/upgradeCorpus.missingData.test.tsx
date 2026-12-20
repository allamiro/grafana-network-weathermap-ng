// Two changes of #722 to what a saved map draws, each checked on every corpus
// map against a stand-in for the code before it. This is what their entries
// in CHANGES (src/test/upgradeCorpusSuite.tsx) rest on: a corpus digest can
// only say that the elements drawn are the same, or which went.
//
// - A map saved before Missing data shows as (#568) is drawn Unknown when its
//   queries return nothing at all, where it drew every link DOWN with ✕
//   badges; whenever they return data it is drawn Down, as before. With no
//   data, each map is drawn exactly as the panel drew it with Missing data
//   shows as set to Unknown; with the corpus data, exactly as before.
// - In the light theme, the status and animation legends on a dark map are
//   cards in the dark theme's colors, not white ones. Every other element is
//   drawn exactly as before, and in the dark theme nothing changes.
//
// In the corpus project (it draws every corpus map five times more), beside
// the corpus (#559).
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, DataFrame, LoadingState, PanelProps, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { CorpusEntry, corpusFrames, normalizedMarkup, TIME_RANGE } from './test/upgradeCorpusHarness';
import { corpusOptions, replaceVariables } from './test/upgradeCorpusData';

type Json = any;

// The code before #722, or the code now (null and false).
const before = { missingData: null as null | 'unknown' | 'down', card: false };
jest.mock('./missingData', () => {
  const actual = jest.requireActual('./missingData');
  return {
    ...actual,
    drawnMissingData: (setting: unknown, returnedNothing: boolean) =>
      before.missingData === null
        ? actual.drawnMissingData(setting, returnedNothing)
        : actual.isMissingDataMode(setting)
          ? setting
          : before.missingData,
  };
});
jest.mock('./legendCard', () => {
  const actual = jest.requireActual('./legendCard');
  return {
    ...actual,
    legendCardTheme: (theme: unknown, backdrop: string) =>
      before.card ? theme : actual.legendCardTheme(theme, backdrop),
  };
});

const DIR = path.join(__dirname, 'test', 'upgrade-corpus');
const manifest: CorpusEntry[] = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const load = (entry: CorpusEntry): Json =>
  corpusOptions(JSON.parse(fs.readFileSync(path.join(DIR, entry.file), 'utf8')));
const LIGHT = createTheme({ colors: { mode: 'light' } });
const DARK = createTheme({ colors: { mode: 'dark' } });

const panelProps = (options: Json, series: DataFrame[]) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options: JSON.parse(JSON.stringify(options)),
    fieldConfig: { defaults: {}, overrides: [] },
    width: 1000,
    height: 700,
    title: 'missing data',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: jest.fn(),
    onFieldConfigChange: jest.fn(),
    onChangeTimeRange: jest.fn(),
    eventBus: { publish: jest.fn(), subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })), getStream: jest.fn() },
  }) as unknown as PanelProps<Json>;

// The panel's normalized markup, as the corpus takes it; `without` drops
// the elements with these test ids first.
const drawn = async (options: Json, series: DataFrame[], light = false, without: string[] = []): Promise<string> => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={light ? LIGHT : DARK}>
        <WeathermapPanel {...panelProps(options, series)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const root = container.firstElementChild;
    if (!root) {
      return '';
    }
    without.forEach((id) => root.querySelectorAll(`[data-testid="${id}"]`).forEach((el) => el.remove()));
    return normalizedMarkup(root);
  } catch (e) {
    return `crashed: ${e}`;
  } finally {
    quiet.forEach((s) => s.mockRestore());
    before.missingData = null;
    before.card = false;
    cleanup();
  }
};

jest.setTimeout(240000);

describe('a map saved before Missing data shows as is Unknown only when its queries return nothing (#722)', () => {
  const totals = { maps: 0, noData: 0, light: 0 };

  test.each(manifest.map((e) => [e.id, e] as const))('%s', async (_id, entry) => {
    const options = load(entry);
    const series = corpusFrames(options?.weathermap);
    totals.maps++;

    // No data: as the panel drew it set to Unknown.
    const noData = await drawn(options, []);
    before.missingData = 'unknown';
    const asUnknown = await drawn(options, []);
    before.missingData = 'down';
    const noDataBefore = await drawn(options, []);
    expect(noData).toBe(asUnknown);
    totals.noData += noData === noDataBefore ? 0 : 1;

    // The corpus data: exactly as before.
    const withData = await drawn(options, series);
    before.missingData = 'down';
    expect(withData).toBe(await drawn(options, series));

    // The light theme: only the legend cards differ.
    const cards = ['status-legend', 'animation-legend'];
    const light = await drawn(options, series, true);
    before.card = true;
    const lightBefore = await drawn(options, series, true);
    totals.light += light === lightBefore ? 0 : 1;
    const others = await drawn(options, series, true, cards);
    before.card = true;
    expect(others).toBe(await drawn(options, series, true, cards));
  });

  // The control: the corpus has maps each change applies to, so the
  // comparisons above compare something.
  test('control: maps drawn differently with no data, and in the light theme', () => {
    expect(totals.maps).toBe(manifest.length);
    expect(totals.noData).toBeGreaterThan(50);
    expect(totals.light).toBeGreaterThan(0);
  });
});
