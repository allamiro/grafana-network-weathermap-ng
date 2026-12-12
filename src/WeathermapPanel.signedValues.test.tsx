// Signed link values for optical level maps (#461). Optical receive power is a
// signed dBm reading, usually negative. Link values used to go through the
// throughput path, which clamps negatives to 0 and resolves an all-null series
// to 0, so -23 dBm rendered as "0 dBm" and took the 0 dBm threshold color. The
// opt-in `settings.link.signedValues` keeps the sign, keeps "no data" apart
// from a real 0, and leaves every existing map (option absent) unchanged.
import React from 'react';
import fs from 'fs';
import path from 'path';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { hover } from './test/hover';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Threshold, Weathermap } from './types';
import { getData, theme } from './testData';
import { getSolidFromAlphaColor, handleVersionedStateUpdates } from './utils';

const RED = '#ff0000';
const ORANGE = '#ff9900';
const GREEN = '#00ff00';
const PURPLE = '#9900ff';

// The thresholds from the issue: red below -41, orange -41..-36, green -36..0,
// purple at 0 and above. "Red below -41" needs a lower bound, so the red band
// starts well under any real receiver floor. Saved out of order on purpose:
// hand-edited or provisioned JSON is not guaranteed to be sorted.
const opticalScale = (): Threshold[] => [
  { percent: 0, color: PURPLE },
  { percent: -41, color: ORANGE },
  { percent: -100, color: RED },
  { percent: -36, color: GREEN },
];

// One wide frame: each value field is a bindable series named after the field.
const liveSeries = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'rx-green', type: FieldType.number, values: [-50, -23] },
      { name: 'rx-red', type: FieldType.number, values: [-20, -45] },
      { name: 'rx-orange', type: FieldType.number, values: [-10, -38.5] },
      { name: 'rx-zero', type: FieldType.number, values: [-3, 0] },
      { name: 'rx-positive', type: FieldType.number, values: [-3, 3] },
      { name: 'rx-null', type: FieldType.number, values: [null, null] },
    ],
  }),
];

const baseProps = (wm: Weathermap, series = liveSeries()) => {
  const timeRange = getDefaultRelativeTimeRange();
  return {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

const opticalMap = (a: string, z: string, signedValues = true) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.signedValues = signedValues;
  wm.settings.colorScaleMode = 'value';
  wm.scale = opticalScale();
  wm.links[0].units = 'dBm';
  wm.links[0].sides.A.query = a;
  wm.links[0].sides.Z.query = z;
  return wm;
};

// Value labels: the A-side label group is rendered before the Z-side group.
// Raw textContent keeps the formatter's double space ("-23  dBm").
const labels = (container: HTMLElement) =>
  within(container)
    .queryAllByTestId('link-value-label')
    .map((g) => g.querySelector('text')!.textContent);

// Link halves: the first polyline of the link is A, the second Z.
const strokes = () =>
  Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline')).map((p) => p.getAttribute('stroke'));

// The "no data" color is the plain link stroke color (no threshold applies).
const noDataColor = (wm: Weathermap) =>
  getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);

describe('signed link values (#461)', () => {
  test('1. labels show the signed reading with its unit on each direction', () => {
    const { container } = render(<WeathermapPanel {...baseProps(opticalMap('rx-green', 'rx-red'))} />);
    expect(labels(container)).toEqual(['-23  dBm', '-45  dBm']);
  });

  test('1. the hover tooltip shows the signed readings too', async () => {
    render(<WeathermapPanel {...baseProps(opticalMap('rx-green', 'rx-orange'))} />);
    await hover(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
    expect(screen.getByText(/^Usage - /).textContent).toBe('Usage - at Node A: -23  dBm, at Node B: -38.5  dBm');
  });

  // [A series, Z series, A color, Z color]
  const colorCases: Array<[string, string, string, string]> = [
    ['rx-green', 'rx-red', GREEN, RED],
    ['rx-orange', 'rx-positive', ORANGE, PURPLE],
    ['rx-zero', 'rx-green', PURPLE, GREEN],
  ];

  test.each(colorCases)('2. %s / %s take their absolute threshold colors', (a, z, colorA, colorZ) => {
    render(<WeathermapPanel {...baseProps(opticalMap(a, z))} />);
    expect(strokes()).toEqual([colorA, colorZ]);
  });

  test('2. arrow heads and gradient stops use the same signed colors', () => {
    const wm = opticalMap('rx-green', 'rx-red');
    const { unmount } = render(<WeathermapPanel {...baseProps(wm)} />);
    const arrows = Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polygon')).map((p) =>
      p.getAttribute('fill')
    );
    expect(arrows).toEqual([GREEN, RED]);
    unmount();

    wm.settings.link.gradientColor = true;
    const gradient = render(<WeathermapPanel {...baseProps(wm)} />).container;
    const stops = Array.from(gradient.querySelectorAll(`[id$="-grad-a-${wm.links[0].id}"] stop`)).map((s) =>
      s.getAttribute('stop-color')
    );
    expect(stops[0]).toBe(GREEN);
    expect(stops[stops.length - 1]).toBe(RED);
  });

  test('5. a real 0 dBm reading shows "0 dBm" with its threshold color', () => {
    const { container } = render(<WeathermapPanel {...baseProps(opticalMap('rx-zero', 'rx-green'))} />);
    expect(labels(container)[0]).toBe('0  dBm');
    expect(strokes()[0]).toBe(PURPLE);
  });

  test('5. a missing series shows n/a in the no-data color, not the 0 dBm color', () => {
    const wm = opticalMap('rx-missing', 'rx-green');
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    expect(labels(container)).toEqual(['n/a', '-23  dBm']);
    expect(strokes()).toEqual([noDataColor(wm), GREEN]);
  });

  test('5. an all-null series shows n/a in the no-data color, not "0 dBm"', () => {
    const wm = opticalMap('rx-null', 'rx-green');
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    expect(labels(container)).toEqual(['n/a', '-23  dBm']);
    expect(strokes()).toEqual([noDataColor(wm), GREEN]);
  });

  test('5. with percentage labels on, a side with no reading still reads n/a', () => {
    const wm = opticalMap('rx-missing', 'rx-green');
    wm.links[0].showThroughputPercentage = true;
    wm.links[0].sides.Z.bandwidth = 10;
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    expect(labels(container)).toEqual(['n/a', '-230.00%']);
  });

  test('a malformed saved scale does not break a signed map', () => {
    const wm = opticalMap('rx-green', 'rx-red');
    wm.scale = [null, { percent: -36, color: GREEN }, { color: RED }] as unknown as Threshold[];
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    expect(labels(container)).toEqual(['-23  dBm', '-45  dBm']);
    // -45 is below the only valid stop (-36): the plain link color.
    expect(strokes()).toEqual([GREEN, noDataColor(wm)]);
    expect(screen.getAllByTestId('scale-item').map((i) => i.textContent)).toEqual(['≥ -36']);
  });

  test.each(['avg', 'min', 'max', 'p95'] as const)('value display mode %s keeps the sign', (mode) => {
    const wm = opticalMap('rx-green', 'rx-red');
    wm.settings.link.valueMappingMode = mode;
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    // rx-green is [-50, -23]: every aggregate is negative and none is clamped.
    const expected = { avg: '-36.5  dBm', min: '-50  dBm', max: '-23  dBm', p95: '-23  dBm' }[mode];
    expect(labels(container)[0]).toBe(expected);
  });
});

// 4. The timeline slider resolves link values through a separate step-hold
// path (valueAtTime), which also clamped negatives and turned "no sample yet"
// into 0.
describe('signed link values while scrubbing the timeline (#461)', () => {
  const timelineProps = () => {
    const wm = opticalMap('rx-a', 'rx-z');
    wm.settings.link.timeline = { enabled: true };
    const props = baseProps(wm, [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', values: [1_200_000, 2_000_000] },
          { name: 'Value', values: [-38, -23], config: { displayNameFromDS: 'rx-a' } },
        ],
      }),
      toDataFrame({
        refId: 'B',
        fields: [
          { name: 'Time', values: [1_200_000, 2_000_000] },
          // No reading at the scrubbed time: history must show n/a, not 0 dBm.
          { name: 'Value', values: [null, -20], config: { displayNameFromDS: 'rx-z' } },
        ],
      }),
    ]);
    props.timeRange = {
      from: { valueOf: () => 1_000_000 },
      to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
    } as unknown as PanelProps<SimpleOptions>['timeRange'];
    return { wm, props };
  };

  const scrubBack = () => fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });

  test('4. live values, then the scrubbed history, keep their sign and colors', () => {
    const { wm, props } = timelineProps();
    const { container } = render(<WeathermapPanel {...props} />);
    expect(labels(container)).toEqual(['-23  dBm', '-20  dBm']);
    expect(strokes()).toEqual([GREEN, GREEN]);

    scrubBack();

    expect(labels(container)).toEqual(['-38  dBm', 'n/a']);
    expect(strokes()).toEqual([ORANGE, noDataColor(wm)]);
  });

  test('4. before the first sample there is no reading yet: n/a, not a later value', () => {
    const { wm, props } = timelineProps();
    const { container } = render(<WeathermapPanel {...props} />);

    // Home moves the slider to the start of the range (1,000,000), before
    // either series' first sample (1,200,000). The step-hold lookup used to
    // fall back to that later -38 dBm reading.
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });

    expect(labels(container)).toEqual(['n/a', 'n/a']);
    expect(strokes()).toEqual([noDataColor(wm), noDataColor(wm)]);
  });
});

// Backward compatibility: without the opt-in, nothing changes. These pin the
// pre-#461 rendering and pass on the old code as well (control cases).
describe('maps without signedValues render exactly as before (#461)', () => {
  const percentScale: Threshold[] = [
    { percent: 0, color: '#111111' },
    { percent: 50, color: '#222222' },
    { percent: 80, color: '#333333' },
  ];

  test('percent mode: labels and colors are unchanged for negative, missing and zero data', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.scale = percentScale;
    wm.links[0].sides.A.query = 'rx-red';
    wm.links[0].sides.A.bandwidth = 10;
    wm.links[0].sides.Z.query = 'rx-missing';
    wm.links[0].sides.Z.bandwidth = 10;
    expect(wm.settings.link.signedValues).toBeUndefined();
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    // Throughput semantics: a negative reading clamps to 0; a missing series
    // reads n/a but still colors as 0 % of bandwidth.
    expect(labels(container)).toEqual(['0  b/s', 'n/a']);
    expect(strokes()).toEqual(['#111111', '#111111']);
  });

  test('percent mode: positive utilization is colored as before', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.scale = percentScale;
    wm.links[0].sides.A.query = 'rx-positive';
    wm.links[0].sides.A.bandwidth = 5;
    wm.links[0].sides.Z.query = 'rx-null';
    wm.links[0].sides.Z.bandwidth = 5;
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    // 3 / 5 = 60 % -> the 50 % band; an all-null series still reads 0.
    expect(labels(container)).toEqual(['3  b/s', '0  b/s']);
    expect(strokes()).toEqual(['#222222', '#111111']);
  });

  test('Absolute Value mode without the opt-in still clamps negatives to 0', () => {
    const wm = opticalMap('rx-green', 'rx-missing', false);
    // Sorted, as the editor saves it: the pre-#461 lookup assumes that order.
    wm.scale = [...wm.scale].sort((a, b) => a.percent - b.percent);
    const { container } = render(<WeathermapPanel {...baseProps(wm)} />);
    expect(labels(container)).toEqual(['0  dBm', 'n/a']);
    expect(strokes()).toEqual([PURPLE, PURPLE]);
  });

  test('the legacy all_dashboards.json map renders as before', () => {
    // The oldest saved map in the repo (object-keyed scale, no version).
    const file = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', 'all_dashboards.json');
    const legacy = JSON.parse(fs.readFileSync(file, 'utf8')).panels[0].options.weathermap;
    const wm = handleVersionedStateUpdates(legacy, theme);
    expect(wm.settings.link.signedValues).toBeUndefined();
    const series = [
      toDataFrame({
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000] },
          { name: 'varied', type: FieldType.number, values: [-5] },
          { name: 'constant', type: FieldType.number, values: [700000] },
        ],
      }),
    ];
    const { container } = render(<WeathermapPanel {...baseProps(wm, series)} />);
    expect(labels(container)).toEqual(['0  b/s', '700  kb/s']);
    // 0 % is below the lowest band (10 %): the plain stroke color. 70 % -> the 50 % band.
    expect(strokes()).toEqual([noDataColor(wm), '#C4162A']);
  });
});

// #466: Grafana's built-in dBm unit applies SI prefixes, so a reading near
// 0 dBm (common on short optical links) read "-500 mdBm". Every place the
// panel formats a unit must show the plain number.
describe('dBm readings near 0 are never SI-scaled (#466)', () => {
  // One decimal place, as an optical map would set it. Without it Grafana's
  // automatic decimals show -0.5 as "-0.500", as it does for every unit.
  const nearZeroMap = (signed = true) => {
    const wm = opticalMap('rx-near-zero', 'rx-just-above', signed);
    wm.settings.link.linkDecimals = 1;
    return wm;
  };
  const nearZeroSeries = () => [
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'rx-near-zero', type: FieldType.number, values: [-3, -0.5] },
        { name: 'rx-just-above', type: FieldType.number, values: [-3, 0.3] },
      ],
    }),
  ];

  test('link labels read -0.5 dBm and 0.3 dBm, not mdBm', () => {
    const { container } = render(<WeathermapPanel {...baseProps(nearZeroMap(), nearZeroSeries())} />);
    expect(labels(container)).toEqual(['-0.5  dBm', '0.3  dBm']);
  });

  test('the link hover tooltip reads the plain numbers', async () => {
    render(<WeathermapPanel {...baseProps(nearZeroMap(), nearZeroSeries())} />);
    await hover(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
    expect(screen.getByText(/^Usage - /).textContent).toBe('Usage - at Node A: -0.5  dBm, at Node B: 0.3  dBm');
  });

  test('link and node tooltip extra metrics in dBm read the plain numbers', () => {
    // Extra metrics format with their own unit, independent of the link's
    // unit and of Signed Values, so a traffic map shows them the same way.
    const wm = nearZeroMap(false);
    wm.links[0].units = 'bps';
    wm.links[0].tooltipMetrics = [{ label: 'Rx power', queryA: 'rx-near-zero', queryZ: 'rx-just-above', units: 'dBm' }];
    wm.nodes[0].tooltipMetrics = [{ label: 'Laser Rx', query: 'rx-near-zero', units: 'dBm' }];
    render(<WeathermapPanel {...baseProps(wm, nearZeroSeries())} />);

    fireEvent.mouseMove(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
    const linkRow = screen.getByText(/Rx power/).textContent!;
    expect(linkRow).toContain('-0.5  dBm');
    expect(linkRow).toContain('0.3  dBm');
    expect(linkRow).not.toMatch(/mdBm|kdBm/);
    fireEvent.mouseLeave(screen.getAllByTestId('link')[0].firstChild!);

    fireEvent.mouseMove(screen.getByText(wm.nodes[0].label!).closest('g')!);
    const nodeTip = screen.getByTestId('weathermap-node-tooltip').textContent!;
    expect(nodeTip).toContain('-0.5  dBm');
    expect(nodeTip).not.toMatch(/mdBm|kdBm/);
  });
});
