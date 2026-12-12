// One unit per link, everywhere its values are written (#469): a link on an
// Absolute Value scale profile without Link Units of its own reads in the
// profile's Scale Unit. Its value labels, its tooltip rows and the tooltip
// graph must agree; the graph used to fall back to bits per second.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { scaleFacts } from './test/renderSnapshot';

// The graph's axis formatting is Grafana's; what matters here is the unit
// the panel hands it.
const mockGraphUnits: string[] = [];
jest.mock('./components/LinkTooltipGraph', () => ({
  LinkTooltipGraph: ({ units }: { units: string }) => {
    mockGraphUnits.push(units);
    return null;
  },
}));

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic-60', type: FieldType.number, values: [1, 60] },
      { name: 'rx-green', type: FieldType.number, values: [-50, -23] },
      { name: 'rx-red', type: FieldType.number, values: [-20, -45] },
    ],
  }),
];
const panelProps = (wm: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const profile = (mode: 'value' | 'percent') => ({
  id: 'rx',
  name: 'Optical Rx',
  mode,
  unit: 'dBm',
  signedValues: true,
  thresholds: [{ percent: -100, color: '#ff0000' }],
});

// Link 0: optical, on the "rx" profile, its Link Units cleared, with a
// tooltip metric that has no units of its own.
const map = (opts: { units?: string; mode?: 'value' | 'percent'; onProfile?: boolean } = {}) => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.settings.link.defaultUnits = 'bps';
  (wm as unknown as Record<string, unknown>).scaleProfiles = [profile(opts.mode ?? 'value')];
  const link = wm.links[0];
  link.units = opts.units;
  link.sides.A = { ...link.sides.A, query: 'rx-green' };
  link.sides.Z = { ...link.sides.Z, query: 'rx-red' };
  link.tooltipMetrics = [{ label: 'Rx', queryA: 'rx-green' }];
  if (opts.onProfile !== false) {
    (link as unknown as Record<string, unknown>).scaleProfile = 'rx';
  }
  return wm;
};

const hoverFirstLink = () => {
  mockGraphUnits.length = 0;
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  const tooltip = screen.getByTestId('weathermap-link-tooltip').textContent;
  return { tooltip, graph: mockGraphUnits[mockGraphUnits.length - 1] };
};

describe('a link on a scale profile has one unit for labels, tooltip and graph (#469)', () => {
  test('no Link Units on an Absolute Value profile: dBm everywhere, the graph included', () => {
    const { container } = render(<WeathermapPanel {...panelProps(map())} />);
    expect(scaleFacts(container).labels[0]).toBe('-23  dBm');
    const { tooltip, graph } = hoverFirstLink();
    expect(graph).toBe('dBm');
    // The extra metric without units of its own follows the link.
    expect(tooltip).toContain('Rx - ');
    expect(tooltip).toContain('-23  dBm');
    expect(tooltip).not.toMatch(/b\/s/);
  });

  test('Link Units set on the link win over the profile unit', () => {
    render(<WeathermapPanel {...panelProps(map({ units: 'celsius' }))} />);
    expect(hoverFirstLink().graph).toBe('celsius');
  });

  test('a percent-mode profile lends no unit: the panel chain applies', () => {
    render(<WeathermapPanel {...panelProps(map({ mode: 'percent' }))} />);
    expect(hoverFirstLink().graph).toBe('bps');
  });

  test('a default scale in Absolute Value mode with a dBm Scale Unit lends nothing', () => {
    // Only profiles lend a unit: the default scale's unit is for its legend.
    const wm = map({ onProfile: false });
    wm.settings.colorScaleMode = 'value';
    wm.settings.scale.scaleUnit = 'dBm';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels[0]).toBe('0  b/s');
    expect(hoverFirstLink().graph).toBe('bps');
  });

  test('a link on the default scale keeps the chain it had before profiles', () => {
    render(<WeathermapPanel {...panelProps(map({ onProfile: false }))} />);
    expect(hoverFirstLink().graph).toBe('bps');
  });
});
