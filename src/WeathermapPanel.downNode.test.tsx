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

  test('with tooltip metrics, the status comes first, then the metrics as before', () => {
    renderMap(mappedMap([{ color: '#FF9830', label: 'Degraded' }], true));
    hover('Node A');
    expect(tooltipRows()).toEqual(['Node A', 'Status: Degraded', 'Status raw: 1']);
  });

  test('keyboard focus on the node shows the same tooltip, which describes the node', () => {
    renderMap(mappedMap([{ color: '#FF9830', label: 'Degraded' }]));
    const target = screen.getByRole('img', { name: 'Node A, status 1' });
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
// the links beside them, bound to the same data source, read fine. Only empty
// buckets are skipped; every other last sample reads exactly as before.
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
  // map there and lose its down state.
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
      renderMap(wm, [frame('status', values)]);
      expect(badgeOf('Node A')).not.toBeNull();
      expect(nodeName('Node A')).toBe('Node A, down');
    }
  );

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

  // Only empty buckets (null, undefined, an empty string) are skipped. Every
  // other last sample reads exactly as it always has, so saved maps whose
  // status series end in text or a non-finite value do not change: the raw
  // sample is compared with 1 and with the mappings, and named as it is.
  // Text such as "down" compares as not below 1, so it has always read up.
  test.each([
    ['text "up": as before', FieldType.string, ['0', 'up'], 'Node A, up'],
    ['text "down": as before', FieldType.string, ['1', 'down'], 'Node A, up'],
    ['text "OK": as before', FieldType.string, ['OK'], 'Node A, up'],
    ['text, then an empty bucket: the bucket is skipped', FieldType.string, ['down', null], 'Node A, up'],
    ['a trailing NaN: as before', FieldType.number, [1, 0, NaN], 'Node A, up'],
    ['all NaN: as before', FieldType.number, [NaN, NaN], 'Node A, up'],
    ['a trailing Infinity: as before', FieldType.number, [0, Infinity], 'Node A, up'],
    ['a trailing -Infinity: as before', FieldType.number, [1, -Infinity], 'Node A, down'],
    ['a trailing NaN after a null: as before', FieldType.number, [1, null, NaN], 'Node A, up'],
    // A blank (not empty) string compares as 0, so it has always read down.
    ['a trailing blank string: as before', FieldType.string, ['1', ' '], 'Node A, down'],
  ] as Array<[string, FieldType, unknown[], string]>)('last sample: %s', (_, type, values, name) => {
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

  // With mappings, the accessible name says the sample as it is.
  test.each([
    ['booleans: as before', FieldType.boolean, [true, false], 'Node A, status false'],
    [
      'booleans, then an empty bucket: the bucket is skipped',
      FieldType.boolean,
      [false, true, null],
      'Node A, status true',
    ],
    ['a trailing NaN: as before', FieldType.number, [1, NaN], 'Node A, status NaN'],
    ['a trailing Infinity: as before', FieldType.number, [1, Infinity], 'Node A, status Infinity'],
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
  // "down" when it read nothing. (Non-finite samples are not empty buckets:
  // they read as they always have, pinned below.)
  test.each([
    ['trailing null after up', [0, 1, null]],
    ['trailing null after down', [1, 0, null]],
    ['several trailing nulls', [1, 1, null, null]],
    ['a null gap', [1, null, 0]],
    ['negative then null', [-5, -12, null]],
    ['all null', [null, null]],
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
