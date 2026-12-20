// A brand-new panel shows the starter map, Node A to Node B with n/a values,
// and nothing said how to start (#557). In the editor, while the starter map
// is untouched and nothing is bound, the panel's notice now says how. Viewers
// never see it, and no saved map with nodes or links of its own ever shows it.
import fs from 'fs';
import path from 'path';
import React from 'react';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { handleVersionedStateUpdates } from 'utils';
import { theme } from 'testData';
import { WeathermapBuilder } from './forms/WeathermapBuilder';
import { isUntouchedStarterMap, STARTER_HINT } from './forms/newItemDefaults';
import { corpusMap } from './test/corpusMap';
import { emotionStyle } from './test/renderSnapshot';

// The map the editor writes for a new panel.
const starterMap = (): Weathermap => {
  const onChange = jest.fn();
  const props = {
    value: undefined,
    onChange,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  const { unmount } = render(<WeathermapBuilder {...props} />);
  unmount();
  return JSON.parse(JSON.stringify(onChange.mock.calls[0][0]));
};

let search: jest.SpyInstance;
const setEditMode = (on: boolean) => {
  search?.mockRestore();
  search = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams(on ? 'editPanel=1' : ''));
};
afterEach(() => search?.mockRestore());

const drawPanel = (weathermap: Weathermap) => {
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 300,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange: () => {},
  } as unknown as PanelProps<SimpleOptions>;
  return render(<WeathermapPanel {...props} />);
};

// Testing Library reads a no-break space as a space.
const hint = () => screen.queryByText(STARTER_HINT.replace(/\u00a0/g, ' '));

test('a new panel in the editor says how to start, as a status, not an alert', () => {
  setEditMode(true);
  drawPanel(starterMap());
  expect(hint()).toBeInTheDocument();
  expect(hint()).toHaveAttribute('role', 'status');
});

// The hint wrapped onto three lines in a panel with room for one, and broke
// "A Side" and "Z Side" across lines. It is now as wide as its text, up to
// 560 px or 90% of a narrower panel, where it still wraps, and the two names
// never break. Other notices keep their width.
test('the hint takes one line where there is room and wraps on a narrow panel', () => {
  setEditMode(true);
  drawPanel(starterMap());
  expect(emotionStyle(screen.getByTestId('weathermap-data-notice'))).toMatchObject({
    width: 'max-content',
    'max-width': 'min(560px, 90%)',
  });
  expect(STARTER_HINT).toContain('A\u00a0Side');
  expect(STARTER_HINT).toContain('Z\u00a0Side');
  expect(STARTER_HINT).not.toMatch(/[AZ] Side/);
});

test('the No data notice keeps its width', () => {
  setEditMode(true);
  const wm = starterMap();
  wm.links[0].sides.A.query = 'series-a';
  drawPanel(wm);
  const style = emotionStyle(screen.getByTestId('weathermap-data-notice'));
  expect(screen.getByTestId('weathermap-data-notice')).toHaveAttribute('role', 'alert');
  expect(style['max-width']).toBe('90%');
  expect(style.width).toBeUndefined();
});

test('viewers never see it', () => {
  setEditMode(false);
  drawPanel(starterMap());
  expect(hint()).toBeNull();
  expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
});

test.each([
  ['the A side query', (wm: Weathermap) => (wm.links[0].sides.A.query = 'series-a')],
  ['the Z side query', (wm: Weathermap) => (wm.links[0].sides.Z.query = 'series-a')],
  ['a node status query', (wm: Weathermap) => (wm.nodes[0].statusQuery = 'series-a')],
])('it goes once %s is bound', (_what, bind) => {
  // The bound series has a reading, so no "No data" notice stands in for it.
  const series = [
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'series-a', type: FieldType.number, values: [10, 20] },
      ],
    }),
  ];
  setEditMode(true);
  const wm = starterMap();
  const { rerender } = drawPanel(wm);
  expect(hint()).toBeInTheDocument();
  const bound = JSON.parse(JSON.stringify(wm));
  bind(bound);
  rerender(
    <WeathermapPanel
      {...({
        id: 1,
        data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
        timeRange: getDefaultRelativeTimeRange(),
        timeZone: getTimeZone(),
        options: { weathermap: bound },
        width: 600,
        height: 300,
        fieldConfig: {},
        renderCounter: 2,
        title: 'T',
        eventBus: {},
        onOptionsChange: () => {},
      } as unknown as PanelProps<SimpleOptions>)}
    />
  );
  expect(hint()).toBeNull();
  expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
});

test.each([
  ['a third node', (wm: Weathermap) => wm.nodes.push({ ...wm.nodes[1], id: 'n3', label: 'Node C' })],
  ['a renamed node', (wm: Weathermap) => (wm.nodes[0].label = 'CORE-A')],
  ['a moved node', (wm: Weathermap) => (wm.nodes[1].position = [300, 60])],
  ['no link', (wm: Weathermap) => (wm.links = [])],
  ['a second link', (wm: Weathermap) => wm.links.push({ ...wm.links[0], id: 'l2' })],
  ['an A side query', (wm: Weathermap) => (wm.links[0].sides.A.query = 'series-a')],
  ['a node status query', (wm: Weathermap) => (wm.nodes[1].statusQuery = 'series-a')],
])('a map with %s of its own is no starter map', (_what, change) => {
  const wm = starterMap();
  expect(isUntouchedStarterMap(wm)).toBe(true);
  change(wm);
  expect(isUntouchedStarterMap(wm)).toBe(false);
});

// Every saved map in the upgrade corpus, as Grafana 11 and 12 hand it over,
// as saved and as migrated, drawn in the editor.
const CORPUS = fs
  .readdirSync(path.join(__dirname, 'test', 'upgrade-corpus', 'maps'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''));

describe('no upgrade-corpus map shows it', () => {
  test('there are corpus maps to check', () => {
    expect(CORPUS.length).toBeGreaterThan(50);
  });

  test.each(CORPUS)('%s', (id) => {
    for (const loadedBy of ['Grafana 11', 'Grafana 12'] as const) {
      const saved = corpusMap(id, loadedBy);
      expect(isUntouchedStarterMap(saved)).toBe(false);
      if (saved && typeof saved === 'object') {
        expect(isUntouchedStarterMap(handleVersionedStateUpdates(JSON.parse(JSON.stringify(saved)), theme))).toBe(
          false
        );
      }
    }
    setEditMode(true);
    const { unmount } = drawPanel(corpusMap(id));
    expect(hint()).toBeNull();
    unmount();
  });
});
