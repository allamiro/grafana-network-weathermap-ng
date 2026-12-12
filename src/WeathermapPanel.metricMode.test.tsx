// Per-metric Value Display Mode. The panel's Value Display Mode applies to
// every series, which is wrong when a link's metrics disagree on which end of
// the range is the worst: on an optical span, Min gives the worst receive
// power and OSNR but the BEST span loss and BER. A link's tooltip metrics and
// its status query can now each override the panel mode. An absent override
// (the default, and every existing map) follows the panel mode.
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
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { LinkTooltipMetric, SimpleOptions, ValueMappingMode, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

// Three samples per series. Min, max and last are all different, so each mode
// reads a value no other mode does.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1_200_000, 1_600_000, 2_000_000] },
      { name: 'rx', type: FieldType.number, values: [-20, -26, -22] },
      { name: 'loss', type: FieldType.number, values: [18.5, 24.25, 20.75] },
      { name: 'q-margin', type: FieldType.number, values: [-1.5, -4.5, -3.5] },
      // Light lost in the middle of the window, back now.
      { name: 'los', type: FieldType.number, values: [1, 0, 1] },
    ],
  }),
];

const mapWith = (panelMode: ValueMappingMode, metric: Partial<LinkTooltipMetric> = {}) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.valueMappingMode = panelMode;
  wm.settings.link.signedValues = true;
  wm.links[0].units = 'none';
  wm.links[0].sides.A.query = 'rx';
  wm.links[0].sides.Z.query = 'rx';
  wm.links[0].tooltipMetrics = [{ label: 'Span loss', queryA: 'loss', queryZ: 'q-margin', units: 'none', ...metric }];
  return wm;
};

const props = (wm: Weathermap, frames: DataFrame[] = series()) => {
  const timeRange = getDefaultRelativeTimeRange();
  const p = {
    id: 1,
    data: { state: LoadingState.Done, series: frames, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  p.timeRange = {
    from: { valueOf: () => 1_000_000 },
    to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
  } as unknown as PanelProps<SimpleOptions>['timeRange'];
  return p;
};

// The tooltip line of the extra metric, after hovering the link's A half.
const metricLine = () => {
  const polyline = screen.getAllByTestId('link')[0].querySelectorAll('polyline')[0];
  fireEvent.mouseMove(polyline, { clientX: 100, clientY: 150 });
  const tooltip = screen.getByTestId('weathermap-link-tooltip');
  const line = Array.from(tooltip.querySelectorAll('*')).find(
    // A row is a div with no div inside: its values sit in spans (#722).
    (el) => el.tagName === 'DIV' && el.querySelector('div') === null && /Span loss/.test(el.textContent ?? '')
  );
  return (line?.parentElement?.textContent ?? '').replace(/\s+/g, ' ');
};

// The metric's two readings, as numbers (the tooltip shows 3 significant
// figures, so 24.25 reads 24.3).
const readings = () => {
  const line = metricLine();
  const num = (re: RegExp) => parseFloat(line.match(re)?.[1] ?? 'NaN');
  return { inbound: num(/at Node A: (-?[\d.]+)/), outbound: num(/at Node B: (-?[\d.]+)/) };
};

const isDown = () =>
  Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline')).every(
    (p) => p.getAttribute('stroke-dasharray') === '8 4'
  );

describe('tooltip metric override', () => {
  test('a metric set to Max on a Min panel shows the max', () => {
    render(<WeathermapPanel {...props(mapWith('min', { valueMappingMode: 'max' }))} />);

    const { inbound, outbound } = readings();
    expect(inbound).toBeCloseTo(24.25, 0);
    // Max keeps the sign: -1.5 is the largest of -1.5, -4.5, -3.5.
    expect(outbound).toBeCloseTo(-1.5, 1);
  });

  test('a metric set to Last on a Min panel shows the last value', () => {
    render(<WeathermapPanel {...props(mapWith('min', { valueMappingMode: 'last' }))} />);

    expect(readings()).toEqual({ inbound: expect.closeTo(20.75, 0), outbound: expect.closeTo(-3.5, 1) });
  });

  test.each<ValueMappingMode>(['min', 'max', 'last'])('an absent override follows the panel mode (%s)', (mode) => {
    const expected = { min: 18.5, max: 24.25, last: 20.75 }[mode as 'min' | 'max' | 'last'];
    render(<WeathermapPanel {...props(mapWith(mode))} />);

    expect(readings().inbound).toBeCloseTo(expected, 0);
  });

  test('an override equal to the panel mode changes nothing', () => {
    const absent = render(<WeathermapPanel {...props(mapWith('min'))} />);
    const withAbsent = metricLine();
    absent.unmount();

    render(<WeathermapPanel {...props(mapWith('min', { valueMappingMode: 'min' }))} />);
    expect(metricLine()).toBe(withAbsent);
  });

  test('an unknown saved override follows the panel mode, not Last', () => {
    const metric = { valueMappingMode: 'worst' as unknown as ValueMappingMode };
    render(<WeathermapPanel {...props(mapWith('min', metric))} />);

    expect(readings().inbound).toBeCloseTo(18.5, 0);
  });

  test('the override applies to the tooltip metric only, not the link value', () => {
    const { container } = render(<WeathermapPanel {...props(mapWith('min', { valueMappingMode: 'max' }))} />);

    // The link sides still read Min: -26, not Max: -20.
    expect(container.querySelector('svg')!.textContent).toContain('-26');
    expect(container.querySelector('svg')!.textContent).not.toContain('-20');
  });

  test('while the timeline is scrubbed, the metric reads the sample at that time', () => {
    const wm = mapWith('min', { valueMappingMode: 'max' });
    wm.settings.link.timeline = { enabled: true };
    render(<WeathermapPanel {...props(wm)} />);
    // Live: the max over the range.
    expect(readings().inbound).toBeCloseTo(24.25, 0);

    // Home: the start of the range. A scrubbed reading is the sample at that
    // time in every mode (here the first, 18.5), not the max over the range.
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(readings().inbound).toBeCloseTo(18.5, 0);
  });
});

describe('status query override', () => {
  const withStatus = (panelMode: ValueMappingMode, statusMode?: ValueMappingMode) => {
    const wm = mapWith(panelMode);
    wm.links[0].statusQuery = 'los';
    if (statusMode) {
      wm.links[0].statusValueMappingMode = statusMode;
    }
    return wm;
  };

  test('absent: a Min panel reads the status at its worst, so the link is down', () => {
    render(<WeathermapPanel {...props(withStatus('min'))} />);
    expect(isDown()).toBe(true);
  });

  test('a status set to Last on a Min panel reads the current state: up', () => {
    render(<WeathermapPanel {...props(withStatus('min', 'last'))} />);
    expect(isDown()).toBe(false);
  });

  test('a status set to Min on a Last panel is down if it was down in the window', () => {
    render(<WeathermapPanel {...props(withStatus('last', 'min'))} />);
    expect(isDown()).toBe(true);
  });

  test('absent on a Last panel: up', () => {
    render(<WeathermapPanel {...props(withStatus('last'))} />);
    expect(isDown()).toBe(false);
  });

  test('a status override on a missing series is still down', () => {
    const wm = withStatus('min', 'last');
    wm.links[0].statusQuery = 'no-such-series';
    render(<WeathermapPanel {...props(wm)} />);
    expect(isDown()).toBe(true);
  });
});

describe('node Value Display Mode overrides', () => {
  const withNode = () => {
    const wm = mapWith('min');
    wm.settings.link.linkDecimals = 2;
    wm.nodes[0].tooltipMetrics = [{ label: 'Span loss', query: 'loss', units: 'none' }];
    wm.nodes[0].statusQuery = 'los';
    wm.nodes[0].colors.statusDown = '#ff0000';
    return wm;
  };
  const nodeBox = () => screen.getByText('Node A', { selector: 'text' }).closest('g')!.querySelector('rect')!;
  const nodeMetric = () => {
    fireEvent.mouseMove(screen.getByText('Node A', { selector: 'text' }).closest('g')!, { clientX: 100, clientY: 150 });
    return screen.getByTestId('weathermap-node-tooltip').lastElementChild!.textContent;
  };

  test.each([
    ['last', '20.75'],
    ['avg', '21.17'],
    ['min', '18.50'],
    ['max', '24.25'],
    ['p95', '24.25'],
  ] as const)('a node tooltip can select %s independently of the panel', (valueMappingMode, expected) => {
    const wm = withNode();
    Object.assign(wm.nodes[0].tooltipMetrics![0], { valueMappingMode });
    render(<WeathermapPanel {...props(wm)} />);
    expect(nodeMetric()).toBe(`Span loss: ${expected}`);
  });

  test('a node metric override preserves negative values and missing data', () => {
    const wm = withNode();
    Object.assign(wm.nodes[0].tooltipMetrics![0], { query: 'q-margin', valueMappingMode: 'max' });
    const view = render(<WeathermapPanel {...props(wm)} />);
    expect(nodeMetric()).toBe('Span loss: -1.50');
    view.unmount();
    wm.nodes[0].tooltipMetrics![0].query = 'missing';
    render(<WeathermapPanel {...props(wm)} />);
    expect(nodeMetric()).toBe('Span loss: n/a');
  });

  test('timeline scrubbing samples node metrics instead of aggregating', () => {
    const wm = withNode();
    Object.assign(wm.nodes[0].tooltipMetrics![0], { valueMappingMode: 'max' });
    wm.settings.link.timeline = { enabled: true };
    render(<WeathermapPanel {...props(wm)} />);
    expect(nodeMetric()).toBe('Span loss: 24.25');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(nodeMetric()).toBe('Span loss: 18.50');
  });

  test('an explicit node status Min detects a down sample within the range', () => {
    const wm = withNode();
    Object.assign(wm.nodes[0], { statusValueMappingMode: 'min' });
    render(<WeathermapPanel {...props(wm)} />);
    expect(nodeBox()).toHaveAttribute('stroke', '#ff0000');
  });

  test('node status overrides preserve signed mapping inputs', () => {
    const wm = withNode();
    Object.assign(wm.nodes[0], { statusQuery: 'q-margin', statusValueMappingMode: 'min' });
    wm.nodes[0].statusValueMappings = [
      { value: -5, color: '#ffaa00' },
      { value: -4, color: '#00ff00' },
    ];
    render(<WeathermapPanel {...props(wm)} />);
    expect(nodeBox()).toHaveAttribute('stroke', '#ffaa00');
  });

  test('a node status override still uses the selected timeline sample', () => {
    const wm = withNode();
    Object.assign(wm.nodes[0], { statusValueMappingMode: 'min' });
    wm.settings.link.timeline = { enabled: true };
    render(<WeathermapPanel {...props(wm)} />);
    expect(nodeBox()).toHaveAttribute('stroke', '#ff0000');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(nodeBox()).not.toHaveAttribute('stroke', '#ff0000');
  });
});

test.each([
  ['avg', 'Span loss - at Node A: 21.17, at Node B: -3.17'],
  ['p95', 'Span loss - at Node A: 24.25, at Node B: -1.50'],
] as const)('link metric %s keeps exact formatted values', (valueMappingMode, expected) => {
  const wm = mapWith('min', { valueMappingMode });
  wm.settings.link.linkDecimals = 2;
  render(<WeathermapPanel {...props(wm)} />);
  expect(metricLine()).toBe(expected);
});

// #554: the same series from an untyped or legacy source: one frame per
// series with the readings as strings, and the status as booleans. Without a
// number-typed field the panel binds each frame's second field. Every Value
// Display Mode override must read these exactly as it reads the numbers above.
describe('overrides on legacy frames of numeric strings and booleans (#554)', () => {
  const times = [1_200_000, 1_600_000, 2_000_000];
  const frame = (name: string, type: FieldType, values: unknown[]) =>
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: times },
        { name, type, values },
      ],
    });
  const legacy = () => [
    frame('rx', FieldType.string, ['-20', '-26', '-22']),
    frame('loss', FieldType.string, ['18.5', '24.25', '20.75']),
    frame('q-margin', FieldType.string, ['-1.5', '-4.5', '-3.5']),
    // Light lost in the middle of the window, back now.
    frame('los', FieldType.boolean, [true, false, true]),
    frame('state', FieldType.string, ['1', '0', '1']),
  ];

  test('a tooltip metric set to Max reads the strings as the numbers', () => {
    render(<WeathermapPanel {...props(mapWith('min', { valueMappingMode: 'max' }), legacy())} />);
    const { inbound, outbound } = readings();
    expect(inbound).toBeCloseTo(24.25, 0);
    expect(outbound).toBeCloseTo(-1.5, 1);
  });

  test.each([
    ['last', false],
    ['min', true],
  ] as const)('a link status set to %s on a boolean status: down is %s', (mode, down) => {
    const wm = mapWith('last');
    wm.links[0].statusQuery = 'los';
    wm.links[0].statusValueMappingMode = mode;
    render(<WeathermapPanel {...props(wm, legacy())} />);
    expect(isDown()).toBe(down);
  });

  test.each([
    ['los', 'max', false],
    ['los', 'min', true],
    ['state', 'last', false],
    ['state', 'max', false],
    ['state', 'min', true],
  ] as const)('a node status %s set to %s: down is %s', (query, mode, down) => {
    const wm = mapWith('last');
    Object.assign(wm.nodes[0], { statusQuery: query, statusValueMappingMode: mode });
    wm.nodes[0].colors.statusDown = '#ff0000';
    render(<WeathermapPanel {...props(wm, legacy())} />);
    const box = screen.getByText('Node A', { selector: 'text' }).closest('g')!.querySelector('rect')!;
    expect(box.getAttribute('stroke') === '#ff0000').toBe(down);
  });
});
