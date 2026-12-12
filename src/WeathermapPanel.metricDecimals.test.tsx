// Per-metric decimals (#557). Tooltip metrics and the link tooltip's
// Bandwidth row used the panel's Link Value Decimal Places, so at one decimal
// place a prefix count read "18.0" and a 1.25 Gb/s tunnel "1.3 Gb/s". Each
// tooltip metric (link and node) and each link's Bandwidth row can now set
// its own; without one they follow the panel's exactly as before.
import React from 'react';
import { FieldType, getDefaultRelativeTimeRange, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'out', type: FieldType.number, values: [100e6, 600e6] },
      { name: 'in', type: FieldType.number, values: [100e6, 300e6] },
      { name: 'prefixes', type: FieldType.number, values: [18, 18] },
      { name: 'latency', type: FieldType.number, values: [27.25, 27.25] },
    ],
  }),
];

const renderMap = (wm: Weathermap) => {
  const timeRange = getDefaultRelativeTimeRange();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  return render(<WeathermapPanel {...props} />);
};

// A VPN tunnel at the panel's one decimal place: 1.25 Gb/s each way, BGP
// prefixes and latency as tooltip metrics, and the same two on its A node.
const tunnel = (configure: (wm: Weathermap) => void = () => undefined) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.linkDecimals = 1;
  const link = wm.links[0];
  link.units = 'bps';
  link.sides.A.query = 'out';
  link.sides.Z.query = 'in';
  link.sides.A.bandwidth = 1.25e9;
  link.sides.Z.bandwidth = 1.25e9;
  link.tooltipMetrics = [
    { label: 'BGP prefixes', queryA: 'prefixes', units: 'none' },
    { label: 'Latency', queryA: 'latency', queryZ: 'latency', units: 'ms' },
  ];
  wm.nodes[0].tooltipMetrics = [
    { label: 'BGP prefixes', query: 'prefixes', units: 'none' },
    { label: 'Latency', query: 'latency', units: 'ms' },
  ];
  configure(wm);
  return wm;
};

const linkLines = () => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  const tip = screen.getByTestId('weathermap-link-tooltip');
  // The rows, and the metric rows inside their box. A row has no div
  // inside: its values sit in spans (#722).
  return Array.from(tip.querySelectorAll(':scope > div, :scope > div > div'))
    .filter((el) => el.querySelector('div') === null)
    .map((el) => el.textContent ?? '');
};

const nodeLines = () => {
  fireEvent.mouseMove(screen.getByText('Node A').closest('g')!, { clientX: 100, clientY: 150 });
  return Array.from(screen.getByTestId('weathermap-node-tooltip').children).map((c) => c.textContent ?? '');
};

describe('per-metric decimals (#557)', () => {
  test('without overrides every number follows the panel decimals, as before', () => {
    renderMap(tunnel());
    const lines = linkLines();
    expect(lines).toContain('Bandwidth - at Node A: 1.3  Gb/s, at Node B: 1.3  Gb/s');
    expect(lines).toContain('BGP prefixes - at Node A: 18.0');
    expect(lines).toContain('Latency - at Node A: 27.3  ms, at Node B: 27.3  ms');
  });

  test("a link metric's Decimals applies to that metric only", () => {
    renderMap(
      tunnel((wm) => {
        wm.links[0].tooltipMetrics![0].decimals = 0;
        wm.links[0].tooltipMetrics![1].decimals = 2;
      })
    );
    const lines = linkLines();
    expect(lines).toContain('BGP prefixes - at Node A: 18');
    expect(lines).toContain('Latency - at Node A: 27.25  ms, at Node B: 27.25  ms');
    // The rows above keep the panel's.
    expect(lines).toContain('Usage - at Node A: 600.0  Mb/s, at Node B: 300.0  Mb/s');
    expect(lines).toContain('Bandwidth - at Node A: 1.3  Gb/s, at Node B: 1.3  Gb/s');
  });

  test("a link's Bandwidth Decimals applies to its Bandwidth row only", () => {
    renderMap(
      tunnel((wm) => {
        wm.links[0].bandwidthDecimals = 2;
      })
    );
    const lines = linkLines();
    expect(lines).toContain('Bandwidth - at Node A: 1.25  Gb/s, at Node B: 1.25  Gb/s');
    expect(lines).toContain('Usage - at Node A: 600.0  Mb/s, at Node B: 300.0  Mb/s');
    expect(lines).toContain('Throughput (%) - at Node A: 48.0%, at Node B: 24.0%');
    expect(lines).toContain('BGP prefixes - at Node A: 18.0');
  });

  test("a node metric's Decimals applies to that metric only", () => {
    renderMap(
      tunnel((wm) => {
        wm.nodes[0].tooltipMetrics![0].decimals = 0;
      })
    );
    expect(nodeLines()).toEqual(['Node A', 'BGP prefixes: 18', 'Latency: 27.3  ms']);
  });

  test.each([
    ['a negative number', -1],
    ['a fraction', 1.5],
    ['more than 10', 11],
    ['a string', '0'],
    ['null', null],
  ])('a Decimals that is %s (hand-edited JSON) follows the panel', (_what, bad) => {
    renderMap(
      tunnel((wm) => {
        (wm.links[0].tooltipMetrics![0] as unknown as { decimals: unknown }).decimals = bad;
        (wm.links[0] as unknown as { bandwidthDecimals: unknown }).bandwidthDecimals = bad;
        (wm.nodes[0].tooltipMetrics![0] as unknown as { decimals: unknown }).decimals = bad;
      })
    );
    const lines = linkLines();
    expect(lines).toContain('BGP prefixes - at Node A: 18.0');
    expect(lines).toContain('Bandwidth - at Node A: 1.3  Gb/s, at Node B: 1.3  Gb/s');
    expect(nodeLines()).toContain('BGP prefixes: 18.0');
  });

  test('0 and 10 are both honoured', () => {
    renderMap(
      tunnel((wm) => {
        wm.links[0].tooltipMetrics![1].decimals = 10;
        wm.links[0].bandwidthDecimals = 0;
      })
    );
    const lines = linkLines();
    expect(lines).toContain('Latency - at Node A: 27.2500000000  ms, at Node B: 27.2500000000  ms');
    expect(lines).toContain('Bandwidth - at Node A: 1  Gb/s, at Node B: 1  Gb/s');
  });
});
