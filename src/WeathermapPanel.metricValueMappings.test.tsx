// Text for coded values in tooltip metrics (#557). A tooltip metric showed
// only a number, so a coded reading needed its code table in the label
// ("SLA class (2 voice, 1 business, 0 default)"). A metric's value mappings
// now show their text instead of a reading they match exactly; any other
// reading shows the number, and no reading stays n/a. Link and node metrics
// alike; a metric without mappings reads exactly as before.
import React from 'react';
import { FieldType, getDefaultRelativeTimeRange, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, TooltipValueMapping, Weathermap } from './types';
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
      { name: 'out', type: FieldType.number, values: [10, 20] },
      { name: 'in', type: FieldType.number, values: [30, 40] },
      // The SLA class each way: voice toward the hub, an unmapped 3 back.
      { name: 'sla-a', type: FieldType.number, values: [1, 2] },
      { name: 'sla-z', type: FieldType.number, values: [2, 3] },
      { name: 'bgp-state', type: FieldType.number, values: [6, 6] },
    ],
  }),
];

const renderMap = (wm: Weathermap, replaceVariables?: (s: string) => string) => {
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
    ...(replaceVariables ? { replaceVariables } : {}),
  } as unknown as PanelProps<SimpleOptions>;
  return render(<WeathermapPanel {...props} />);
};

const SLA: TooltipValueMapping[] = [
  { value: 2, text: 'voice' },
  { value: 1, text: 'business' },
  { value: 0, text: 'default' },
];

const map = (configure: (wm: Weathermap) => void = () => undefined) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.linkDecimals = 1;
  wm.links[0].sides.A.query = 'out';
  wm.links[0].sides.Z.query = 'in';
  wm.links[0].tooltipMetrics = [
    { label: 'SLA class', queryA: 'sla-a', queryZ: 'sla-z', units: 'none', valueMappings: SLA },
    { label: 'Missing', queryA: 'nope', units: 'none', valueMappings: SLA },
  ];
  wm.nodes[0].tooltipMetrics = [
    { label: 'BGP state', query: 'bgp-state', units: 'none', valueMappings: [{ value: 6, text: 'Established' }] },
  ];
  configure(wm);
  return wm;
};

const metricRows = () => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  const tip = screen.getByTestId('weathermap-link-tooltip');
  return Array.from(tip.querySelectorAll(':scope > div > div'))
    .map((el) => el.textContent ?? '')
    .filter((t) => /^(SLA class|Missing)/.test(t));
};

const nodeLines = () => {
  fireEvent.mouseMove(screen.getByText('Node A').closest('g')!, { clientX: 100, clientY: 150 });
  return Array.from(screen.getByTestId('weathermap-node-tooltip').children).map((c) => c.textContent ?? '');
};

describe('value mappings on tooltip metrics (#557)', () => {
  test('a mapped reading shows its text; an unmapped one shows the number; none stays n/a', () => {
    renderMap(map());
    expect(metricRows()).toEqual(['SLA class - at Node A: voice, at Node B: 3.0', 'Missing - at Node A: n/a']);
  });

  test("a node metric's mapped reading shows its text", () => {
    renderMap(map());
    expect(nodeLines()).toEqual(['Node A', 'BGP state: Established']);
  });

  test('the mapping matches the reading after the Value Display Mode', () => {
    renderMap(
      map((wm) => {
        // Min of 1, 2 is 1: business; min of 2, 3 is 2: voice. The last
        // samples (2 and 3) would read voice and 3.0.
        wm.links[0].tooltipMetrics![0].valueMappingMode = 'min';
      })
    );
    expect(metricRows()[0]).toBe('SLA class - at Node A: business, at Node B: voice');
  });

  test('without mappings, or with an empty list, the numbers read as before', () => {
    renderMap(
      map((wm) => {
        delete wm.links[0].tooltipMetrics![0].valueMappings;
        wm.nodes[0].tooltipMetrics![0].valueMappings = [];
      })
    );
    expect(metricRows()[0]).toBe('SLA class - at Node A: 2.0, at Node B: 3.0');
    expect(nodeLines()).toEqual(['Node A', 'BGP state: 6.0']);
  });

  test('the first matching mapping wins', () => {
    renderMap(
      map((wm) => {
        wm.links[0].tooltipMetrics![0].valueMappings = [
          { value: 2, text: 'voice' },
          { value: 2, text: 'second' },
        ];
      })
    );
    expect(metricRows()[0]).toBe('SLA class - at Node A: voice, at Node B: 3.0');
  });

  test('broken mappings (hand-edited JSON) match nothing and never break the tooltip', () => {
    renderMap(
      map((wm) => {
        (wm.links[0].tooltipMetrics![0] as unknown as { valueMappings: unknown }).valueMappings = [
          null,
          { value: '2', text: 'string value' },
          { value: 2, text: '   ' },
          { value: 2, text: 7 },
          { value: 3 },
          'voice',
        ];
        (wm.nodes[0].tooltipMetrics![0] as unknown as { valueMappings: unknown }).valueMappings = { 6: 'x' };
      })
    );
    expect(metricRows()[0]).toBe('SLA class - at Node A: 2.0, at Node B: 3.0');
    expect(nodeLines()).toEqual(['Node A', 'BGP state: 6.0']);
  });

  test('template variables in the text are resolved', () => {
    renderMap(
      map((wm) => {
        wm.links[0].tooltipMetrics![0].valueMappings = [{ value: 2, text: '$class' }];
      }),
      (s) => s.replace('$class', 'voice (EF)')
    );
    expect(metricRows()[0]).toBe('SLA class - at Node A: voice (EF), at Node B: 3.0');
  });
});
