// #707 follow-up: while the timeline is scrubbed, each render reads every
// series three ways, and node status reads its series once per node. Whether
// a number first column holds epoch-ms times, and a newest-first column's
// arrays in time order, were worked out again on each of those reads: on a
// 10,000-row table with 200 series that cost 14 ms a render, and dragging the
// slider stuttered. They are worked out once per array for each data update
// (TimeAxisMemo): a scrubbed re-render keeps the update, a new one starts
// over.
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
import { fireEvent, render, screen, within } from '@testing-library/react';
import { readsAsEpochMs, reversed } from 'timeAxis';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('timeAxis', () => {
  const actual = jest.requireActual('timeAxis');
  return {
    ...actual,
    readsAsEpochMs: jest.fn(actual.readsAsEpochMs),
    reversed: jest.fn(actual.reversed),
  };
});
const scanMock = readsAsEpochMs as jest.MockedFunction<typeof readsAsEpochMs>;
const reverseMock = reversed as jest.MockedFunction<typeof reversed>;

// 2026-07-23 in epoch ms, plus samples at 1.2M, 1.6M and 2.0M ms of a
// 1.0M..2.0M range. One ArrowLeft from live holds the 1.6M sample.
const EPOCH = 1_784_835_000_000;
const TIMES = [1_200_000, 1_600_000, 2_000_000].map((t) => t + EPOCH);
const SERIES = 12;

// An Infinity-style table: a number-typed time column, newest first, and
// twelve series s0..s11. Series k reads k1, k2, k3 oldest to newest.
const table = () =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.number, values: [...TIMES].reverse() },
      ...Array.from({ length: SERIES }, (_, k) => ({
        name: `s${k}`,
        type: FieldType.number,
        values: [k * 10 + 3, k * 10 + 2, k * 10 + 1],
      })),
    ],
  });

const props = (wm: Weathermap, series: DataFrame[]) => {
  const timeRange = getDefaultRelativeTimeRange();
  const p = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  p.timeRange = {
    from: { valueOf: () => 1_000_000 + EPOCH },
    to: { valueOf: () => 2_000_000 + EPOCH, toLocaleString: () => '2M' },
  } as unknown as PanelProps<SimpleOptions>['timeRange'];
  return p;
};

const boundMap = () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.timeline = { enabled: true };
  wm.links[0].units = 'none';
  wm.links[0].sides.A.query = 's2';
  wm.links[0].sides.Z.query = 's3';
  wm.nodes[0].statusQuery = 's0';
  wm.nodes[0].tooltipMetrics = [{ label: 'M', query: 's1', units: 'none' }];
  return wm;
};

const stepBack = () => fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
const labels = (container: HTMLElement) =>
  within(container)
    .queryAllByTestId('link-value-label')
    .map((g) => g.querySelector('text')!.textContent!.trim());
// How many times each array was worked on.
const perArray = (mock: { mock: { calls: unknown[][] } }) => {
  const counts = new Map<unknown, number>();
  mock.mock.calls.forEach(([values]) => counts.set(values, (counts.get(values) ?? 0) + 1));
  return counts;
};

beforeEach(() => {
  scanMock.mockClear();
  reverseMock.mockClear();
});

// #722: live, a newest-first series is read in time order too, through the
// same memo: the time column is checked once and each array the map reads is
// put in order once, however often the panel renders again.
test('live, a newest-first table is checked and put in time order once', () => {
  const frame = table();
  const wm = boundMap();
  const { container } = render(<WeathermapPanel {...props(wm, [frame])} />);
  // The latest sample of each series is its first row: s2 = 23, s3 = 33.
  expect(labels(container)).toEqual(['23', '33']);
  const node = screen.getByText(wm.nodes[0].label!).closest('g')!;
  for (let i = 0; i < 10; i++) {
    fireEvent.mouseMove(node, { clientX: 100 + i, clientY: 120 });
  }
  expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent('M: 13');

  expect([...perArray(scanMock).entries()]).toEqual([[frame.fields[0].values, 1]]);
  const reversals = perArray(reverseMock);
  expect([...reversals.values()].every((n) => n === 1)).toBe(true);
  // Only series the map reads, never the time column, which no live read
  // needs in order.
  expect(reversals.has(frame.fields[0].values)).toBe(false);
  expect(reversals.size).toBeLessThanOrEqual(SERIES);
  // The frame's own arrays are left as they came.
  expect(frame.fields[0].values).toEqual([...TIMES].reverse());
  expect(frame.fields[3].values).toEqual([23, 22, 21]);
});

test('scrubbing checks the time column and puts each array in time order once', () => {
  const frame = table();
  const { container } = render(<WeathermapPanel {...props(boundMap(), [frame])} />);
  for (let i = 0; i < 3; i++) {
    stepBack();
  }

  // The reads went through the newest-first time axis: 1.6M holds s2 = 22,
  // s3 = 32 one step back, and three steps back still 22 and 32.
  expect(labels(container)).toEqual(['22', '32']);
  const time = frame.fields[0].values;
  expect([...perArray(scanMock).entries()]).toEqual([[time, 1]]);
  const reversals = perArray(reverseMock);
  expect(reversals.get(time)).toBe(1);
  expect([...reversals.values()].every((n) => n === 1)).toBe(true);
  // The time column, and the series the map reads: two link sides, a node's
  // status and a tooltip metric at most.
  expect(reversals.size).toBeLessThanOrEqual(1 + SERIES);
});

// A zone with status roll-up reads its member nodes' status on every render
// (layoutZones); it reads them through the same memo.
test('a zone with status roll-up still puts each array in time order once', () => {
  const wm = boundMap();
  wm.zones = [{ id: 'z', label: 'Z', nodes: [wm.nodes[0].id, wm.nodes[1].id], showStatus: true }];
  const frame = table();
  const { container } = render(<WeathermapPanel {...props(wm, [frame])} />);
  for (let i = 0; i < 3; i++) {
    stepBack();
  }

  expect(labels(container)).toEqual(['22', '32']);
  expect([...perArray(scanMock).entries()]).toEqual([[frame.fields[0].values, 1]]);
  const reversals = perArray(reverseMock);
  expect(reversals.get(frame.fields[0].values)).toBe(1);
  expect([...reversals.values()].every((n) => n === 1)).toBe(true);
});

// On a map that shows missing data as Unknown (#568), the roll-up reads node
// status with the map's choice, and still through the same memo. Node B's
// status isn't there, so it reads unknown and the zone is not down.
test('a zone with status roll-up on an Unknown map still puts each array in time order once', () => {
  const wm = boundMap();
  wm.settings.missingData = 'unknown';
  wm.nodes[1].statusQuery = 'missing';
  wm.zones = [{ id: 'z', label: 'Z', nodes: [wm.nodes[0].id, wm.nodes[1].id], showStatus: true }];
  const frame = table();
  const { container } = render(<WeathermapPanel {...props(wm, [frame])} />);
  for (let i = 0; i < 3; i++) {
    stepBack();
  }

  expect(labels(container)).toEqual(['22', '32']);
  const zone = container.querySelector('[data-testid="zone"][data-zone-id="z"]');
  expect(zone).not.toBeNull();
  expect(zone!.getAttribute('data-zone-down')).toBeNull();
  expect([...perArray(scanMock).entries()]).toEqual([[frame.fields[0].values, 1]]);
  const reversals = perArray(reverseMock);
  expect(reversals.get(frame.fields[0].values)).toBe(1);
  expect([...reversals.values()].every((n) => n === 1)).toBe(true);
});

// Hovering a node reads its status for the tooltip (whether it opens, and the
// status in words) on every move, through the same memo: once scrubbed, more
// moves work nothing out. Node A has a tooltip metric, so its tooltip opens;
// node B has only a status, so the move reads it to decide.
test.each([
  ['a node with a tooltip metric', 0],
  ['a node with only a status', 1],
])('hovering %s while scrubbed works nothing out again', (_, index) => {
  const wm = boundMap();
  wm.nodes[1].statusQuery = 's4';
  render(<WeathermapPanel {...props(wm, [table()])} />);
  stepBack();
  const node = screen.getByText(wm.nodes[index].label!).closest('g')!;
  fireEvent.mouseMove(node, { clientX: 100, clientY: 120 });
  scanMock.mockClear();
  reverseMock.mockClear();

  for (let i = 0; i < 10; i++) {
    fireEvent.mouseMove(node, { clientX: 101 + i, clientY: 120 });
  }
  if (index === 0) {
    expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent('M: 12');
  }
  expect(reverseMock).not.toHaveBeenCalled();
  expect(scanMock).not.toHaveBeenCalled();
});

// On a map that shows missing data as Unknown (#568), a hover also reads
// whether the node is unknown, and the status legend reads every node's
// status for its Unknown row: all through the same memo, so once scrubbed,
// more moves still work nothing out.
test.each([
  ['a node that reads from the table', 0],
  ['an unknown node', 1],
])('on an Unknown map, hovering %s while scrubbed works nothing out again', (_, index) => {
  const wm = boundMap();
  wm.settings.missingData = 'unknown';
  wm.nodes[1].statusQuery = 'missing';
  wm.settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items: [{ color: '#ff0000', label: 'Down' }] };
  render(<WeathermapPanel {...props(wm, [table()])} />);
  stepBack();
  const node = screen.getByText(wm.nodes[index].label!).closest('g')!;
  fireEvent.mouseMove(node, { clientX: 100, clientY: 120 });
  scanMock.mockClear();
  reverseMock.mockClear();

  for (let i = 0; i < 10; i++) {
    fireEvent.mouseMove(node, { clientX: 101 + i, clientY: 120 });
  }
  expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent(
    index === 0 ? 'M: 12' : 'Status: No data in the selected range'
  );
  expect(screen.getByTestId('status-legend')).toHaveTextContent('Unknown');
  expect(reverseMock).not.toHaveBeenCalled();
  expect(scanMock).not.toHaveBeenCalled();
});

// A map that shows missing data as Unknown (#568) also reads each series'
// sample times on every scrubbed render, for the tooltip's "No data since".
// Those reads go through the same memo.
test('on a map that shows missing data as Unknown, the time column is still checked once', () => {
  const wm = boundMap();
  wm.settings.missingData = 'unknown';
  // A status series that isn't there: the node is unknown, so its tooltip
  // has a row to say since when.
  wm.nodes[1].statusQuery = 'missing';
  // With the status legend on, each render reads the nodes' status for its
  // Unknown row, the first node's from the table.
  wm.settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items: [{ color: '#ff0000', label: 'Down' }] };
  const frame = table();
  const { container } = render(<WeathermapPanel {...props(wm, [frame])} />);
  for (let i = 0; i < 3; i++) {
    stepBack();
  }

  expect(labels(container)).toEqual(['22', '32']);
  expect(screen.getByTestId('status-legend')).toHaveTextContent('Unknown');
  expect([...perArray(scanMock).entries()]).toEqual([[frame.fields[0].values, 1]]);
  expect([...perArray(reverseMock).values()].every((n) => n === 1)).toBe(true);
});

test('a refreshed query is worked out again, once', () => {
  const wm = boundMap();
  const { container, rerender } = render(<WeathermapPanel {...props(wm, [table()])} />);
  stepBack();
  const refreshed = table();
  rerender(<WeathermapPanel {...props(wm, [refreshed])} />);
  stepBack();

  expect(labels(container)).toEqual(['22', '32']);
  expect(perArray(scanMock).get(refreshed.fields[0].values)).toBe(1);
  expect(scanMock).toHaveBeenCalledTimes(2);
  expect(perArray(reverseMock).get(refreshed.fields[0].values)).toBe(1);
});

// A streaming source may change a frame's arrays in place and send them in a
// new data update. That update is worked out again: a newest-first stream that
// adds a row at the front and drops the oldest must not read the previous
// update's arrays in time order, all of them or only some (here the status
// values repeat at both ends, so the ends of the series alone do not show that
// it moved).
test.each([
  [
    'a new reading at the front',
    [1_900_000, 1_700_000, 1_500_000, 1_300_000],
    [4, 3, 2, 1],
    [1_990_000, 5],
    1,
    '4',
    '5',
  ],
  [
    'status values that repeat at both ends',
    [1_999_000, 1_997_000, 1_995_000, 1_993_000, 1_991_000],
    [1, 1, 0, 1, 1],
    [2_000_000, 1],
    2,
    '0',
    '0',
  ],
])(
  'a data update that changed the arrays in place is worked out again: %s',
  (_, times, rx, [newTime, newValue], steps, before, after) => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.settings.link.timeline = { enabled: true };
    wm.links[0].units = 'none';
    wm.links[0].sides.A.query = 'rx';
    wm.links[0].sides.Z.query = 'rx';
    const frame = toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', type: FieldType.number, values: times.map((t) => t + EPOCH) },
        { name: 'rx', type: FieldType.number, values: [...rx] },
      ],
    });
    const { container, rerender } = render(<WeathermapPanel {...props(wm, [frame])} />);
    for (let i = 0; i < steps; i++) {
      stepBack();
    }
    expect(labels(container)).toEqual([before, before]);

    // The next update, in the same arrays: a newer row at the front, the
    // oldest dropped. The slider stays where it was.
    const [timeValues, rxValues] = [frame.fields[0].values as number[], frame.fields[1].values as number[]];
    timeValues.unshift(newTime + EPOCH);
    timeValues.pop();
    rxValues.unshift(newValue);
    rxValues.pop();
    rerender(<WeathermapPanel {...props(wm, [frame])} />);
    expect(labels(container)).toEqual([after, after]);
  }
);

// A refresh, or a streaming source, may send a new data snapshot that reuses
// the series list and changes its arrays in place (#707). The work behind the
// time axis was kept per series list, so the scrubbed link value and node
// status still read the previous snapshot's arrays in time order.
test('a new data snapshot that reuses the series list is worked out again', () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.timeline = { enabled: true };
  wm.links[0].units = 'none';
  wm.links[0].sides.A.query = 'rx';
  wm.links[0].sides.Z.query = 'rx';
  wm.nodes[0].statusQuery = 'up';
  const frame = toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.number, values: [1_900_000, 1_700_000, 1_500_000].map((t) => t + EPOCH) },
      { name: 'rx', type: FieldType.number, values: [4, 3, 2] },
      { name: 'up', type: FieldType.number, values: [1, 1, 0] },
    ],
  });
  const nodeName = () =>
    screen
      .getAllByRole('img')
      .map((el) => el.getAttribute('aria-label') ?? '')
      .find((n) => n.startsWith('Node A,'));
  const p = props(wm, [frame]);
  const { container, rerender } = render(<WeathermapPanel {...p} />);
  stepBack();
  // 1,998,000 holds the 1.9M row.
  expect(labels(container)).toEqual(['4', '4']);
  expect(nodeName()).toBe('Node A, up');

  // The next snapshot: the same series list, the 1.9M row's readings changed
  // in place.
  (frame.fields[1].values as number[])[0] = 7;
  (frame.fields[2].values as number[])[0] = 0;
  rerender(<WeathermapPanel {...p} data={{ ...p.data }} />);
  expect(labels(container)).toEqual(['7', '7']);
  expect(nodeName()).toBe('Node A, down');
});
