// Timeline scrubbing replays every series the way live mode reads it (#564).
//
// Untyped and legacy sources carry readings as numeric strings or booleans
// (the panel binds the second field of a frame without a number-typed one).
// Live values read them as numbers (#554), but the timeline's step-hold lookup
// (sampleAtTime, and valueAtTime on top of it) took only number-typed
// samples. So a scrubbed node went DOWN, a scrubbed link value read 0, and a
// scrubbed signed value read n/a, while the same series read fine live. Each
// case runs on numeric, numeric-string and boolean frames; the numeric ones
// are the control and behave exactly as before.
import React from 'react';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { buildQueryOptions, handleVersionedStateUpdates } from './utils';

// Samples at 1.2M, 1.6M and 2.0M ms in a 1.0M..2.0M range. One ArrowLeft
// from live moves the slider one 2,000 ms step back, which holds the 1.6M
// sample. Home goes to 1.0M, before the first sample.
const TIMES = [1_200_000, 1_600_000, 2_000_000];
// 2026-07-23 in epoch ms: added to TIMES where a number column must read as
// epoch-ms timestamps (#707).
const EPOCH = 1_784_835_000_000;

type Kind = 'numbers' | 'numeric strings' | 'booleans';
const KINDS: Kind[] = ['numbers', 'numeric strings', 'booleans'];

// The same readings as each kind of source sends them. Booleans can only say
// 1 or 0, so the boolean cases use a 0/1 version of the series.
const as = (kind: Kind, values: number[]) =>
  kind === 'numbers'
    ? { type: FieldType.number, values }
    : kind === 'numeric strings'
      ? { type: FieldType.string, values: values.map(String) }
      : { type: FieldType.boolean, values: values.map((v) => v !== 0) };

// One frame per series, as legacy sources send them.
const frame = (name: string, kind: Kind, values: number[]) =>
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: TIMES },
      { name, ...as(kind, values) },
    ],
  });

// `offset` moves the range, for frames whose times must look like epoch ms.
const props = (wm: Weathermap, series: Array<ReturnType<typeof frame>>, offset = 0) => {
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
    from: { valueOf: () => 1_000_000 + offset },
    to: { valueOf: () => 2_000_000 + offset, toLocaleString: () => '2M' },
  } as unknown as PanelProps<SimpleOptions>['timeRange'];
  return p;
};

const timelineMap = () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.timeline = { enabled: true };
  wm.links[0].units = 'none';
  return wm;
};

const slider = () => screen.getByRole('slider');
const stepBack = () => fireEvent.keyDown(slider(), { key: 'ArrowLeft', keyCode: 37 });
const toStart = () => fireEvent.keyDown(slider(), { key: 'Home', keyCode: 36 });

// Value labels, A side first. Raw textContent keeps the formatter's spacing.
const labels = (container: HTMLElement) =>
  within(container)
    .queryAllByTestId('link-value-label')
    .map((g) => g.querySelector('text')!.textContent!.trim());

describe.each(KINDS)('scrubbing a series of %s (#564)', (kind) => {
  test('node status reads the sample at the selected time', () => {
    const wm = timelineMap();
    wm.nodes[0].statusQuery = 'state';
    // Down now, up at 1.6M, down at the start.
    render(<WeathermapPanel {...props(wm, [frame('state', kind, [0, 1, 0])])} />);
    const name = () =>
      screen
        .getAllByRole('img')
        .map((el) => el.getAttribute('aria-label') ?? '')
        .find((n) => n.startsWith('Node A,'));

    expect(name()).toBe('Node A, down');
    stepBack();
    expect(name()).toBe('Node A, up');
    toStart();
    expect(name()).toBe('Node A, down');
  });

  test('link values read the sample at the selected time', () => {
    const wm = timelineMap();
    wm.links[0].sides.A.query = 'in';
    wm.links[0].sides.Z.query = 'out';
    const [a, z] =
      kind === 'booleans'
        ? [
            [1, 0, 1],
            [0, 1, 0],
          ]
        : [
            [100, 300, 200],
            [7, 5, 9],
          ];
    const { container } = render(<WeathermapPanel {...props(wm, [frame('in', kind, a), frame('out', kind, z)])} />);
    const at = (i: number) => [String(a[i]), String(z[i])];

    expect(labels(container)).toEqual(at(2));
    stepBack();
    expect(labels(container)).toEqual(at(1));
    // Before the first sample, link values fall back to it, as before.
    toStart();
    expect(labels(container)).toEqual(at(0));
  });

  test('signed values read the sample, and n/a before the first one', () => {
    const wm = timelineMap();
    wm.settings.link.signedValues = true;
    wm.links[0].sides.A.query = 'rx';
    wm.links[0].sides.Z.query = 'rx';
    const rx = kind === 'booleans' ? [0, 1, 0] : [-38, -26, -23];
    const { container } = render(<WeathermapPanel {...props(wm, [frame('rx', kind, rx)])} />);

    expect(labels(container)).toEqual([String(rx[2]), String(rx[2])]);
    stepBack();
    expect(labels(container)).toEqual([String(rx[1]), String(rx[1])]);
    toStart();
    expect(labels(container)).toEqual(['n/a', 'n/a']);
  });
});

// #676: a table with no time column, such as a Table-format SQL query
// (`SELECT host, up FROM …`) or an Infinity table with a text column and
// number columns, reads fine live. While scrubbed, every series was read
// against its frame's time field. This frame has none (its first field is
// text, so getTimeField finds nothing), so at every moment node status went
// DOWN, a node tooltip metric read n/a and a link side read 0. A frame with no
// time axis has no history: its live value is its value at every moment.
describe('scrubbing a table with no time column (#676)', () => {
  // One row per host, as the table comes back from the datasource.
  const table = (columns: Record<string, number[]>, hosts = ['core-1']) =>
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'host', type: FieldType.string, values: hosts },
        ...Object.entries(columns).map(([name, values]) => ({ name, type: FieldType.number, values })),
      ],
    });
  // Rows oldest first, or newest first as `ORDER BY time DESC` and many APIs
  // return them.
  const rows = <V,>(values: V[], newestFirst: boolean) => (newestFirst ? [...values].reverse() : values);
  // The same readings over time, from a time-series query (the control).
  const timed = (columns: Record<string, number[]>, newestFirst = false) =>
    toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', type: FieldType.time, values: rows(TIMES, newestFirst) },
        ...Object.entries(columns).map(([name, values]) => ({
          name,
          type: FieldType.number,
          values: rows(values, newestFirst),
        })),
      ],
    });
  // #364: an epoch-ms time column typed as a number (Infinity, JSONata) is
  // still a time axis, so this table scrubs by time (the control). Its times
  // are real epoch ms (#707), in a range moved by EPOCH to match.
  const epochTable = (columns: Record<string, number[]>, newestFirst = false) =>
    toDataFrame({
      refId: 'C',
      fields: [
        {
          name: 'Time',
          type: FieldType.number,
          values: rows(
            TIMES.map((t) => t + EPOCH),
            newestFirst
          ),
        },
        ...Object.entries(columns).map(([name, values]) => ({
          name,
          type: FieldType.number,
          values: rows(values, newestFirst),
        })),
      ],
    });

  const nodeName = () =>
    screen
      .getAllByRole('img')
      .map((el) => el.getAttribute('aria-label') ?? '')
      .find((n) => n.startsWith('Node A,'));
  // Hovers node A once; the tooltip then stays open while the slider moves
  // and shows the reading at each new position.
  const nodeTooltip = (wm: Weathermap) => {
    if (!screen.queryByTestId('weathermap-node-tooltip')) {
      fireEvent.mouseMove(screen.getByText(wm.nodes[0].label!).closest('g')!, { clientX: 100, clientY: 150 });
    }
    return screen.getByTestId('weathermap-node-tooltip').textContent;
  };

  test('the fixtures bind by these names', () => {
    // A guard against passing vacuously: each series resolves by the name the
    // tests bind, so a reading below is the series' and not a missing one.
    const series = [table({ up: [1], cpu: [42] }), timed({ in: [100, 300, 200] })];
    expect(buildQueryOptions(series).map((o) => o.value)).toEqual(['up', 'cpu', 'in']);
  });

  test('node status reads the table at every moment', () => {
    const wm = timelineMap();
    wm.nodes[0].statusQuery = 'up';
    render(<WeathermapPanel {...props(wm, [table({ up: [1] })])} />);

    expect(nodeName()).toBe('Node A, up');
    stepBack();
    expect(nodeName()).toBe('Node A, up');
    toStart();
    expect(nodeName()).toBe('Node A, up');
  });

  test('a down reading stays down while scrubbed, as it reads live', () => {
    const wm = timelineMap();
    wm.nodes[0].statusQuery = 'up';
    render(<WeathermapPanel {...props(wm, [table({ up: [0] })])} />);

    expect(nodeName()).toBe('Node A, down');
    stepBack();
    expect(nodeName()).toBe('Node A, down');
  });

  test('a node tooltip metric reads the table at every moment', () => {
    const wm = timelineMap();
    wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'cpu', units: 'none' }];
    render(<WeathermapPanel {...props(wm, [table({ up: [1], cpu: [42] })])} />);

    expect(nodeTooltip(wm)).toContain('CPU: 42');
    stepBack();
    expect(nodeTooltip(wm)).toContain('CPU: 42');
    toStart();
    expect(nodeTooltip(wm)).toContain('CPU: 42');
  });

  test('a node tooltip metric keeps its own Value Display Mode', () => {
    // Three hosts: Max reads 9 live, where the panel mode (last) reads 4. A
    // scrubbed read of a series without a time axis is its live read, override
    // included.
    const wm = timelineMap();
    wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'cpu', units: 'none', valueMappingMode: 'max' }];
    render(<WeathermapPanel {...props(wm, [table({ cpu: [3, 9, 4] }, ['core-1', 'core-2', 'core-3'])])} />);

    expect(nodeTooltip(wm)).toContain('CPU: 9');
    stepBack();
    expect(nodeTooltip(wm)).toContain('CPU: 9');
  });

  test('a link side reads the table while the other side, on a time series, scrubs', () => {
    // A on a time series, Z on the table, in one panel: the time series still
    // reads the sample at the selected time, as before.
    const wm = timelineMap();
    wm.links[0].sides.A.query = 'in';
    wm.links[0].sides.Z.query = 'out';
    const { container } = render(
      <WeathermapPanel {...props(wm, [timed({ in: [100, 300, 200] }), table({ out: [75] })])} />
    );

    expect(labels(container)).toEqual(['200', '75']);
    stepBack();
    expect(labels(container)).toEqual(['300', '75']);
    toStart();
    expect(labels(container)).toEqual(['100', '75']);
  });

  test('a signed link side reads the table at every moment, never n/a', () => {
    const wm = timelineMap();
    wm.settings.link.signedValues = true;
    wm.links[0].sides.A.query = 'rx';
    wm.links[0].sides.Z.query = 'rx';
    const { container } = render(<WeathermapPanel {...props(wm, [table({ rx: [-23] })])} />);

    expect(labels(container)).toEqual(['-23', '-23']);
    stepBack();
    expect(labels(container)).toEqual(['-23', '-23']);
    toStart();
    expect(labels(container)).toEqual(['-23', '-23']);
  });

  // The controls: a frame with a time axis reads the sample at the selected
  // time, whether the axis is time-typed or an epoch-ms number column (#364).
  test.each([
    ['a time-typed column', timed, 0],
    ['an epoch-ms number column (#364)', epochTable, EPOCH],
  ])('a frame with %s still scrubs by time (control)', (_, shape, offset) => {
    const wm = timelineMap();
    wm.nodes[0].statusQuery = 'up';
    wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'cpu', units: 'none' }];
    wm.links[0].sides.A.query = 'in';
    wm.links[0].sides.Z.query = 'in';
    const { container } = render(
      <WeathermapPanel {...props(wm, [shape({ up: [0, 1, 0], cpu: [5, 6, 7], in: [100, 300, 200] })], offset)} />
    );

    const reading = () => ({ status: nodeName(), tooltip: nodeTooltip(wm), link: labels(container) });

    expect(reading()).toEqual({
      status: 'Node A, down',
      tooltip: expect.stringContaining('CPU: 7'),
      link: ['200', '200'],
    });
    stepBack();
    expect(reading()).toEqual({
      status: 'Node A, up',
      tooltip: expect.stringContaining('CPU: 6'),
      link: ['300', '300'],
    });
    toStart();
    expect(reading()).toEqual({
      status: 'Node A, down',
      tooltip: expect.stringContaining('CPU: 5'),
      link: ['100', '100'],
    });
  });

  // Newest first, the time column is still the time axis, and a scrubbed
  // moment reads the sample at that time, as oldest first does (#707). The
  // step-hold walk read times oldest first, so it took the newest sample at
  // every scrubbed time and a signed value read n/a. Only scrubbed moments are
  // checked: live, a Value Display Mode reads the rows as they come.
  test.each([
    ['a time-typed column', timed, 0],
    ['an epoch-ms number column (#364)', epochTable, EPOCH],
  ])('a frame with %s sorted newest first scrubs by time too', (_, shape, offset) => {
    const wm = timelineMap();
    wm.settings.link.signedValues = true;
    wm.nodes[0].statusQuery = 'up';
    wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'cpu', units: 'none' }];
    wm.links[0].sides.A.query = 'rx';
    wm.links[0].sides.Z.query = 'rx';
    const columns = { up: [0, 1, 0], cpu: [5, 6, 7], rx: [-38, -26, -23] };
    const { container } = render(<WeathermapPanel {...props(wm, [shape(columns, true)], offset)} />);

    const reading = () => ({ status: nodeName(), tooltip: nodeTooltip(wm), link: labels(container) });

    stepBack();
    expect(reading()).toEqual({
      status: 'Node A, up',
      tooltip: expect.stringContaining('CPU: 6'),
      link: ['-26', '-26'],
    });
    // Before the first sample: node status and the tooltip fall back to it,
    // a signed value reads n/a, as oldest first.
    toStart();
    expect(reading()).toEqual({
      status: 'Node A, down',
      tooltip: expect.stringContaining('CPU: 5'),
      link: ['n/a', 'n/a'],
    });
  });

  // #722: live, "Last" read the last row of a series. In a frame whose rows
  // come newest first (ORDER BY time DESC, an API that lists the latest sample
  // first) that row is the oldest sample: a link read "10 b/s" where the
  // newest reading was 70, and its tooltip chart, which plots by time (#707),
  // ended at 70. Scrubbed to the present, the same map read 70 too. Live, a
  // series is read in time order whichever way its rows run.
  describe('live, a frame sorted newest first reads its latest sample (#722)', () => {
    // In time order: down, down, up; CPU 5, 6, 7; Rx -38, -26, -23; In 100,
    // 300, 200. Newest first, the last row holds the oldest of each.
    const columns = { up: [0, 0, 1], cpu: [5, 6, 7], rx: [-38, -26, -23], in: [100, 300, 200] };
    const shapes = [
      ['a time-typed column', timed, 0],
      ['an epoch-ms number column (#364)', epochTable, EPOCH],
    ] as const;
    const orders = [
      ['oldest first (control)', false],
      ['newest first', true],
    ] as const;
    // [name, shape, time offset, newest first]
    const cases = shapes.flatMap(([name, shape, offset]) =>
      orders.map(([order, newestFirst]) => [`${name}, ${order}`, shape, offset, newestFirst] as const)
    );
    const newestFirstOnly = cases.filter(([, , , newestFirst]) => newestFirst);
    const live = (
      shape: (typeof shapes)[number][1],
      offset: number,
      newestFirst: boolean,
      change: (wm: Weathermap) => void = () => {},
      data: Record<string, number[]> = columns
    ) => {
      const wm = timelineMap();
      wm.settings.link.signedValues = true;
      wm.nodes[0].statusQuery = 'up';
      wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'cpu', units: 'none' }];
      wm.links[0].sides.A.query = 'rx';
      wm.links[0].sides.Z.query = 'rx';
      change(wm);
      const { container } = render(<WeathermapPanel {...props(wm, [shape(data, newestFirst)], offset)} />);
      return { status: nodeName(), tooltip: nodeTooltip(wm), link: labels(container), container };
    };

    test.each(cases)('%s: status, tooltip metric and signed link value', (_, shape, offset, newestFirst) => {
      expect(live(shape, offset, newestFirst)).toMatchObject({
        status: 'Node A, up',
        tooltip: expect.stringContaining('CPU: 7'),
        link: ['-23', '-23'],
      });
    });

    test.each(cases)('%s: an unsigned link value', (_, shape, offset, newestFirst) => {
      const reading = live(shape, offset, newestFirst, (wm) => {
        wm.settings.link.signedValues = false;
        wm.links[0].sides.A.query = 'in';
        wm.links[0].sides.Z.query = 'in';
      });
      expect(reading.link).toEqual(['200', '200']);
    });

    // Node status reads its sample three ways, by how missing data shows.
    describe.each(['down', 'unknown', 'lowestThreshold'] as const)('with missing data shown as %s', (missing) => {
      test.each(cases)('%s: node status', (_, shape, offset, newestFirst) => {
        const reading = live(shape, offset, newestFirst, (wm) => {
          wm.settings.missingData = missing;
        });
        expect(reading.status).toBe('Node A, up');
      });
    });

    test.each(cases)('%s: a node and a tooltip metric set to Last', (_, shape, offset, newestFirst) => {
      const reading = live(shape, offset, newestFirst, (wm) => {
        wm.nodes[0].statusValueMappingMode = 'last';
        wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'cpu', units: 'none', valueMappingMode: 'last' }];
      });
      expect(reading).toMatchObject({ status: 'Node A, up', tooltip: expect.stringContaining('CPU: 7') });
    });

    // The newest sample is an empty bucket: the reading before it is the
    // latest, as it is oldest first (#539).
    test.each(cases)('%s: an empty newest bucket is skipped', (_, shape, offset, newestFirst) => {
      const gap = null as unknown as number;
      const reading = live(shape, offset, newestFirst, undefined, {
        up: [0, 1, gap],
        cpu: [5, 6, gap],
        rx: [-38, -26, gap],
      });
      expect(reading).toMatchObject({
        status: 'Node A, up',
        tooltip: expect.stringContaining('CPU: 6'),
        link: ['-26', '-26'],
      });
    });

    // Min, Max and Average do not depend on the rows' order (control).
    test.each(cases)('%s: Max reads the same either way', (_, shape, offset, newestFirst) => {
      const reading = live(shape, offset, newestFirst, (wm) => {
        wm.settings.link.valueMappingMode = 'max';
        wm.settings.link.signedValues = false;
        wm.links[0].sides.A.query = 'in';
        wm.links[0].sides.Z.query = 'in';
      });
      expect(reading.link).toEqual(['300', '300']);
    });

    // Live and the timeline agree: stepping back from the present moves from
    // the latest sample to the one before it.
    test.each(newestFirstOnly)('%s: one step back on the timeline reads the sample before', (_, shape, offset) => {
      const { link, container } = live(shape, offset, true);
      expect(link).toEqual(['-23', '-23']);
      stepBack();
      expect(labels(container)).toEqual(['-26', '-26']);
    });
  });
});

// #707: a table whose first column is a number but not a time, such as
// `SELECT ifIndex, up` or an SNMP table indexed by ifIndex, has no time
// column. getTimeField's #364 fallback took that first number column for
// epoch-ms times, so while scrubbed every series in the table was read
// against interface indexes 1, 2, 3: the last row, whatever its Value Display
// Mode said. The column counts as time only when it holds epoch ms in order.
describe('scrubbing a table whose first column is a numeric ID (#707)', () => {
  // up: 5, 0, 7 on interfaces 1, 2, 3. Min reads 0 (down); the last row is 7.
  const ifTable = () =>
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'ifIndex', type: FieldType.number, values: [1, 2, 3] },
        { name: 'up', type: FieldType.number, values: [5, 0, 7] },
      ],
    });
  const nodeName = () =>
    screen
      .getAllByRole('img')
      .map((el) => el.getAttribute('aria-label') ?? '')
      .find((n) => n.startsWith('Node A,'));
  const nodeTooltip = (wm: Weathermap) => {
    if (!screen.queryByTestId('weathermap-node-tooltip')) {
      fireEvent.mouseMove(screen.getByText(wm.nodes[0].label!).closest('g')!, { clientX: 100, clientY: 150 });
    }
    return screen.getByTestId('weathermap-node-tooltip').textContent;
  };

  test('node status keeps its Value Display Mode while scrubbed', () => {
    const wm = timelineMap();
    wm.nodes[0].statusQuery = 'up';
    wm.nodes[0].statusValueMappingMode = 'min';
    render(<WeathermapPanel {...props(wm, [ifTable()])} />);

    expect(nodeName()).toBe('Node A, down');
    stepBack();
    expect(nodeName()).toBe('Node A, down');
    toStart();
    expect(nodeName()).toBe('Node A, down');
  });

  test('a node tooltip metric keeps its Value Display Mode while scrubbed', () => {
    const wm = timelineMap();
    wm.nodes[0].tooltipMetrics = [{ label: 'Up', query: 'up', units: 'none', valueMappingMode: 'min' }];
    render(<WeathermapPanel {...props(wm, [ifTable()])} />);

    expect(nodeTooltip(wm)).toContain('Up: 0');
    stepBack();
    expect(nodeTooltip(wm)).toContain('Up: 0');
    toStart();
    expect(nodeTooltip(wm)).toContain('Up: 0');
  });

  test("a link side keeps the panel's Value Display Mode while scrubbed", () => {
    const wm = timelineMap();
    wm.settings.link.valueMappingMode = 'min';
    wm.links[0].sides.A.query = 'up';
    wm.links[0].sides.Z.query = 'up';
    const { container } = render(<WeathermapPanel {...props(wm, [ifTable()])} />);

    expect(labels(container)).toEqual(['0', '0']);
    stepBack();
    expect(labels(container)).toEqual(['0', '0']);
    toStart();
    expect(labels(container)).toEqual(['0', '0']);
  });
});
