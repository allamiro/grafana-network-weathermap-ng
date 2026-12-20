// A down node says so by shape, not by color alone (WCAG 1.4.1).
//
// A node whose status query reports down gets a ✕ badge at the top-right
// corner of its box, in the style of the link down badges. Every other node,
// up or without a status query, draws exactly as before. Value mappings
// override the "below 1 is down" rule, so a mapped value is not down; a node
// with no sample at all is.
import React from 'react';
import { DataFrame, dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'status-up', type: FieldType.number, values: [0, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

// Node A and Node B, with the given status queries (undefined: none).
const twoNodes = (a?: string, b?: string): Weathermap => {
  const wm = getData(theme);
  wm.nodes[0].statusQuery = a;
  wm.nodes[1].statusQuery = b;
  wm.nodes.forEach((n) => (n.colors.statusDown = '#ff0000'));
  return handleVersionedStateUpdates(wm, theme);
};

const renderMap = (wm: Weathermap, frames: DataFrame[] = series()) =>
  render(
    <WeathermapPanel
      {...({
        id: 1,
        data: { state: LoadingState.Done, series: frames, timeRange },
        timeRange,
        timeZone: getTimeZone(),
        options: { weathermap: wm },
        width: 600,
        height: 400,
        onOptionsChange: jest.fn(),
      } as unknown as PanelProps<SimpleOptions>)}
    />
  );

// The drawn group of the node labelled `label`.
const nodeGroup = (label: string) => screen.getByText(label, { selector: 'text' }).closest('g')!;
const badgeOf = (label: string) => nodeGroup(label).querySelector('[data-testid="node-down-badge"]');
// Node A's accessible name, "Node A, up".
const nodeGroupName = () =>
  screen
    .getAllByRole('img')
    .map((el) => el.getAttribute('aria-label') ?? '')
    .find((name) => name.startsWith('Node A,'));

// #669: the status words, each as a datasource may send it (any case, padded),
// after a sample of the other state, then after an empty bucket.
const UP_WORDS = ['up', 'ok', 'online', 'true', 'yes'];
const DOWN_WORDS = ['down', 'offline', 'false', 'no', 'fail', 'failed', 'failure', 'error', 'critical'];
const STATUS_WORD_ROWS: Array<[string, 'up' | 'down', unknown[]]> = [
  ...UP_WORDS.map((w): [string, 'up' | 'down', unknown[]] => [`["down", "${w}"]`, 'up', ['down', w]]),
  ...DOWN_WORDS.map((w): [string, 'up' | 'down', unknown[]] => [`["up", "${w}"]`, 'down', ['up', w]]),
  ['["Down", " UP "]', 'up', ['Down', ' UP ']],
  ['["OK", "Critical"]', 'down', ['OK', 'Critical']],
  ['["ONLINE", null]', 'up', ['ONLINE', null]],
  ['["up", "\\tFAILED\\n", null]', 'down', ['up', '\tFAILED\n', null]],
];

describe('a down node has a ✕ badge, not only a color', () => {
  test('a node whose status query reports down has the badge; an up node has none', () => {
    renderMap(twoNodes('status-up', 'status-down'));
    expect(badgeOf('Node A')).toBeNull();
    const badge = badgeOf('Node B')!;
    expect(badge).not.toBeNull();
    expect(badge).toHaveTextContent('✕');
    // Ringed in the node's down color, like the link badges.
    expect(badge.querySelector('circle')).toHaveAttribute('stroke', '#ff0000');
    expect(screen.getAllByTestId('node-down-badge')).toHaveLength(1);
  });

  test('a node without a status query has none', () => {
    renderMap(twoNodes(undefined, undefined));
    expect(screen.queryAllByTestId('node-down-badge')).toHaveLength(0);
  });

  test('no sample at all is down, as the down color already says', () => {
    renderMap(twoNodes('no-such-series', undefined));
    expect(badgeOf('Node A')).not.toBeNull();
    expect(badgeOf('Node B')).toBeNull();
  });

  test('value mappings override the below-1 rule: a mapped value is not down, missing data still is', () => {
    const wm = twoNodes('status-down', 'no-such-series');
    wm.nodes.forEach((n) => (n.statusValueMappings = [{ value: 0, color: '#ff9900' }]));
    renderMap(wm);
    expect(badgeOf('Node A')).toBeNull();
    expect(badgeOf('Node B')).not.toBeNull();
  });

  test('the badge sits at the top-right corner of the box, sized from the node font', () => {
    const wm = twoNodes(undefined, 'status-down');
    wm.nodes[1].fontSize = 20;
    renderMap(wm);
    const circle = badgeOf('Node B')!.querySelector('circle')!;
    const r = Number(circle.getAttribute('r'));
    expect(r).toBe(10);

    // The node's box as drawn, in the node's own coordinates.
    const box = nodeGroup('Node B').querySelector('rect')!;
    const right = Number(box.getAttribute('x')) + Number(box.getAttribute('width'));
    const top = Number(box.getAttribute('y'));
    const cx = Number(circle.getAttribute('cx'));
    const cy = Number(circle.getAttribute('cy'));
    // Centered half a radius in from the corner: it overhangs the box by half
    // a radius at most, on the top and right only.
    expect(cx).toBeCloseTo(right - r / 2);
    expect(cy).toBeCloseTo(top + r / 2);
    expect(cx + r - right).toBeLessThanOrEqual(r / 2 + 1e-9);
    expect(top - (cy - r)).toBeLessThanOrEqual(r / 2 + 1e-9);
  });

  test('the badge moves with its node and the name still says down', () => {
    renderMap(twoNodes(undefined, 'status-down'));
    // Inside the node's own group, so a drag carries it along.
    expect(nodeGroup('Node B').contains(screen.getByTestId('node-down-badge'))).toBe(true);
    expect(screen.getByRole('img', { name: 'Node B, down' })).toBeInTheDocument();
  });
});

// A mapped status ("Degraded") showed only as the node's color. The node's
// tooltip now says it in words: the Status Legend's label for that color, or
// else the status value. A node with no tooltip metrics gets a tooltip for it.
describe('a mapped status is said in words, not only by color', () => {
  // Status 1 maps to orange, 0 to green; Node B has no status query.
  const mappedMap = (legend?: Array<{ color: string; label: string }>, metrics = false) => {
    const wm = twoNodes('status-up', undefined);
    wm.nodes[0].statusValueMappings = [
      { value: 0, color: '#73BF69' },
      { value: 1, color: '#FF9830' },
    ];
    if (metrics) {
      wm.nodes[0].tooltipMetrics = [{ label: 'Status raw', query: 'status-up' }];
    }
    if (legend) {
      wm.settings.statusLegend = { enabled: true, position: { x: 0, y: 0 }, items: legend };
    }
    return wm;
  };
  const hover = (label: string) => fireEvent.mouseMove(nodeGroup(label), { clientX: 100, clientY: 150 });
  const tooltipRows = () =>
    Array.from(screen.getByTestId('weathermap-node-tooltip').children).map((row) => row.textContent);

  test("the tooltip says the Status Legend's label for the node's color", () => {
    renderMap(mappedMap([{ color: '#ff9830', label: 'Degraded' }]));
    hover('Node A');
    expect(tooltipRows()).toEqual(['Node A', 'Status: Degraded']);
  });

  test('a color the legend writes another way still matches', () => {
    renderMap(mappedMap([{ color: 'rgb(255, 152, 48)', label: 'Degraded' }]));
    hover('Node A');
    expect(tooltipRows()).toEqual(['Node A', 'Status: Degraded']);
  });

  test('without a legend label for the color, it says the status value', () => {
    renderMap(mappedMap([{ color: '#73BF69', label: 'OK' }]));
    hover('Node A');
    expect(tooltipRows()).toEqual(['Node A', 'Status: 1']);
  });

  test('the status value is written to a sensible number of decimals, not every digit', () => {
    // 0.123456789 maps to green (0 and up), which has no legend row.
    const wm = mappedMap([{ color: '#FF9830', label: 'Degraded' }]);
    wm.nodes[0].statusQuery = 'status-fraction';
    renderMap(wm, [
      toDataFrame({
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'status-fraction', type: FieldType.number, values: [0, 0.123456789] },
        ],
      }),
    ]);
    hover('Node A');
    expect(tooltipRows()).toEqual(['Node A', 'Status: 0.123']);
  });

  test('with tooltip metrics, the status comes first, then the metrics as before', () => {
    renderMap(mappedMap([{ color: '#FF9830', label: 'Degraded' }], true));
    hover('Node A');
    expect(tooltipRows()).toEqual(['Node A', 'Status: Degraded', 'Status raw: 1']);
  });

  // The node's name for a screen reader says its status as the tooltip does
  // (#722): it read the raw value, "Node A, status 1", beside a tooltip that
  // said "Status: Degraded".
  const names = () =>
    screen
      .getAllByRole('img')
      .map((el) => el.getAttribute('aria-label') ?? '')
      .filter((name) => name.startsWith('Node '));

  test("the node's name says the Status Legend's label, as the tooltip does", () => {
    renderMap(mappedMap([{ color: '#ff9830', label: 'Degraded' }]));
    expect(names()).toEqual(['Node A, status Degraded', 'Node B']);
  });

  test("the node's name matches a color the legend writes another way", () => {
    renderMap(mappedMap([{ color: 'rgb(255, 152, 48)', label: 'Degraded' }]));
    expect(names()).toEqual(['Node A, status Degraded', 'Node B']);
  });

  test("without a legend label for the color, the node's name says the status value, as before", () => {
    renderMap(mappedMap([{ color: '#73BF69', label: 'OK' }]));
    expect(names()).toEqual(['Node A, status 1', 'Node B']);
  });

  test("the node's name writes the value to a sensible number of decimals, as the tooltip does", () => {
    const wm = mappedMap([{ color: '#FF9830', label: 'Degraded' }]);
    wm.nodes[0].statusQuery = 'status-fraction';
    renderMap(wm, [
      toDataFrame({
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'status-fraction', type: FieldType.number, values: [0, 0.123456789] },
        ],
      }),
    ]);
    expect(names()).toEqual(['Node A, status 0.123', 'Node B']);
  });

  test('keyboard focus on the node shows the same tooltip, which describes the node', () => {
    renderMap(mappedMap([{ color: '#FF9830', label: 'Degraded' }]));
    const target = screen.getByRole('img', { name: 'Node A, status Degraded' });
    act(() => target.focus());
    const tooltip = screen.getByTestId('weathermap-node-tooltip');
    expect(tooltip).toHaveTextContent('Status: Degraded');
    expect(target).toHaveAttribute('aria-describedby', tooltip.id);
  });

  test.each([
    ['an up node', () => twoNodes('status-up', undefined)],
    ['a down node, which has its badge', () => twoNodes('status-down', undefined)],
    [
      'a mapped value under every mapping, which shows no mapped color',
      () => {
        const wm = twoNodes('status-up', undefined);
        wm.nodes[0].statusValueMappings = [{ value: 5, color: '#FF9830' }];
        return wm;
      },
    ],
  ])('%s without tooltip metrics still has no tooltip, as before', (_, build) => {
    renderMap(build());
    hover('Node A');
    expect(screen.queryByTestId('weathermap-node-tooltip')).toBeNull();
  });
});

// Live node status skips empty buckets at the end of the window (#539).
// Elasticsearch date histograms and Graphite often end the window with an
// empty bucket (a null at the last timestamp). Reading the raw last sample
// took that null for "no data", so every node on those maps showed DOWN while
// the links beside them, bound to the same data source, read fine. Empty
// buckets and non-finite numbers (#632) are skipped; every other last sample
// reads exactly as before.
describe('live status skips empty buckets at the end of the window', () => {
  // Sample times spread over the panel's range, ascending.
  const times = (n: number) => Array.from({ length: n }, (_, i) => 1000 + (1000 * i) / Math.max(1, n - 1));

  // One plain frame per series, as most data sources return it.
  const frame = (name: string, values: Array<number | null>) =>
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times(values.length) },
        { name, type: FieldType.number, values },
      ],
    });

  // Elasticsearch, a terms + date histogram query, as Grafana 12.4 hands it to
  // the panel: one frame per term, named by the term, with "Time" and "Value"
  // fields. The histogram runs to the end of the range, so the bucket that is
  // still filling has no documents yet and holds null.
  const esFrame = (term: string, values: Array<number | null>) =>
    toDataFrame({
      name: term,
      refId: 'A',
      fields: [
        { name: 'Time', type: FieldType.time, values: times(values.length) },
        { name: 'Value', type: FieldType.number, values },
      ],
    });

  // Graphite, as graphite-web's render API returns a series and Grafana's
  // Graphite data source converts it: [value, time] datapoints under the
  // series' alias, with its tags, and the alias as the title so Grafana does
  // not rename it from the tags. The interval carbon has not written yet
  // comes back as a null datapoint.
  const graphiteFrame = (target: string, values: Array<number | null>) =>
    toDataFrame({
      target,
      title: target,
      refId: 'A',
      tags: { name: 'wm', series: target.replace(' ', '__') },
      datapoints: values.map((v, i) => [v, times(values.length)[i]]),
    });

  const nodeName = (label: string) =>
    screen
      .getAllByRole('img')
      .map((el) => el.getAttribute('aria-label') ?? '')
      .find((name) => name.startsWith(`${label},`));

  test('a trailing null after an up value is up', () => {
    renderMap(twoNodes('status', undefined), [frame('status', [0, 1, null])]);
    expect(badgeOf('Node A')).toBeNull();
    expect(nodeName('Node A')).toBe('Node A, up');
  });

  test('a trailing null after a down value is down', () => {
    renderMap(twoNodes('status', undefined), [frame('status', [1, 0, null])]);
    expect(badgeOf('Node A')).not.toBeNull();
    expect(nodeName('Node A')).toBe('Node A, down');
  });

  // With a mapping at 0 too: read as 0 instead of missing, the series would
  // map there and lose its down state. Beside a series with data: a
  // response with nothing in it at all reads Unknown on a map saved before
  // Missing Data (#722, below).
  test.each([
    ['all null', [null, null, null], false],
    ['empty', [], false],
    ['all null, with a mapping at 0', [null, null, null], true],
    ['empty, with a mapping at 0', [], true],
  ] as Array<[string, Array<number | null>, boolean]>)(
    'a series with no real sample (%s) is still down',
    (_, values, mapped) => {
      const wm = twoNodes('status', undefined);
      if (mapped) {
        wm.nodes[0].statusValueMappings = [{ value: 0, color: '#00ff00' }];
      }
      renderMap(wm, [frame('status', values), frame('other', [1, 1])]);
      expect(badgeOf('Node A')).not.toBeNull();
      expect(nodeName('Node A')).toBe('Node A, down');
    }
  );

  test('alone, an empty series is unknown on a map saved before Missing Data, and down on one set to Down (#722)', () => {
    const { unmount } = renderMap(twoNodes('status', undefined), [frame('status', [])]);
    expect(badgeOf('Node A')).toBeNull();
    expect(nodeName('Node A')).toBe('Node A, unknown');
    unmount();
    const down = twoNodes('status', undefined);
    down.settings.missingData = 'down';
    renderMap(down, [frame('status', [])]);
    expect(badgeOf('Node A')).not.toBeNull();
    expect(nodeName('Node A')).toBe('Node A, down');
  });

  test('alone, an all-null series is data: down, as before (#722)', () => {
    renderMap(twoNodes('status', undefined), [frame('status', [null, null, null])]);
    expect(badgeOf('Node A')).not.toBeNull();
    expect(nodeName('Node A')).toBe('Node A, down');
  });

  test('a negative last real value resolves through the mappings, not clamped to 0', () => {
    const wm = twoNodes('status', undefined);
    // -12 falls in the -20 band. Clamped to 0 it would take the -10 band's
    // green, and read as missing it would be down.
    wm.nodes[0].statusValueMappings = [
      { value: -20, color: '#ff9900' },
      { value: -10, color: '#00ff00' },
    ];
    renderMap(wm, [frame('status', [-5, -12, null])]);
    expect(nodeGroup('Node A').querySelector('rect')).toHaveAttribute('stroke', '#ff9900');
    expect(badgeOf('Node A')).toBeNull();
    expect(nodeName('Node A')).toBe('Node A, status -12');
  });

  test('Elasticsearch: a date histogram whose last bucket is empty is not down', () => {
    const wm = twoNodes('STATUS CORE-A', 'STATUS CORE-B');
    // Two terms, so the frames really are one per term. CORE-B went down in
    // the last full bucket, which must still show.
    renderMap(wm, [esFrame('STATUS CORE-A', [1, 1, 1, null]), esFrame('STATUS CORE-B', [1, 1, 0, null])]);
    expect(badgeOf('Node A')).toBeNull();
    expect(nodeName('Node A')).toBe('Node A, up');
    expect(badgeOf('Node B')).not.toBeNull();
    expect(nodeName('Node B')).toBe('Node B, down');
  });

  test('Graphite: a series ending in a null datapoint is not down', () => {
    const wm = twoNodes('STATUS CORE-A', 'STATUS CORE-B');
    renderMap(wm, [graphiteFrame('STATUS CORE-A', [1, 1, null]), graphiteFrame('STATUS CORE-B', [1, 0, null])]);
    expect(badgeOf('Node A')).toBeNull();
    expect(nodeName('Node A')).toBe('Node A, up');
    expect(badgeOf('Node B')).not.toBeNull();
    expect(nodeName('Node B')).toBe('Node B, down');
  });

  // Untyped and legacy frames: with no number-typed field, the status binds the
  // second field (getValueSeries' fallback), which can hold numeric strings
  // or booleans. Node status has always read those as numbers ('0' and false
  // are below 1, so down); they are real samples, and an empty or null one
  // after them is skipped like any other.
  test.each([
    ['numeric strings, up', FieldType.string, ['0', '1'], 'Node A, up'],
    ['numeric strings, down', FieldType.string, ['1', '0'], 'Node A, down'],
    ['numeric strings ending in null', FieldType.string, ['0', '1', null], 'Node A, up'],
    ['numeric strings ending in an empty string', FieldType.string, ['0', '1', ''], 'Node A, up'],
    ['booleans, up', FieldType.boolean, [false, true], 'Node A, up'],
    ['booleans ending in null', FieldType.boolean, [true, false, null], 'Node A, down'],
  ] as Array<[string, FieldType, unknown[], string]>)('a legacy frame of %s', (_, type, values, name) => {
    const legacy = toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times(values.length) },
        { name: 'status', type, values },
      ],
    });
    renderMap(twoNodes('status', undefined), [legacy]);
    expect(nodeName('Node A')).toBe(name);
    expect(badgeOf('Node A') !== null).toBe(name.endsWith('down'));
  });

  test('a legacy numeric string resolves through the mappings as its number', () => {
    const wm = twoNodes('status', undefined);
    wm.nodes[0].statusValueMappings = [
      { value: 0, color: '#00ff00' },
      { value: 10, color: '#ff9900' },
    ];
    const legacy = toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times(2) },
        { name: 'status', type: FieldType.string, values: ['3', '12'] },
      ],
    });
    renderMap(wm, [legacy]);
    expect(nodeGroup('Node A').querySelector('rect')).toHaveAttribute('stroke', '#ff9900');
    expect(nodeName('Node A')).toBe('Node A, status 12');
  });

  // #632: a non-finite number is skipped like an empty bucket, and the node
  // reads the last sample before it, as a link status on the same series does.
  // A status query that divides by zero ends in NaN or Infinity, which
  // compared as "not below 1": NaN and +Infinity read UP, -Infinity DOWN. The
  // last column is what main read before #632.
  test.each([
    ['a trailing NaN after a 0', [1, 0, NaN], 'Node A, down', 'up'],
    ['a trailing NaN after a 1', [0, 1, NaN], 'Node A, up', 'up'],
    ['all NaN: no sample', [NaN, NaN], 'Node A, down', 'up'],
    ['a trailing Infinity after a 0', [0, Infinity], 'Node A, down', 'up'],
    ['a trailing -Infinity after a 1', [1, -Infinity], 'Node A, up', 'down'],
    ['a trailing NaN after a null', [1, null, NaN], 'Node A, up', 'up'],
  ] as Array<[string, Array<number | null>, string, string]>)(
    'a non-finite sample is skipped: %s',
    (_, values, name) => {
      renderMap(twoNodes('status', undefined), [frame('status', values)]);
      expect(nodeName('Node A')).toBe(name);
      expect(badgeOf('Node A') !== null).toBe(name.endsWith('down'));
    }
  );

  // Every other last sample reads exactly as it always has: text that is not
  // a status word (#669, below) and a blank string are compared with 1 as they
  // are, so such text reads UP and a blank string DOWN. Controls: each row
  // reads as on main.
  test.each([
    ['text "standby" after a "0"', FieldType.string, ['0', 'standby'], 'Node A, up'],
    ['text "degraded" after a "1"', FieldType.string, ['1', 'degraded'], 'Node A, up'],
    ['text "n/a"', FieldType.string, ['n/a'], 'Node A, up'],
    ['text, then an empty bucket: the bucket is skipped', FieldType.string, ['degraded', null], 'Node A, up'],
    ['a trailing blank string after a "1"', FieldType.string, ['1', ' '], 'Node A, down'],
  ] as Array<[string, FieldType, unknown[], string]>)('last sample, as before: %s', (_, type, values, name) => {
    const series = toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times(values.length) },
        { name: 'status', type, values },
      ],
    });
    renderMap(twoNodes('status', undefined), [series]);
    expect(nodeName('Node A')).toBe(name);
    expect(badgeOf('Node A') !== null).toBe(name.endsWith('down'));
  });

  // A node bound to a text series (SQL VARCHAR, InfluxDB string fields,
  // Infinity untyped columns, Zabbix Text, Elasticsearch keyword: a frame with
  // no numeric field falls back to fields[1]) whose text is not a status word
  // (#669, below) draws exactly as it did before #632. Main draws such a node
  // as up, or, with value mappings, as mapped with no mapping applying, so it
  // draws exactly like the same node reading 1, or reading a number below
  // every mapping. An earlier version of #632 skipped text too, which turned
  // these nodes red with a ✕ on upgrade.
  test.each([
    ['"standby"', ['standby'], undefined, 'Node A, up'],
    ['"degraded"', ['degraded'], undefined, 'Node A, up'],
    ['"0", then "standby"', ['0', 'standby'], undefined, 'Node A, up'],
    [
      '"Degraded", with mappings 0 → red and 1 → green',
      ['Degraded'],
      [
        { value: 0, color: '#ff0000' },
        { value: 1, color: '#00ff00' },
      ],
      'Node A, status Degraded',
    ],
  ] as Array<[string, string[], Array<{ value: number; color: string }> | undefined, string]>)(
    'a node bound to a text series draws as before: %s',
    (_, values, mappings, name) => {
      const draw = (field: { type: FieldType; values: unknown[] }) => {
        const wm = twoNodes('status', undefined);
        wm.nodes[0].statusValueMappings = mappings;
        const { unmount } = renderMap(wm, [
          toDataFrame({
            fields: [
              { name: 'Time', type: FieldType.time, values: times(field.values.length) },
              { name: 'status', ...field },
            ],
          }),
        ]);
        const drawn = { name: nodeName('Node A'), box: nodeGroup('Node A').outerHTML, badge: badgeOf('Node A') };
        unmount();
        return drawn;
      };
      const text = draw({ type: FieldType.string, values });
      const reference = draw({ type: FieldType.number, values: [mappings ? -5 : 1] });
      expect(text.name).toBe(name);
      expect(text.badge).toBeNull();
      expect(text.box).toBe(reference.box);
    }
  );

  // With mappings, the accessible name says the sample. A boolean is named as
  // it is, as before; a non-finite sample is skipped (#632).
  test.each([
    ['booleans: as before', FieldType.boolean, [true, false], 'Node A, status false'],
    ['booleans, then an empty bucket: as before', FieldType.boolean, [false, true, null], 'Node A, status true'],
    ['a trailing NaN: skipped (was "status NaN")', FieldType.number, [1, NaN], 'Node A, status 1'],
    ['a trailing Infinity: skipped (was "status Infinity")', FieldType.number, [1, Infinity], 'Node A, status 1'],
  ] as Array<[string, FieldType, unknown[], string]>)('mapped last sample: %s', (_, type, values, name) => {
    const wm = twoNodes('status', undefined);
    wm.nodes[0].statusValueMappings = [{ value: -1, color: '#00ff00' }];
    const series = toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times(values.length) },
        { name: 'status', type, values },
      ],
    });
    renderMap(wm, [series]);
    expect(nodeName('Node A')).toBe(name);
  });

  // Control: Prometheus range queries have no trailing null (a missing point
  // is simply absent), so the last non-empty sample is the last sample and these
  // maps read exactly as before.
  test.each([
    [[0, 1], 'Node A, up'],
    [[1, 0], 'Node A, down'],
    [[1, 0.5], 'Node A, down'],
    [[0, 3], 'Node A, up'],
  ])('Prometheus-shaped %j: %s, as before', (values, name) => {
    renderMap(twoNodes('status', undefined), [frame('status', values)]);
    expect(nodeName('Node A')).toBe(name);
    expect(badgeOf('Node A') !== null).toBe(name.endsWith('down'));
  });

  // The rule, across shapes with empty buckets: a node with no Value Display
  // Mode override reads exactly what an explicit "Last" override reads. Some
  // saved maps set statusValueMappingMode: 'last' to work around this bug;
  // the two must not drift apart again. The node has a mapping below every
  // value here, so its name carries the value it read ("status -12"), or
  // "down" when it read nothing. Non-finite samples (#632) are in the table
  // too.
  test.each([
    ['trailing null after up', [0, 1, null]],
    ['trailing null after down', [1, 0, null]],
    ['several trailing nulls', [1, 1, null, null]],
    ['a null gap', [1, null, 0]],
    ['negative then null', [-5, -12, null]],
    ['all null', [null, null]],
    ['trailing NaN', [1, 0, NaN]],
    ['all NaN', [NaN, NaN]],
    ['trailing Infinity', [0, Infinity]],
    ['trailing -Infinity', [1, -Infinity]],
  ] as Array<[string, Array<number | null>]>)('no override reads what an explicit Last reads: %s', (_, values) => {
    const map = (mode?: 'last') => {
      const wm = twoNodes('status', undefined);
      wm.nodes[0].statusValueMappings = [{ value: -100, color: '#00ff00' }];
      wm.nodes[0].statusValueMappingMode = mode;
      return wm;
    };
    const absent = renderMap(map(), [frame('status', values)]);
    const withoutOverride = nodeName('Node A');
    absent.unmount();
    renderMap(map('last'), [frame('status', values)]);
    expect(withoutOverride).toBe(nodeName('Node A'));
  });

  // #632: a node and a link whose status queries bind the same numeric or
  // boolean series agree, whatever the series ends in. On main, a node read
  // [0, NaN], [NaN] and [0, Infinity] as up and [1, -Infinity] as down, the
  // opposite of the link. #669: so do a node and a link on a series of status
  // words, in any case and padding. On main a node read every text up and a
  // link read every text DOWN. Other text still differs (see the control
  // below).
  test.each([
    ['[0, NaN]', 'down', [0, NaN]],
    ['[1, NaN]', 'up', [1, NaN]],
    ['[NaN]', 'down', [NaN]],
    ['[0, Infinity]', 'down', [0, Infinity]],
    ['[1, -Infinity]', 'up', [1, -Infinity]],
    ['[0, 1, null]', 'up', [0, 1, null]],
    ['[1, 0, null]', 'down', [1, 0, null]],
    ['[null, null]', 'down', [null, null]],
    ['[true, false]', 'down', [true, false]],
    ['[false, true]', 'up', [false, true]],
    ...STATUS_WORD_ROWS,
  ] as Array<[string, 'up' | 'down', unknown[]]>)('%s: the node and the link on it are both %s', (_, state, values) => {
    const wm = twoNodes('status', undefined);
    wm.links[0].statusQuery = 'status';
    const sample = values.find((v) => v !== null);
    const type =
      typeof sample === 'boolean'
        ? FieldType.boolean
        : typeof sample === 'string'
          ? FieldType.string
          : FieldType.number;
    renderMap(wm, [
      toDataFrame({
        fields: [
          { name: 'Time', type: FieldType.time, values: times(values.length) },
          { name: 'status', type, values },
        ],
      }),
    ]);
    // The fixture's link has a drill-down, so its focus target is role="link".
    const linkName = Array.from(document.querySelectorAll('[aria-label]'))
      .map((el) => el.getAttribute('aria-label') ?? '')
      .find((name) => name.startsWith('Node A to Node B'));
    expect(linkName).toBeDefined();
    expect(linkName!.startsWith('Node A to Node B, DOWN')).toBe(state === 'down');
    expect(nodeName('Node A')).toBe(`Node A, ${state}`);
  });

  // Control: scrubbing the timeline already replayed the sample at the chosen
  // time (stepping back over nulls); that is unchanged.
  test('timeline scrubbing still reads the sample at the selected time', () => {
    const wm = twoNodes('status', undefined);
    wm.settings.link.timeline = { enabled: true };
    renderMap(wm, [frame('status', [1, 0, null])]);
    expect(nodeName('Node A')).toBe('Node A, down');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(nodeName('Node A')).toBe('Node A, up');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End', keyCode: 35 });
    expect(nodeName('Node A')).toBe('Node A, down');
  });
});

// #669: SQL VARCHAR columns, InfluxDB string fields, Infinity untyped columns,
// Zabbix Text and Elasticsearch keywords report status as text. A status word
// (up, ok, online, true, yes; down, offline, false, no, fail, failed, failure,
// error, critical; any case, padded) reads as 1 or 0, for nodes and links,
// live, scrubbed and with a Value Display Mode override. On main a node read
// every text as up ("down" included) and a link read every text as DOWN.
describe('status words read as their number (#669)', () => {
  const times = (n: number) => Array.from({ length: n }, (_, i) => 1000 + (1000 * i) / Math.max(1, n - 1));
  const statusFrame = (type: FieldType, values: unknown[]) =>
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times(values.length) },
        { name: 'status', type, values },
      ],
    });
  const ariaNames = () =>
    Array.from(document.querySelectorAll('[aria-label]')).map((el) => el.getAttribute('aria-label'));
  const MAPPINGS = [
    { value: 0, color: '#ff0000' },
    { value: 1, color: '#00ff00' },
  ];

  // The whole panel, node and link both bound to the status series, drawn
  // from the words and from the numbers they stand for: the markup and every
  // accessible name must be the same. With mappings 0 → red and 1 → green, a
  // word takes its number's mapping ("status 0"), where main matched none.
  test.each([
    ['["down"]', ['down'], [0], undefined],
    ['["up"]', ['up'], [1], undefined],
    ['["OK", "Error"]', ['OK', 'Error'], [1, 0], undefined],
    ['["no", " Yes "]', ['no', ' Yes '], [0, 1], undefined],
    ['["down"], with mappings', ['down'], [0], MAPPINGS],
    ['["Online"], with mappings', ['Online'], [1], MAPPINGS],
    ['["critical", null], with mappings', ['critical', null], [0, null], MAPPINGS],
  ] as Array<[string, unknown[], Array<number | null>, typeof MAPPINGS | undefined]>)(
    '%s draws exactly as its numbers',
    (_, words, numbers, mappings) => {
      const draw = (type: FieldType, values: unknown[]) => {
        const wm = twoNodes('status', undefined);
        wm.links[0].statusQuery = 'status';
        wm.nodes[0].statusValueMappings = mappings;
        const { container, unmount } = renderMap(wm, [statusFrame(type, values)]);
        const drawn = { markup: container.innerHTML, names: ariaNames() };
        unmount();
        return drawn;
      };
      const fromWords = draw(FieldType.string, words);
      const fromNumbers = draw(FieldType.number, numbers);
      expect(fromWords.names).toEqual(fromNumbers.names);
      expect(fromWords.markup).toBe(fromNumbers.markup);
      // Not vacuous: the drawn state is the number's.
      const down = numbers.filter((v) => v !== null).pop() === 0;
      expect(fromWords.names.some((n) => n?.startsWith('Node A to Node B, DOWN'))).toBe(down);
    }
  );

  // While scrubbing, node status replays the sample at the selected time
  // through toReading, so a word reads there as it does live. On main a
  // scrubbed node read every text as down, "up" included.
  test('scrubbing replays a word as its number', () => {
    const wm = twoNodes('status', undefined);
    wm.links[0].statusQuery = 'status';
    wm.settings.link.timeline = { enabled: true };
    renderMap(wm, [statusFrame(FieldType.string, ['UP', 'down'])]);
    const linkDown = () => ariaNames().some((n) => n?.startsWith('Node A to Node B, DOWN'));
    expect(nodeGroupName()).toBe('Node A, down');
    expect(linkDown()).toBe(true);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(nodeGroupName()).toBe('Node A, up');
    expect(linkDown()).toBe(false);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End', keyCode: 35 });
    expect(nodeGroupName()).toBe('Node A, down');
    expect(linkDown()).toBe(true);
  });

  // A node with a Value Display Mode override reads a word as its number too
  // (on main: no reading, so down). The override aggregates the numbers: min
  // over ["up", "OK"] is 1, max over ["down", "OK", "down"] is 1, and avg over
  // ["up", "down"] is 0.5, below 1.
  test.each([
    ['last', ['down', 'up'], 'Node A, up'],
    ['min', ['up', 'OK'], 'Node A, up'],
    ['max', ['down', 'OK', 'down'], 'Node A, up'],
    ['avg', ['up', 'down'], 'Node A, down'],
  ] as Array<['last' | 'min' | 'max' | 'avg', string[], string]>)(
    'a %s override reads words as numbers',
    (mode, values, name) => {
      const wm = twoNodes('status', undefined);
      wm.nodes[0].statusValueMappingMode = mode;
      renderMap(wm, [statusFrame(FieldType.string, values)]);
      expect(nodeGroupName()).toBe(name);
    }
  );

  // Control: any other text reads exactly as on main. The node compares it
  // with 1 as it is (up), the link has no reading (DOWN), and while scrubbing
  // the node has no reading either (down). On a series of only such text they
  // disagree, as they always have.
  test.each([['degraded'], ['n/a'], ['upstream'], ['not ok'], ['okay'], ['0x0 down']])(
    'other text "%s" reads as on main',
    (text) => {
      const wm = twoNodes('status', undefined);
      wm.links[0].statusQuery = 'status';
      wm.settings.link.timeline = { enabled: true };
      renderMap(wm, [statusFrame(FieldType.string, [text])]);
      expect(nodeGroupName()).toBe('Node A, up');
      expect(ariaNames().some((n) => n?.startsWith('Node A to Node B, DOWN'))).toBe(true);
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
      expect(nodeGroupName()).toBe('Node A, down');
    }
  );
});
