import React from 'react';
import { FieldType, getDefaultRelativeTimeRange, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

// #722: a value in a link tooltip row, its number and its unit, never breaks
// across two lines. In a narrow tooltip the SD-WAN demo's Bandwidth row read
// "200.0" on one line and "Mb/s" on the next. Each value now sits in an
// element that keeps it whole (white-space: nowrap); the row may still wrap
// between its name and its values, and between the A and the Z side, which
// are outside that element.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'a-rx', type: FieldType.number, values: [100e6, 120e6] },
      { name: 'z-rx', type: FieldType.number, values: [300e6, 310e6] },
      { name: 'a-loss', type: FieldType.number, values: [0.5, 0.25] },
      { name: 'z-loss', type: FieldType.number, values: [1.5, 1.75] },
      { name: 'rtt', type: FieldType.number, values: [12, 14] },
      { name: 'a-pps', type: FieldType.number, values: [900, 950] },
      { name: 'z-pps', type: FieldType.number, values: [800, 850] },
    ],
  }),
];

const renderMap = () => {
  const wm: Weathermap = handleVersionedStateUpdates(getData(theme), theme);
  wm.nodes[0].label = 'Branch Office';
  wm.nodes[1].label = 'Data Center';
  const link = wm.links[0];
  link.units = 'bps';
  link.sides.A.query = 'a-rx';
  link.sides.Z.query = 'z-rx';
  link.sides.A.bandwidth = 200e6;
  link.sides.Z.bandwidth = 500e6;
  link.sides.A.secondaryQuery = 'a-pps';
  link.sides.Z.secondaryQuery = 'z-pps';
  link.secondaryLabel = 'Packets';
  link.tooltipMetrics = [
    { label: 'Loss', queryA: 'a-loss', queryZ: 'z-loss', units: 'percent' },
    { label: 'Latency', queryA: 'rtt', units: 'ms', scope: 'link' },
  ];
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

const hoverLink = async () => {
  await act(async () => {
    fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  });
  return screen.getByTestId('weathermap-link-tooltip');
};

// The tooltip's row that starts with `name`: a div with no div inside.
const row = (tip: HTMLElement, name: string) => {
  const found = Array.from(tip.querySelectorAll('div')).filter(
    (d) => d.querySelector('div') === null && (d.textContent ?? '').startsWith(name)
  );
  expect(found).toHaveLength(1);
  return found[0];
};

// The elements of a row that keep their text on one line, by their text.
const unbreakable = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>('*'))
    .filter((e) => getComputedStyle(e).whiteSpace === 'nowrap')
    .map((e) => e.textContent);

// The row's values: what follows each side's name, up to the next side.
const values = (text: string, sides: string[]) =>
  sides.map((side, k) => {
    const start = text.indexOf(`${side}: `) + side.length + 2;
    const end = k + 1 < sides.length ? text.indexOf(`, ${sides[k + 1]}: `) : text.length;
    return text.slice(start, end);
  });

const SIDES = ['at Branch Office', 'at Data Center'];

describe('link tooltip values stay on one line (#722)', () => {
  test.each(['Usage - ', 'Bandwidth - ', 'Throughput (%) - ', 'Packets - ', 'Loss - '])(
    'the %s row keeps each value, number and unit, in one unbreakable element',
    async (name) => {
      renderMap();
      const r = row(await hoverLink(), name);
      const text = r.textContent ?? '';
      const expected = values(text, SIDES);
      // every value is a number and a unit (or a percentage), never empty
      expected.forEach((v) => expect(v).toMatch(/\d/));
      expect(unbreakable(r)).toEqual(expected);
      // the row itself may still wrap: its name and the side names are not
      // held together
      expect(getComputedStyle(r).whiteSpace).not.toBe('nowrap');
    }
  );

  test('a whole-link metric keeps its value in one unbreakable element', async () => {
    renderMap();
    const r = row(await hoverLink(), 'Latency');
    expect(r.textContent).toMatch(/^Latency: \d/);
    expect(unbreakable(r)).toEqual([(r.textContent ?? '').slice('Latency: '.length)]);
  });

  test('the Bandwidth row reads 200 Mb/s as one unit', async () => {
    renderMap();
    const r = row(await hoverLink(), 'Bandwidth - ');
    expect(unbreakable(r)[0]).toMatch(/^200(\.0)?\s+Mb\/s$/);
  });
});
