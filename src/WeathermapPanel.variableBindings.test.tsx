// Query bindings with template variables (#612).
//
// A binding such as `$dev status` names a series only once the dashboard's
// variables are resolved. The drawn link held the resolved name, but its
// status was looked up with the saved, unresolved one, so `$dev status`
// matched no series and every such link read DOWN, while a node with the same
// query read up.
//
// The rule: a map whose bindings use variables draws exactly what the same
// map with the resolved names draws. It is checked for every binding that
// decides what a link or node shows: node status, link status (with and
// without its own Value Display Mode), both sides' traffic and bandwidth, and
// for each panel of a repeated row, which resolves the variables to its own
// value.
import React from 'react';
import { dateTime, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(3000), raw: { from: 'now-1h', to: 'now' } };

const GREEN = '#00ff00';
const ORANGE = '#ffa500';

type Readings = Record<string, number[]>;

// One wide frame, as Prometheus, TestData and SQL return several series.
const series = (readings: Readings) => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000, 3000] },
      ...Object.entries(readings).map(([name, values]) => ({ name, type: FieldType.number, values })),
    ],
  }),
];

// Both sites report. The status series of core-edge ends on 1 (up); with a
// Value Display Mode of Min it reads 0 (down), so the override branch is told
// apart from the plain lookup.
const READINGS: Readings = {
  'core status': [1, 1, 1],
  'edge status': [1, 1, 1],
  'core-edge status': [0, 1, 1],
  'core-edge out': [10, 20, 50],
  'core-edge in': [10, 20, 40],
  'core-edge bw': [100, 100, 100],
};

// The same map, with literal bindings or with variables that resolve to them.
const mapWith = (bind: (name: string) => string, edit?: (wm: Weathermap) => void): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [core, edge] = wm.nodes;
  core.label = 'Core';
  core.statusQuery = bind('core status');
  edge.label = 'Edge';
  edge.statusQuery = bind('edge status');
  const link = wm.links[0];
  link.id = 'variable-bindings-link';
  link.statusQuery = bind('core-edge status');
  link.sides.A = {
    ...link.sides.A,
    query: bind('core-edge out'),
    bandwidthQuery: bind('core-edge bw'),
    dashboardLink: '',
  };
  link.sides.Z = {
    ...link.sides.Z,
    query: bind('core-edge in'),
    bandwidthQuery: bind('core-edge bw'),
    dashboardLink: '',
  };
  // Colors by utilization, so a bandwidth that didn't resolve would show.
  wm.scale = [
    { percent: 0, color: GREEN },
    { percent: 45, color: ORANGE },
  ];
  edit?.(wm);
  return wm;
};
const literal = (name: string) => name;
// `$dev` resolves to core and `$peer` to edge: "core-edge status" is saved as
// "$dev-$peer status".
const templated = (name: string) => name.replace(/^core/, '$dev').replace(/edge/, '$peer');
const resolve = (vars: Record<string, string>) => (s: string) =>
  s.replace(/\$(\w+)/g, (all, v: string) => vars[v] ?? all);

const props = (wm: Weathermap, readings: Readings, vars: Record<string, string> = { dev: 'core', peer: 'edge' }) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(readings), timeRange },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: wm },
    width: 600,
    height: 600,
    replaceVariables: resolve(vars),
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// What a viewer hears (the focusable map elements' accessible names) and sees
// of the link: its value pills, its dash and its ✕ badges.
const drawn = (wm: Weathermap, readings: Readings = READINGS, vars?: Record<string, string>) => {
  const { container, unmount } = render(<WeathermapPanel {...props(wm, readings, vars)} />);
  const link = container.querySelector('[data-testid="link"]')!;
  const result = {
    names: Array.from(container.querySelectorAll('[tabindex="0"]'))
      .map((el) => el.getAttribute('aria-label'))
      .filter((n): n is string => n !== null && /^(Core|Edge)/.test(n)),
    pills: Array.from(container.querySelectorAll('[data-testid="link-value-label"]')).map((g) =>
      g.textContent!.replace(/\s+/g, ' ').trim()
    ),
    dashes: Array.from(link.querySelectorAll('polyline')).map((p) => p.getAttribute('stroke-dasharray')),
    strokes: Array.from(link.querySelectorAll('polyline')).map((p) => p.getAttribute('stroke')),
    downMarkers: container.querySelectorAll('[data-testid="link-down-marker"]').length,
  };
  unmount();
  return result;
};

const UP = {
  names: ['Core, up', 'Edge, up', 'Core to Edge, 50 %; Edge to Core, 40 %'],
  pills: ['50 %', '40 %'],
  dashes: [null, null],
  strokes: [ORANGE, GREEN],
  downMarkers: 0,
};

describe('bindings with template variables resolve as the names they stand for (#612)', () => {
  test('control: the map with literal names reads up, with its traffic', () => {
    expect(drawn(mapWith(literal, (wm) => (wm.links[0].units = 'percent')))).toEqual(UP);
  });

  test('a node and a link with the same templated status query both read up', () => {
    const wm = mapWith(templated, (m) => (m.links[0].units = 'percent'));
    expect(wm.links[0].statusQuery).toBe('$dev-$peer status');
    expect(wm.nodes[0].statusQuery).toBe('$dev status');
    expect(drawn(wm)).toEqual(UP);
  });

  test('a templated link status that reports 0 is DOWN, as the literal one is', () => {
    const down = { ...READINGS, 'core-edge status': [1, 1, 0] };
    const expected = drawn(mapWith(literal), down);
    expect(expected.names).toContain('Core to Edge, DOWN');
    expect(drawn(mapWith(templated), down)).toEqual(expected);
  });

  test('the link status with its own Value Display Mode reads the templated series', () => {
    // Min of [0, 1, 1] is 0: the override reads DOWN where the last sample
    // would read up. The templated map must agree with the literal one.
    const withMin = (m: Weathermap) => (m.links[0].statusValueMappingMode = 'min');
    const expected = drawn(mapWith(literal, withMin));
    expect(expected.names).toContain('Core to Edge, DOWN');
    expect(drawn(mapWith(templated, withMin))).toEqual(expected);

    // And Max reads up, on both.
    const withMax = (m: Weathermap) => (m.links[0].statusValueMappingMode = 'max');
    const up = drawn(mapWith(literal, withMax));
    expect(up.names.find((n) => n.startsWith('Core to Edge'))).not.toContain('DOWN');
    expect(drawn(mapWith(templated, withMax))).toEqual(up);
  });

  test('every binding of the map: the templated map draws what the literal one draws', () => {
    // Bandwidth from a query (100), traffic in b/s: values, percentages and
    // status all come through the variables.
    const bps = (m: Weathermap) => (m.links[0].units = 'bps');
    expect(drawn(mapWith(templated, bps))).toEqual(drawn(mapWith(literal, bps)));
  });

  test('each panel of a repeated row reads its own site, for nodes and links', () => {
    // A row repeated by $dev: one panel per site, each resolving $dev to its
    // own value. atl is up, nyc reports 0.
    const readings: Readings = {
      'atl status': [1, 1, 1],
      'nyc status': [1, 1, 0],
      'edge status': [1, 1, 1],
      'atl-edge status': [1, 1, 1],
      'nyc-edge status': [1, 1, 0],
      'atl-edge out': [50, 50, 50],
      'atl-edge in': [40, 40, 40],
      'nyc-edge out': [50, 50, 50],
      'nyc-edge in': [40, 40, 40],
      'atl-edge bw': [100, 100, 100],
      'nyc-edge bw': [100, 100, 100],
    };
    const site = (dev: string) =>
      drawn(
        mapWith(templated, (m) => (m.links[0].units = 'percent')),
        readings,
        { dev, peer: 'edge' }
      );
    expect(site('atl').names).toEqual(['Core, up', 'Edge, up', 'Core to Edge, 50 %; Edge to Core, 40 %']);
    expect(site('nyc').names).toEqual(['Core, down', 'Edge, up', 'Core to Edge, DOWN']);
  });

  test('a status query whose variable resolves to nothing is no status query, for nodes and links', () => {
    // $status is empty on this dashboard: the node shows no status, and so
    // must the link, rather than reading DOWN.
    const noStatus = (m: Weathermap) => {
      m.links[0].units = 'percent';
      m.nodes[0].statusQuery = undefined;
      m.links[0].statusQuery = undefined;
    };
    const emptyVariable = (m: Weathermap) => {
      m.links[0].units = 'percent';
      m.nodes[0].statusQuery = '$status';
      m.links[0].statusQuery = '$status';
    };
    const expected = drawn(mapWith(literal, noStatus));
    expect(expected.names[2]).toBe('Core to Edge, 50 %; Edge to Core, 40 %');
    expect(drawn(mapWith(literal, emptyVariable), READINGS, { dev: 'core', peer: 'edge', status: '' })).toEqual(
      expected
    );
  });
});
