// Template variables in every user-entered map field (#565). Labels, queries,
// status queries, dashboard links and bandwidth queries already resolved
// through the panel's replaceVariables; tooltip metrics (label, query, units),
// port labels, direction labels, link units, the legend title and the status
// legend labels were read raw, so `$edge` showed literally and a metric bound
// to `LAT $edge` read n/a.
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'LAT EDGE-1', type: FieldType.number, values: [9, 8.7] },
      { name: 'ERR EDGE-1', type: FieldType.number, values: [1, 3] },
      { name: 'traffic', type: FieldType.number, values: [1, 60] },
    ],
  }),
];

// The dashboard's variables: $edge = EDGE-1, $unit = ms, $dir = To.
const variables: Record<string, string> = { edge: 'EDGE-1', unit: 'ms', dir: 'To' };
const replaceVariables = (s: string) => s.replace(/\$(\w+)/g, (m, name) => variables[name] ?? m);

const panelProps = (wm: Weathermap, extra: Partial<PanelProps<SimpleOptions>> = {}) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
    replaceVariables,
    ...extra,
  }) as unknown as PanelProps<SimpleOptions>;

const templatedMap = () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [nodeA] = wm.nodes;
  nodeA.tooltipMetrics = [{ label: 'Latency of $edge', query: 'LAT $edge', units: '$unit' }];
  const link = wm.links[0];
  link.sides.A.query = 'traffic';
  link.sides.A.portLabel = '$edge ge-0/0/1';
  link.sides.A.directionLabel = '$dir $edge';
  link.tooltipMetrics = [{ label: 'Errors on $edge', queryA: 'ERR $edge', queryZ: 'ERR $edge' }];
  return wm;
};

// Open a tooltip the way a keyboard user does: focus the element's target.
const focusTarget = (name: RegExp) => {
  const el = (screen.queryByRole('img', { name }) ?? screen.getByRole('link', { name })) as unknown as SVGElement;
  act(() => el.focus());
};

describe('template variables in tooltip metrics and labels (#565)', () => {
  test('a node tooltip metric resolves its label, query and units', () => {
    render(<WeathermapPanel {...panelProps(templatedMap())} />);
    focusTarget(/^Node A/);
    const tooltip = screen.getByTestId('weathermap-node-tooltip');
    expect(tooltip).toHaveTextContent('Latency of EDGE-1: 8.70 ms');
    expect(tooltip).not.toHaveTextContent('$');
  });

  test('a link tooltip metric resolves its label and query, and the side its direction label', async () => {
    render(<WeathermapPanel {...panelProps(templatedMap())} />);
    const polyline = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    // Inside act(): the tooltip's uPlot graph sets its cursor state in a
    // microtask after it mounts (#577).
    await act(async () => {
      fireEvent.mouseMove(polyline, { clientX: 100, clientY: 150 });
    });
    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    // Both sides' queries resolve, so both read 3 (an unresolved one is n/a).
    // The Z side has no direction label, so it is named after its end (#596).
    const row = within(tooltip).getByText(/^Errors on /);
    expect(row.textContent).toBe('Errors on EDGE-1 - To EDGE-1: 3  b/s, at Node B: 3  b/s');
    expect(tooltip).not.toHaveTextContent('$');
    // Leave the link, so the tooltip chart doesn't update after the test.
    fireEvent.mouseOut(polyline);
  });

  test('a port label resolves its variable', () => {
    const { container } = render(<WeathermapPanel {...panelProps(templatedMap())} />);
    expect(within(container).getByText('EDGE-1 ge-0/0/1')).toBeInTheDocument();
    expect(container.textContent).not.toContain('$edge');
  });

  test('link units can come from a variable', () => {
    const wm = templatedMap();
    wm.links[0].units = '$unit';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    // 60 in ms, not 60 b/s.
    expect(container.querySelector('[data-testid="link-value-label"] text')!.textContent).toBe('60  ms');
  });

  test('the legend title and the status legend labels resolve variables', () => {
    const wm = templatedMap();
    wm.settings.scale.title = 'Traffic at $edge';
    wm.settings.statusLegend = {
      enabled: true,
      position: { x: 1, y: 1 },
      items: [{ color: '#ff0000', label: '$edge down' }],
    };
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(screen.getByTestId('color-scale')).toHaveTextContent('Traffic at EDGE-1');
    expect(screen.getByTestId('status-legend')).toHaveTextContent('EDGE-1 down');
  });

  test('without any variable the same fields are shown as saved', () => {
    const wm = templatedMap();
    wm.nodes[0].tooltipMetrics = [{ label: 'Latency', query: 'LAT EDGE-1', units: 'ms' }];
    wm.settings.scale.title = 'Traffic Load';
    render(<WeathermapPanel {...panelProps(wm)} />);
    focusTarget(/^Node A/);
    expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent('Latency: 8.70 ms');
    expect(screen.getByTestId('color-scale')).toHaveTextContent('Traffic Load');
  });
});
