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

// #571: every row of a link tooltip lists the two ends in the same order, A
// then Z, whichever half of the link is hovered, and each value stays under its
// own end's label. Each reading below is distinct, so a value under the wrong
// label shows.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'a-rx', type: FieldType.number, values: [100, 100] },
      { name: 'z-rx', type: FieldType.number, values: [300, 300] },
      { name: 'a-snr', type: FieldType.number, values: [21, 21] },
      { name: 'z-snr', type: FieldType.number, values: [34, 34] },
    ],
  }),
];

const renderMap = (configure: (wm: Weathermap) => void = () => {}) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.units = 'bps';
  link.sides.A.query = 'a-rx';
  link.sides.Z.query = 'z-rx';
  link.sides.A.bandwidth = 1000;
  link.sides.Z.bandwidth = 2000;
  link.sides.A.directionLabel = 'at SITE-B';
  link.sides.Z.directionLabel = 'at TOWER-1';
  link.tooltipMetrics = [{ label: 'SNR', queryA: 'a-snr', queryZ: 'z-snr', units: 'none' }];
  configure(wm);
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

// Hover one half of the first link: the half whose handler reports that side.
// Returns the tooltip's text rows and its legend labels, in document order.
const hover = (side: 'A' | 'Z') => {
  const polylines = Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
  for (const p of side === 'A' ? polylines : [...polylines].reverse()) {
    fireEvent.mouseMove(p, { clientX: 100, clientY: 150 });
    const tip = screen.queryByTestId('weathermap-link-tooltip');
    if (tip && tip.textContent?.includes(side === 'A' ? '→' : '←')) {
      break;
    }
  }
  const tip = screen.getByTestId('weathermap-link-tooltip');
  expect(tip.textContent).toContain(side === 'A' ? '→' : '←');
  // A row is a div with no div inside: its values sit in spans (#722).
  const rows = Array.from(tip.querySelectorAll('div'))
    .map((d) => (d.querySelector('div') === null ? (d.textContent ?? '') : ''))
    .filter((t) => / - /.test(t));
  return rows;
};

const ROWS = [
  'Usage - at SITE-B: 100  b/s, at TOWER-1: 300  b/s',
  'Bandwidth - at SITE-B: 1  kb/s, at TOWER-1: 2  kb/s',
  'Throughput (%) - at SITE-B: 10.00%, at TOWER-1: 15.00%',
  'SNR - at SITE-B: 21, at TOWER-1: 34',
];

describe('link tooltip rows list the two ends in one order (#571)', () => {
  test.each(['A', 'Z'] as const)(
    'hovering the %s half: every row lists A then Z, each value under its label',
    (side) => {
      renderMap();
      expect(hover(side)).toEqual(ROWS);
    }
  );

  test('without direction labels each side is named after its end, A first (#596)', () => {
    renderMap((wm) => {
      wm.links[0].sides.A.directionLabel = '';
      wm.links[0].sides.Z.directionLabel = '';
    });
    expect(hover('A')[0]).toBe('Usage - at Node A: 100  b/s, at Node B: 300  b/s');
    expect(hover('Z')[0]).toBe('Usage - at Node A: 100  b/s, at Node B: 300  b/s');
  });

  test('the graph legend lists A then Z too', () => {
    renderMap();
    hover('Z');
    const tip = screen.getByTestId('weathermap-link-tooltip');
    const text = tip.textContent ?? '';
    // The legend is the last thing in the tooltip.
    const legend = text.slice(text.lastIndexOf('34') + 2);
    expect(legend.indexOf('at SITE-B')).toBeGreaterThanOrEqual(0);
    expect(legend.indexOf('at SITE-B')).toBeLessThan(legend.indexOf('at TOWER-1'));
  });
});
