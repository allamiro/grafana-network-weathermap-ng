// #626: a frame with a single value field and no time column (a Reduce
// transformation's output, a Table-format SQL query returning one value
// column, an Infinity table with one numeric column) is a series. Node status
// reads it, and the node editor offers it to the tooltip-metric picker, but
// node tooltip metrics read the panel's value map, which skipped every frame
// with fewer than two fields: a metric bound to one showed n/a.
import React from 'react';
import {
  DataFrame,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { getValueSeries, handleVersionedStateUpdates, nodeStatus } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

// What a Reduce transformation ("Reduce fields", Last) leaves: one number.
const reduced = (name: string, values: number[]) =>
  toDataFrame({ refId: 'B', fields: [{ name, type: FieldType.number, values }] });
const timeSeries = (name: string, values: number[]) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.time, values: values.map((_, i) => 1000 * (i + 1)) },
      { name, type: FieldType.number, values },
    ],
  });

const props = (wm: Weathermap, series: DataFrame[]) => {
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

// Node A with its status and one tooltip metric bound to `query`.
const mapBoundTo = (query: string, metric: { valueMappingMode?: 'max' } = {}) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.nodes[0].statusQuery = query;
  wm.nodes[0].tooltipMetrics = [{ label: 'Up', query, units: 'none', ...metric }];
  return wm;
};

const nodeTooltip = (wm: Weathermap) => {
  fireEvent.mouseMove(screen.getByText(wm.nodes[0].label!).closest('g')!, { clientX: 100, clientY: 150 });
  return screen.getByTestId('weathermap-node-tooltip');
};

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('a node tooltip metric bound to a single-field frame (#626)', () => {
  test('shows its value', () => {
    const wm = mapBoundTo('up');
    render(<WeathermapPanel {...props(wm, [reduced('up', [5])])} />);
    expect(nodeTooltip(wm)).toHaveTextContent('Up: 5');
  });

  test('reads it with its own Value Display Mode', () => {
    const wm = mapBoundTo('up', { valueMappingMode: 'max' });
    render(<WeathermapPanel {...props(wm, [reduced('up', [3, 9, 4])])} />);
    expect(nodeTooltip(wm)).toHaveTextContent('Up: 9');
  });

  test('frames with no series are still skipped quietly', () => {
    // A query that matched nothing (no fields) and a time column alone.
    const empty = toDataFrame({ refId: 'C', fields: [] });
    const timeOnly = toDataFrame({ refId: 'D', fields: [{ name: 'Time', type: FieldType.time, values: [1000] }] });
    const wm = mapBoundTo('up');
    render(<WeathermapPanel {...props(wm, [empty, reduced('up', [5]), timeOnly])} />);
    expect(nodeTooltip(wm)).toHaveTextContent('Up: 5');
    expect(warn).not.toHaveBeenCalled();
  });
});

// The rule behind #626: a node's tooltip metric reads every series its status
// reads, so a node with both bound to one series shows the status value in
// its tooltip.
describe('a node tooltip metric reads what node status reads', () => {
  const cases: Array<[string, DataFrame[]]> = [
    ['time and value', [timeSeries('up', [1, 7])]],
    [
      'a wide frame, a later field',
      [
        toDataFrame({
          refId: 'A',
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 2000] },
            { name: 'first', type: FieldType.number, values: [1, 1] },
            { name: 'up', type: FieldType.number, values: [1, 7] },
          ],
        }),
      ],
    ],
    [
      '#364 table: an epoch-ms number time column',
      [
        toDataFrame({
          refId: 'A',
          fields: [
            { name: 'Time', type: FieldType.number, values: [1784835810000] },
            { name: 'up', type: FieldType.number, values: [7] },
          ],
        }),
      ],
    ],
    ['one value field and no time column', [reduced('up', [7])]],
    ['one value field beside another query', [timeSeries('other', [1, 2]), reduced('up', [7])]],
  ];

  test.each(cases)('%s', (_, series) => {
    const wm = mapBoundTo('up');
    // The fixture really binds: node status reads 7.
    expect(series.flatMap((f) => getValueSeries(f, series).map((s) => s.name))).toContain('up');
    expect(nodeStatus(wm.nodes[0], series).value).toBe(7);
    render(<WeathermapPanel {...props(wm, series)} />);
    expect(nodeTooltip(wm)).toHaveTextContent('Up: 7');
  });
});

// Links read the same value map: a link side bound by name to such a frame (a
// saved or hand-edited map; the link pickers don't offer one, #42) reads it
// too, where it showed n/a.
test('a link side bound to a single-field frame reads it', () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].units = 'none';
  wm.links[0].sides.A.query = 'up';
  render(<WeathermapPanel {...props(wm, [reduced('up', [5])])} />);
  const labels = screen.getAllByTestId('link-value-label').map((l) => l.textContent);
  expect(labels.some((t) => /^5\b/.test(t ?? ''))).toBe(true);
});

// While the timeline is scrubbed. getTimeField falls back to a frame's first
// numeric field (#364), which in a one-field frame is the value itself, so the
// values were read as their own timestamps (#665): a reading up to the scrub
// time in ms counted as an earlier sample, a larger one (a byte total) as a
// later one. A frame with no time axis reads its value at every moment, as it
// does live.
describe('a single-field frame while the timeline is scrubbed (#626, #665)', () => {
  // A 1.0M..2.0M ms range; one ArrowLeft from live scrubs to 1,998,000 ms.
  const SCRUB = 1_998_000;
  const scrubbedProps = (wm: Weathermap, series: DataFrame[]) => {
    const p = props(wm, series);
    p.timeRange = {
      from: { valueOf: () => 1_000_000 },
      to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
    } as unknown as PanelProps<SimpleOptions>['timeRange'];
    return p;
  };
  const scrubBack = () => fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
  const timelineMap = (query: string, metric: { valueMappingMode?: 'max' } = {}) => {
    const wm = mapBoundTo(query, metric);
    wm.settings.link.timeline = { enabled: true };
    return wm;
  };

  test.each([
    ['a small reading', [7], '7'],
    ['a byte total larger than the scrub time in ms', [3e12], '3000000000000'],
    ['several rows straddling the scrub time', [1e12, 3e12], '3000000000000'],
  ])('%s: the tooltip metric reads the live value, and node status agrees', (_, values, text) => {
    const series = [reduced('up', values)];
    const wm = timelineMap('up');
    render(<WeathermapPanel {...scrubbedProps(wm, series)} />);
    scrubBack();
    expect(nodeTooltip(wm)).toHaveTextContent(`Up: ${text}`);
    // Node status reads the same value at the scrubbed time as it does live.
    expect(nodeStatus(wm.nodes[0], series, SCRUB).value).toBe(values[values.length - 1]);
    expect(nodeStatus(wm.nodes[0], series).value).toBe(values[values.length - 1]);
  });

  test('a tooltip metric keeps its own Value Display Mode', () => {
    const wm = timelineMap('up', { valueMappingMode: 'max' });
    render(<WeathermapPanel {...scrubbedProps(wm, [reduced('up', [3, 9, 4])])} />);
    scrubBack();
    expect(nodeTooltip(wm)).toHaveTextContent('Up: 9');
  });

  test('a series with a time axis still reads the sample at the scrubbed time (control)', () => {
    // Samples at 1.2M, 1.6M and 2.0M ms: 1,998,000 holds the 1.6M one.
    const series = [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [1_200_000, 1_600_000, 2_000_000] },
          { name: 'up', type: FieldType.number, values: [3, 9, 4] },
        ],
      }),
    ];
    const wm = timelineMap('up');
    render(<WeathermapPanel {...scrubbedProps(wm, series)} />);
    scrubBack();
    expect(nodeTooltip(wm)).toHaveTextContent('Up: 9');
    expect(nodeStatus(wm.nodes[0], series, SCRUB).value).toBe(9);
  });

  test('a signed link side reads a byte total, not "before the first sample"', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.settings.link.timeline = { enabled: true };
    wm.settings.link.signedValues = true;
    wm.links[0].units = 'none';
    wm.links[0].sides.A.query = 'up';
    render(<WeathermapPanel {...scrubbedProps(wm, [reduced('up', [3e12])])} />);
    scrubBack();
    const labels = screen.getAllByTestId('link-value-label').map((l) => l.textContent ?? '');
    expect(labels.some((t) => t.startsWith('3000000000000'))).toBe(true);
  });
});
