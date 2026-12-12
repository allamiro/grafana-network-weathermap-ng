// A limit that isn't bandwidth (#557). A link colored by a count against a
// limit (a BGP session's prefixes against its max-prefix limits) has to put
// the limit in Bandwidth, so its tooltip called the limit "Bandwidth" and the
// share "Throughput (%)". A link's Capacity Label now names the row, and the
// share reads "Used (%)". Without one the rows read exactly as before.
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
      { name: 'advertised', type: FieldType.number, values: [1000, 1200] },
      { name: 'received', type: FieldType.number, values: [100000, 112000] },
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

// A route-server session: prefixes each way against the two limits.
const session = (configure: (wm: Weathermap) => void = () => undefined) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.linkDecimals = 1;
  const l = wm.links[0];
  l.units = 'short';
  l.sides.A = { ...l.sides.A, query: 'advertised', bandwidth: 5000, directionLabel: 'advertised' };
  l.sides.Z = { ...l.sides.Z, query: 'received', bandwidth: 200000, directionLabel: 'received' };
  configure(wm);
  return wm;
};

const lines = () => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  return Array.from(screen.getByTestId('weathermap-link-tooltip').children)
    .map((c) => c.textContent ?? '')
    .filter((t) => t !== '');
};

describe("a name for a link's capacity (#557)", () => {
  test('without a Capacity Label the rows read Bandwidth and Throughput (%), as before', () => {
    renderMap(session());
    expect(lines().slice(1, 4)).toEqual([
      'Usage - advertised: 1.2  K, received: 112.0  K',
      'Bandwidth - advertised: 5.0  K, received: 200.0  K',
      'Throughput (%) - advertised: 24.0%, received: 56.0%',
    ]);
  });

  test('a Capacity Label names the capacity row, and the share reads Used (%)', () => {
    renderMap(
      session((wm) => {
        wm.links[0].capacityLabel = 'Max-prefix limit';
      })
    );
    const rows = lines();
    expect(rows.slice(1, 4)).toEqual([
      'Usage - advertised: 1.2  K, received: 112.0  K',
      'Max-prefix limit - advertised: 5.0  K, received: 200.0  K',
      'Used (%) - advertised: 24.0%, received: 56.0%',
    ]);
    expect(rows.join('\n')).not.toMatch(/Bandwidth|Throughput/);
  });

  test('a blank or non-string Capacity Label (hand-edited JSON) keeps the old wording', () => {
    for (const bad of ['  ', 7]) {
      const { unmount } = renderMap(
        session((wm) => {
          (wm.links[0] as unknown as { capacityLabel: unknown }).capacityLabel = bad;
        })
      );
      expect(lines()).toContain('Bandwidth - advertised: 5.0  K, received: 200.0  K');
      expect(lines()).toContain('Throughput (%) - advertised: 24.0%, received: 56.0%');
      unmount();
    }
  });

  test('template variables in the Capacity Label are resolved', () => {
    renderMap(
      session((wm) => {
        wm.links[0].capacityLabel = '$limit';
      }),
      (s) => s.replace('$limit', 'Max-prefix limit')
    );
    expect(lines()).toContain('Max-prefix limit - advertised: 5.0  K, received: 200.0  K');
  });

  test('the color still follows the share of the capacity', () => {
    const { container } = renderMap(session());
    const before = Array.from(container.querySelectorAll('[data-testid="link"] polyline')).map((p) =>
      p.getAttribute('stroke')
    );
    const { container: named } = renderMap(
      session((wm) => {
        wm.links[0].capacityLabel = 'Max-prefix limit';
      })
    );
    const after = Array.from(named.querySelectorAll('[data-testid="link"] polyline')).map((p) =>
      p.getAttribute('stroke')
    );
    expect(after).toEqual(before);
    expect(before.length).toBeGreaterThan(0);
  });
});
