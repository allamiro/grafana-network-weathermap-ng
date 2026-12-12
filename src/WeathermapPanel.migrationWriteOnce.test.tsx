// The panel and the editor write a migrated map back at most once per saved
// map (#584), even for a map the migration cannot finish. Grafana hands each
// write back as the new options; a map that still needed migrating was
// written again, endlessly. needsMigration is mocked to say "still needs it"
// for every map, standing in for any shape a future migration misses. In its
// own file so the mock can't reach other tests.
import React, { useState } from 'react';
import {
  DataFrame,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { act, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { WeathermapBuilder } from './forms/WeathermapBuilder';
import { SimpleOptions, Weathermap } from './types';
import { handleVersionedStateUpdates, needsMigration, rebindLegacyQueryNames } from './utils';
import { getData, theme } from './testData';

jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return {
    ...actual,
    needsMigration: jest.fn(actual.needsMigration),
    handleVersionedStateUpdates: jest.fn(actual.handleVersionedStateUpdates),
    rebindLegacyQueryNames: jest.fn(actual.rebindLegacyQueryNames),
  };
});
const needsMigrationMock = needsMigration as jest.MockedFunction<typeof needsMigration>;
const rebindMock = rebindLegacyQueryNames as jest.MockedFunction<typeof rebindLegacyQueryNames>;
const migrateMock = handleVersionedStateUpdates as jest.MockedFunction<typeof handleVersionedStateUpdates>;
const actualUtils = jest.requireActual('./utils');

// The panel writes a migration back only in the panel editor (#575).
let getSearchSpy: jest.SpyInstance | undefined;
beforeEach(() => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  needsMigrationMock.mockReturnValue(true);
  rebindMock.mockImplementation(actualUtils.rebindLegacyQueryNames);
  migrateMock.mockImplementation(actualUtils.handleVersionedStateUpdates);
});
afterEach(() => {
  getSearchSpy?.mockRestore();
  needsMigrationMock.mockReset();
  rebindMock.mockReset();
  migrateMock.mockReset();
});

const map = (): Weathermap => JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));

// Capped, so a loop ends the test instead of hanging it.
const CAP = 10;

const PanelHost = ({ initial, writes }: { initial: Weathermap; writes: Weathermap[] }) => {
  const [weathermap, setWeathermap] = useState(initial);
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: (o: SimpleOptions) => {
      writes.push(o.weathermap);
      if (writes.length < CAP) {
        // Grafana hands over a copy of what was written.
        setWeathermap(JSON.parse(JSON.stringify(o.weathermap)));
      }
    },
  } as unknown as PanelProps<SimpleOptions>;
  return <WeathermapPanel {...props} />;
};

const EditorHost = ({ initial, writes }: { initial: Weathermap; writes: Weathermap[] }) => {
  const [value, setValue] = useState(initial);
  const props = {
    value,
    onChange: (wm: Weathermap) => {
      writes.push(wm);
      if (writes.length < CAP) {
        setValue(JSON.parse(JSON.stringify(wm)));
      }
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <WeathermapBuilder {...props} />;
};

test('the panel writes a map it cannot finish migrating back once', async () => {
  const writes: Weathermap[] = [];
  render(<PanelHost initial={map()} writes={writes} />);
  await act(async () => {});

  expect(screen.getByText('Node A')).toBeInTheDocument();
  expect(writes).toHaveLength(1);
});

// Not even when each migration of the map comes out different: the panel never
// writes the migration of its own write back.
test('the panel writes a map whose migration never comes out the same back once', async () => {
  const initial = map();
  let run = 0;
  migrateMock.mockImplementation((wm, t) => ({
    ...actualUtils.handleVersionedStateUpdates(wm, t),
    id: `run-${++run}`,
  }));
  const writes: Weathermap[] = [];
  render(<PanelHost initial={initial} writes={writes} />);
  await act(async () => {});

  expect(writes).toHaveLength(1);
});

test('the editor writes a map it cannot finish migrating back once', async () => {
  const writes: Weathermap[] = [];
  render(<EditorHost initial={map()} writes={writes} />);
  await act(async () => {});

  expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
  expect(writes).toHaveLength(1);
});

// The guard stops repeats of the same map only: another saved map (an edit,
// another dashboard version) is written back once too.
test('the same panel writes a different saved map back again', () => {
  const onOptionsChange = jest.fn();
  const props = (weathermap: Weathermap) =>
    ({
      id: 1,
      data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
      timeRange: getDefaultRelativeTimeRange(),
      timeZone: getTimeZone(),
      options: { weathermap },
      width: 600,
      height: 400,
      onOptionsChange,
    }) as unknown as PanelProps<SimpleOptions>;
  const written = () => onOptionsChange.mock.calls[onOptionsChange.mock.calls.length - 1][0].weathermap;

  const { rerender } = render(<WeathermapPanel {...props(map())} />);
  rerender(<WeathermapPanel {...props(JSON.parse(JSON.stringify(written())))} />);
  expect(onOptionsChange).toHaveBeenCalledTimes(1);

  const edited = map();
  edited.nodes[0].label = 'Edited';
  rerender(<WeathermapPanel {...props(edited)} />);
  rerender(<WeathermapPanel {...props(JSON.parse(JSON.stringify(written())))} />);

  expect(onOptionsChange).toHaveBeenCalledTimes(2);
  expect(written().nodes[0].label).toBe('Edited');
});

// #331 rebinds legacy query names only once the queries have finished, so a
// map migrated while they load is rebound later: that rebind is new, and is
// written once even though Grafana has just handed the migration write back.
describe('a legacy query-name rebind (#331)', () => {
  // 'Interface A' is the legacy name (first non-time field, a string);
  // 'Throughput A' is the value field the link should read.
  const frame = toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'iface', type: FieldType.string, values: ['a', 'b'], config: { displayNameFromDS: 'Interface A' } },
      { name: 'bps', values: [777, 777], config: { displayNameFromDS: 'Throughput A' } },
    ],
  });
  const legacyMap = () => {
    const wm = map();
    wm.links[0].sides.A.query = 'Interface A';
    return wm;
  };
  const setup = () => {
    const onOptionsChange = jest.fn();
    const props = (weathermap: Weathermap, state: LoadingState, series: DataFrame[] = [frame]) =>
      ({
        id: 1,
        data: { state, series, timeRange: getDefaultRelativeTimeRange() },
        timeRange: getDefaultRelativeTimeRange(),
        timeZone: getTimeZone(),
        options: { weathermap },
        width: 600,
        height: 400,
        onOptionsChange,
      }) as unknown as PanelProps<SimpleOptions>;
    const written = (): Weathermap => onOptionsChange.mock.calls[onOptionsChange.mock.calls.length - 1][0].weathermap;
    const handBack = () => JSON.parse(JSON.stringify(written()));
    return { onOptionsChange, props, written, handBack };
  };

  test('that becomes possible after the migration was written is written once', () => {
    const { onOptionsChange, props, written, handBack } = setup();
    const { rerender } = render(<WeathermapPanel {...props(legacyMap(), LoadingState.Loading)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(written().links[0].sides.A.query).toBe('Interface A');

    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Loading)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Done)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(2);
    expect(written().links[0].sides.A.query).toBe('Throughput A');

    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Done)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(2);
  });

  // A rebind that finds something to rename in its own output, every time,
  // would otherwise be another endless loop.
  test('that never settles is written once', () => {
    rebindMock.mockImplementation((wm) => JSON.parse(JSON.stringify(wm)));
    const { onOptionsChange, props, handBack } = setup();
    const { rerender } = render(<WeathermapPanel {...props(legacyMap(), LoadingState.Done)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);

    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Done)} />);
    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Done)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
  });
});
