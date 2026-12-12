// #670: a table whose time column is a plain number of epoch milliseconds
// (#364: Infinity's JSONata and UQL parsers, SQL returning epoch-ms integers)
// had that column offered as a bindable series in every query picker, because
// getValueSeries counts every numeric field. Picking it made a link read the
// timestamp as its value (about 1.8e12). The panel reads the same column as
// the frame's time axis (getTimeField).
//
// The pickers leave it out when it reads as timestamps. A first field that is
// a value stays offered, and a map already bound to the time column keeps
// resolving it, as before.
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
import { LinkForm } from './forms/LinkForm';
import { NodeForm } from './forms/NodeForm';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { deepFreeze } from './test/deepFreeze';
import { buildQueryOptions, getValueSeries, handleVersionedStateUpdates, nodeStatus } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const TIMES = [1797000380000, 1797000395000, 1797000410000];

const table = (fields: Array<{ name: string; type?: FieldType; values: unknown[] }>) =>
  toDataFrame({ refId: 'A', fields });

// The issue's frame: Time (number, epoch ms), rtt EDGE-1, rtt EDGE-2.
const table364 = () =>
  table([
    { name: 'Time', type: FieldType.number, values: TIMES },
    { name: 'rtt EDGE-1', type: FieldType.number, values: [12, 14, 13] },
    { name: 'rtt EDGE-2', type: FieldType.number, values: [30, 31, 29] },
  ]);
const SERIES = ['rtt EDGE-1', 'rtt EDGE-2'];

const pickerLabels = (frames: DataFrame[], options: Parameters<typeof buildQueryOptions>[1] = {}) =>
  buildQueryOptions(frames, options).map((o) => o.label);

describe('buildQueryOptions leaves out a number-typed time column (#670)', () => {
  test('a #364 table: only its value series are offered', () => {
    expect(pickerLabels([table364()])).toEqual(SERIES);
    expect(pickerLabels([table364()], { singleFieldFrames: true })).toEqual(SERIES);
  });

  // SQL and Infinity tables often come newest first (ORDER BY time DESC).
  test('a time column sorted newest first is the time axis too', () => {
    const frame = table([
      { name: 'Time', type: FieldType.number, values: [...TIMES].reverse() },
      { name: 'rtt EDGE-1', type: FieldType.number, values: [13, 14, 12] },
      { name: 'rtt EDGE-2', type: FieldType.number, values: [29, 31, 30] },
    ]);
    expect(pickerLabels([frame])).toEqual(SERIES);
  });

  test('a time column that repeats each time once per row of a long table is the time axis too', () => {
    const frame = table([
      { name: 'Time', type: FieldType.number, values: [TIMES[0], TIMES[0], TIMES[1], TIMES[1]] },
      { name: 'rtt', type: FieldType.number, values: [12, 30, 14, 31] },
    ]);
    expect(pickerLabels([frame])).toEqual(['rtt']);
  });

  test('a time column with a missing sample is still the time axis', () => {
    const frame = table([
      { name: 'Time', type: FieldType.number, values: [TIMES[0], null, TIMES[2]] },
      { name: 'rtt EDGE-1', type: FieldType.number, values: [12, 14, 13] },
    ]);
    expect(pickerLabels([frame])).toEqual(['rtt EDGE-1']);
  });

  test('a time column a saved binding names stays offered', () => {
    expect(pickerLabels([table364()], { bound: [undefined, 'Time'] })).toEqual(['Time', ...SERIES]);
  });

  // A first field that is a value, not a time axis, stays offered: getTimeField
  // alone would take any numeric first field.
  test.each<[string, Array<{ name: string; type?: FieldType; values: unknown[] }>]>([
    [
      'a one-row in_bps, out_bps reading',
      [
        { name: 'in_bps', type: FieldType.number, values: [1797000380000] },
        { name: 'out_bps', type: FieldType.number, values: [5e9] },
      ],
    ],
    [
      'a per-interface counter table (in epoch range, out of order)',
      [
        { name: 'in_octets', type: FieldType.number, values: [5200000000000, 1100000000000, 8400000000000] },
        { name: 'out_octets', type: FieldType.number, values: [3, 4, 5] },
      ],
    ],
    [
      'a counter table that goes up, then down (in epoch range)',
      [
        { name: 'in_octets', type: FieldType.number, values: [1100000000000, 5200000000000, 3000000000000] },
        { name: 'out_octets', type: FieldType.number, values: [3, 4, 5] },
      ],
    ],
    [
      'ascending counts below the epoch-ms range',
      [
        { name: 'sessions', type: FieldType.number, values: [100, 200, 300] },
        { name: 'errors', type: FieldType.number, values: [0, 1, 2] },
      ],
    ],
    [
      'ascending readings that are not whole numbers',
      [
        { name: 'in_bps', type: FieldType.number, values: [1797000380000.5, 1797000395000.5] },
        { name: 'out_bps', type: FieldType.number, values: [1, 2] },
      ],
    ],
    [
      'ascending readings above the epoch-ms range',
      [
        { name: 'in_octets', type: FieldType.number, values: [2e13, 3e13] },
        { name: 'out_octets', type: FieldType.number, values: [1, 2] },
      ],
    ],
  ])('%s keeps its first field', (_, fields) => {
    expect(pickerLabels([table(fields)])).toEqual(fields.map((f) => f.name));
  });

  test("a time column that is the frame's only series stays offered", () => {
    const frame = table([
      { name: 'Time', type: FieldType.number, values: TIMES },
      { name: 'host', type: FieldType.string, values: ['a', 'b', 'c'] },
    ]);
    expect(pickerLabels([frame])).toEqual(['Time']);
    const single = table([{ name: 'Time', type: FieldType.number, values: TIMES }]);
    expect(pickerLabels([single], { singleFieldFrames: true })).toEqual(['Time']);
  });

  test('a time-typed time column: unchanged (control)', () => {
    const frame = table([
      { name: 'Time', type: FieldType.time, values: TIMES },
      { name: 'rtt EDGE-1', type: FieldType.number, values: [12, 14, 13] },
    ]);
    expect(pickerLabels([frame])).toEqual(['rtt EDGE-1']);
  });
});

const editorProps = (wm: Weathermap, data: DataFrame[], onChange: (v: Weathermap) => void) =>
  ({
    value: deepFreeze(wm),
    onChange,
    context: { data },
    item: { settings: { placeholder: '' } },
  }) as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;

const Editor = ({ form, initial, data }: { form: 'link' | 'node'; initial: Weathermap; data: DataFrame[] }) => {
  const [wm, setWm] = useState(initial);
  const props = editorProps(wm, data, setWm);
  return form === 'link' ? <LinkForm {...props} /> : <NodeForm {...props} />;
};

// The field holding a picker, found by its label.
const pickerField = (label: string) => {
  let el: HTMLElement | null = screen.getByText(label, { selector: 'label' });
  while (el && !el.querySelector('[role="combobox"]')) {
    el = el.parentElement;
  }
  return el!;
};

const optionsOf = async (label: string) => {
  const combobox = within(pickerField(label)).getByRole('combobox');
  fireEvent.keyDown(combobox, { key: 'ArrowDown' });
  const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
  fireEvent.keyDown(combobox, { key: 'Escape' });
  return options;
};

const openFirst = async (placeholderIndex: number, name: RegExp) => {
  fireEvent.keyDown(screen.getAllByRole('combobox')[placeholderIndex], { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText(name));
};

const mapWith = (edit: (wm: Weathermap) => void = () => {}) => {
  const wm = getData(theme);
  edit(wm);
  return wm;
};

describe('the pickers leave out a number-typed time column (#670)', () => {
  test('link A Side Query', async () => {
    render(<Editor form="link" initial={mapWith()} data={[table364()]} />);
    await openFirst(0, /Node A/);
    expect(await optionsOf('A Side Query')).toEqual(SERIES);
  });

  test('node Status', async () => {
    render(<Editor form="node" initial={mapWith()} data={[table364()]} />);
    await openFirst(0, /^Node A$/);
    fireEvent.click(screen.getByText('Status'));
    expect(await optionsOf('Query')).toEqual(SERIES);
  });

  test('a one-row in_bps, out_bps reading keeps in_bps in the link picker (control)', async () => {
    const reading = table([
      { name: 'in_bps', type: FieldType.number, values: [1797000380000] },
      { name: 'out_bps', type: FieldType.number, values: [5e9] },
    ]);
    render(<Editor form="link" initial={mapWith()} data={[reading]} />);
    await openFirst(0, /Node A/);
    expect(await optionsOf('A Side Query')).toEqual(['in_bps', 'out_bps']);
  });

  test('a link already bound to Time shows that binding', async () => {
    const wm = mapWith((m) => {
      m.links[0].sides.A.query = 'Time';
    });
    render(<Editor form="link" initial={wm} data={[table364()]} />);
    await openFirst(0, /Node A/);
    expect(within(pickerField('A Side Query')).getByText('Time')).toBeInTheDocument();
    expect(await optionsOf('A Side Query')).toEqual(['Time', ...SERIES]);
  });

  // The editor reads the map as saved: a partial saved link (#392) has no Z
  // side until the panel migrates it. Collecting the map's bindings must not
  // throw on one.
  test.each(['link', 'node'] as const)('the %s editor opens on a link saved without its Z side', async (form) => {
    const wm = mapWith((m) => {
      delete (m.links[0].sides as Partial<(typeof m.links)[0]['sides']>).Z;
    });
    render(<Editor form={form} initial={wm} data={[table364()]} />);
    if (form === 'link') {
      await openFirst(0, /Node A/);
      expect(await optionsOf('A Side Query')).toEqual(SERIES);
    } else {
      await openFirst(0, /^Node A$/);
      fireEvent.click(screen.getByText('Status'));
      expect(await optionsOf('Query')).toEqual(SERIES);
    }
  });

  test('a node already bound to Time shows that binding', async () => {
    const wm = mapWith((m) => {
      m.nodes[0].statusQuery = 'Time';
    });
    render(<Editor form="node" initial={wm} data={[table364()]} />);
    await openFirst(0, /^Node A$/);
    fireEvent.click(screen.getByText('Status'));
    expect(within(pickerField('Query')).getByText('Time')).toBeInTheDocument();
  });
});

// Saved maps are read as before: the value map and node status still resolve
// every series getValueSeries returns, the time column included.
describe('a map already bound to the time column keeps reading it (#670)', () => {
  const panelProps = (wm: Weathermap, series: DataFrame[]) => {
    const timeRange = getDefaultRelativeTimeRange();
    return {
      id: 1,
      data: { state: LoadingState.Done, series, timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: wm },
      width: 600,
      height: 400,
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
  };

  test("Time is still one of the frame's series", () => {
    expect(getValueSeries(table364(), [table364()]).map((s) => s.name)).toEqual(['Time', ...SERIES]);
  });

  test('node status bound to Time reads its last value', () => {
    expect(nodeStatus({ ...getData(theme).nodes[0], statusQuery: 'Time' }, [table364()]).value).toBe(TIMES[2]);
  });

  test('a link side bound to Time reads it', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.links[0].units = 'none';
    wm.links[0].sides.A.query = 'Time';
    render(<WeathermapPanel {...panelProps(wm, [table364()])} />);
    const labels = screen.getAllByTestId('link-value-label').map((l) => l.textContent ?? '');
    // The last timestamp, read as the value, exactly as on main.
    expect(labels).toContain(String(TIMES[2]));
  });
});
