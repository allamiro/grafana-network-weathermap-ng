// The box grids (#722) are a pure lookup: placing port labels, ✕ badges and
// grown labels with them must draw exactly what checking every box draws.
// Each map here is drawn twice, once with boxIndex as it is and once with a
// stand-in that hands back every box (what the code did before the grids),
// and the two drawings must be the same, byte for byte. In the corpus
// project, beside the upgrade corpus (#559): it draws every corpus map four
// times, too slow for the unit run.
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { DataFrame, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { boxIndex, MovingBoxIndex } from './labelGrowth';
import { CorpusEntry, corpusFrames, normalizedMarkup, TIME_RANGE } from './test/upgradeCorpusHarness';
import { corpusOptions, replaceVariables } from './test/upgradeCorpusData';
import { measureTextLikeABrowser } from './test/labelGeometry';
import { largeMap, seriesName } from '../scripts/perf/large-map';
import type { Box } from './utils';

type Json = any;

jest.mock('./labelGrowth', () => {
  const actual = jest.requireActual('./labelGrowth');
  return { ...actual, boxIndex: jest.fn(actual.boxIndex) };
});
const { boxIndex: realIndex } = jest.requireActual('./labelGrowth') as { boxIndex: typeof boxIndex };
// Every box, in list order, whatever is asked: checking all of them. So a
// box that moves (`add`) is found wherever it is, as it is.
const everyBox = (boxes: Box[]): MovingBoxIndex => ({ near: () => boxes.map((_, k) => k), add: () => {} });

// Text measured as a browser does, so labels have their real widths.
measureTextLikeABrowser();

const DIR = path.join(__dirname, 'test', 'upgrade-corpus');
const manifest: CorpusEntry[] = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const load = (entry: CorpusEntry): Json =>
  corpusOptions(JSON.parse(fs.readFileSync(path.join(DIR, entry.file), 'utf8')));

const panelProps = (options: Json, series: DataFrame[], width: number, height: number) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options,
    fieldConfig: { defaults: {}, overrides: [] },
    width,
    height,
    title: 'box index',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: jest.fn(),
    onFieldConfigChange: jest.fn(),
    onChangeTimeRange: jest.fn(),
    eventBus: { publish: jest.fn(), subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })), getStream: jest.fn() },
  }) as unknown as PanelProps<Json>;

// The map as drawn, with the grids or with every box. Also how many grids
// were asked for, so a drawing that never reaches them can't pass.
const drawn = async (options: Json, series: DataFrame[], width: number, height: number, grids: boolean) => {
  const index = boxIndex as jest.Mock;
  index.mockClear();
  index.mockImplementation(grids ? realIndex : everyBox);
  try {
    const { container } = render(<WeathermapPanel {...panelProps(options, series, width, height)} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = container.querySelector('svg[id^="nw-"]');
    return { markup: svg ? normalizedMarkup(svg) : '', grids: index.mock.calls.length };
  } catch (e) {
    return { markup: `crashed: ${String((e as Error)?.message ?? e).split('\n')[0]}`, grids: index.mock.calls.length };
  } finally {
    cleanup();
  }
};

// The minimum on, where the map's font sizes can carry it.
const withMinimum = (options: Json): Json => {
  const fontSizing = options?.weathermap?.settings?.fontSizing;
  if (!fontSizing || typeof fontSizing !== 'object' || Array.isArray(fontSizing)) {
    return options;
  }
  const on = structuredClone(options);
  on.weathermap.settings.fontSizing.minOnScreen = 9;
  return on;
};

jest.setTimeout(240000);

describe('the box grids draw every map exactly as checking every box does (#722)', () => {
  let used = 0;
  test.each(manifest.map((e) => [e.id, e] as const))(
    '%s: as saved at 1000 x 700, and with Minimum Label Size at 400 x 240',
    async (_id, entry) => {
      const saved = load(entry);
      // The 400-node map takes seconds a render; it is drawn as saved only.
      const big = (saved?.weathermap?.nodes?.length ?? 0) > 200;
      const cases: Array<[Json, number, number]> = big
        ? [[saved, 1000, 700]]
        : [
            [saved, 1000, 700],
            [withMinimum(saved), 400, 240],
          ];
      for (const [options, w, h] of cases) {
        const series = corpusFrames(options?.weathermap);
        const fast = await drawn(options, series, w, h, true);
        const every = await drawn(options, series, w, h, false);
        used += fast.grids;
        // Compared as a boolean: a failure names the map, not two long dumps.
        expect({ size: `${w}x${h}`, same: fast.markup === every.markup }).toEqual({ size: `${w}x${h}`, same: true });
      }
    }
  );

  // The control: the corpus reaches the grids, so the comparisons above
  // compare something.
  test('control: the corpus maps placed labels with the grids', () => {
    expect(used).toBeGreaterThan(100);
  });
});

describe('the box grids draw the 500-node scale map exactly as checking every box does (#722)', () => {
  test('with zones, link types, names, port labels, Minimum Label Size and down links', async () => {
    const wm = largeMap({
      nodes: 500,
      links: 1000,
      zones: true,
      linkTypes: true,
      linkNames: true,
      portLabels: true,
      minLabelSize: 9,
    }) as Json;
    // Every seventh link down, for its ✕ badges.
    wm.links.forEach((l: Json, i: number) => {
      if (i % 7 === 0) {
        l.statusQuery = 'down';
      }
    });
    const frame = (name: string, value: number) =>
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'Value', type: FieldType.number, values: [value, value], config: { displayNameFromDS: name } },
        ],
      });
    const series = [
      ...Array.from({ length: 2000 }, (_, i) => frame(seriesName('link', i), ((i * 7919) % 1000) * 1e7)),
      ...Array.from({ length: 500 }, (_, i) => frame(seriesName('node', i), 1)),
      frame('down', 0),
    ];
    const options = { weathermap: wm };
    const fast = await drawn(options, series, 1600, 900, true);
    const every = await drawn(options, series, 1600, 900, false);
    expect(fast.grids).toBeGreaterThan(0);
    expect(fast.markup).toContain('link-down-marker');
    expect(fast.markup.length).toBeGreaterThan(100000);
    expect(fast.markup === every.markup).toBe(true);
  });
});
