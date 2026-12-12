// Link-wide tooltip metrics (#557). Every link tooltip metric row named a
// side, so a reading of the whole link (a path's latency, a BGP session's
// state) bound to one side read "BGP state - advertised: 6". A metric's
// Scope can now be Whole link: one row, no side, "Latency: 27 ms". Absent
// (or anything but 'link') is Per side, exactly as before.
import React from 'react';
import { FieldType, getDefaultRelativeTimeRange, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getConnectedLinkData, getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'out', type: FieldType.number, values: [10, 20] },
      { name: 'in', type: FieldType.number, values: [30, 40] },
      { name: 'latency', type: FieldType.number, values: [26, 27] },
      { name: 'latency-back', type: FieldType.number, values: [30, 31] },
      { name: 'state', type: FieldType.number, values: [6, 6] },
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

const map = (configure: (wm: Weathermap) => void = () => undefined) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].sides.A.query = 'out';
  wm.links[0].sides.Z.query = 'in';
  wm.links[0].sides.A.directionLabel = 'advertised';
  wm.links[0].tooltipMetrics = [
    { label: 'Latency', queryA: 'latency', units: 'ms', scope: 'link' },
    { label: 'BGP state', queryA: 'state', units: 'none', scope: 'link', valueMappings: [{ value: 6, text: 'Up' }] },
    { label: 'Per side', queryA: 'latency', queryZ: 'latency-back', units: 'ms' },
  ];
  configure(wm);
  return wm;
};

const metricRows = (link = 0) => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[link].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  const tip = screen.getByTestId('weathermap-link-tooltip');
  const box = Array.from(tip.children).find((c) => c.querySelector(':scope > div') && /Latency/.test(c.textContent!));
  return Array.from(box!.children).map((c) => c.textContent);
};

describe('link-wide tooltip metrics (#557)', () => {
  test('a Whole link metric is one row with no side; a Per side metric keeps its sides', () => {
    renderMap(map());
    expect(metricRows()).toEqual([
      'Latency: 27  ms',
      'BGP state: Up',
      'Per side - advertised: 27  ms, at Node B: 31  ms',
    ]);
  });

  test('a Whole link metric with only a Z side query reads it', () => {
    renderMap(
      map((wm) => {
        wm.links[0].tooltipMetrics![0] = { label: 'Latency', queryZ: 'latency-back', units: 'ms', scope: 'link' };
      })
    );
    expect(metricRows()[0]).toBe('Latency: 31  ms');
  });

  test('a Whole link metric with both queries reads the A side query', () => {
    renderMap(
      map((wm) => {
        wm.links[0].tooltipMetrics![0].queryZ = 'latency-back';
      })
    );
    expect(metricRows()[0]).toBe('Latency: 27  ms');
  });

  test('a Whole link metric with no query, or no reading, reads as the per side rows do', () => {
    renderMap(
      map((wm) => {
        wm.links[0].tooltipMetrics = [
          { label: 'Latency', units: 'ms', scope: 'link' },
          { label: 'Jitter', queryA: 'nope', units: 'ms', scope: 'link' },
        ];
      })
    );
    fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
    const text = screen.getByTestId('weathermap-link-tooltip').textContent;
    expect(text).toContain('LatencyJitter: n/a');
  });

  test.each([
    ['absent', undefined],
    ['side', 'side'],
    ['anything else (hand-edited JSON)', 'whole'],
  ])('scope %s is Per side, as before', (_what, scope) => {
    renderMap(
      map((wm) => {
        (wm.links[0].tooltipMetrics![0] as unknown as { scope: unknown }).scope = scope;
      })
    );
    expect(metricRows()[0]).toBe('Latency - advertised: 27  ms');
  });

  test('on a link through a VIA node, a Whole link metric is one row on every segment', () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    wm.links.forEach((l) => {
      l.tooltipMetrics = [{ label: 'Latency', queryA: 'latency', units: 'ms', scope: 'link' }];
    });
    renderMap(wm);
    expect(metricRows(0)).toEqual(['Latency: 27  ms']);
    expect(metricRows(1)).toEqual(['Latency: 27  ms']);
  });
});
