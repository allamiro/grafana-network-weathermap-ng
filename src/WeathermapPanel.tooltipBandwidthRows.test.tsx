import React from 'react';
import fs from 'fs';
import path from 'path';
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
      { name: 'out', type: FieldType.number, values: [100, 250] },
      { name: 'in', type: FieldType.number, values: [100, 500] },
      { name: 'cap', type: FieldType.number, values: [1000, 1000] },
      { name: 'rx-a', type: FieldType.number, values: [-20, -23] },
      { name: 'rx-z', type: FieldType.number, values: [-20, -21.5] },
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

// Hover the A half of the first link and return the tooltip's text lines.
const tooltipLines = () => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].querySelector('polyline')!, { clientX: 100, clientY: 150 });
  const tip = screen.getByTestId('weathermap-link-tooltip');
  return Array.from(tip.children)
    .map((c) => c.textContent ?? '')
    .filter((t) => t !== '');
};

const throughputMap = (configure: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].units = 'bps';
  wm.links[0].sides.A.query = 'out';
  wm.links[0].sides.Z.query = 'in';
  configure(wm);
  return wm;
};

const signedMap = (bandwidth = 0) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.signedValues = true;
  wm.settings.colorScaleMode = 'value';
  wm.links[0].units = 'dBm';
  wm.links[0].sides.A.query = 'rx-a';
  wm.links[0].sides.Z.query = 'rx-z';
  wm.links[0].sides.A.bandwidth = bandwidth;
  wm.links[0].sides.Z.bandwidth = bandwidth;
  return wm;
};

describe('link tooltip Bandwidth and Throughput rows', () => {
  test('a signed dBm link with no bandwidth shows no Bandwidth or Throughput row', () => {
    renderMap(signedMap());
    const lines = tooltipLines();
    expect(lines).toContain('Usage - at Node A: -23  dBm, at Node B: -21.5  dBm');
    expect(lines.some((l) => l.startsWith('Bandwidth'))).toBe(false);
    expect(lines.some((l) => l.startsWith('Throughput'))).toBe(false);
    expect(lines.join('\n')).not.toContain('n/a%');
  });

  test('a throughput link with no bandwidth on either side shows no Bandwidth or Throughput row', () => {
    renderMap(throughputMap(() => undefined));
    const lines = tooltipLines();
    expect(lines).toContain('Usage - at Node A: 250  b/s, at Node B: 500  b/s');
    expect(lines.some((l) => l.startsWith('Bandwidth'))).toBe(false);
    expect(lines.some((l) => l.startsWith('Throughput'))).toBe(false);
  });

  test('a throughput link with a bandwidth keeps both rows exactly', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.bandwidth = 1000;
        wm.links[0].sides.Z.bandwidth = 1000;
      })
    );
    expect(tooltipLines().slice(1, 4)).toEqual([
      'Usage - at Node A: 250  b/s, at Node B: 500  b/s',
      'Bandwidth - at Node A: 1  kb/s, at Node B: 1  kb/s',
      'Throughput (%) - at Node A: 25.00%, at Node B: 50.00%',
    ]);
  });

  test('a bandwidth on one side lists only that side in capacity rows', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.bandwidth = 1000;
      })
    );
    const lines = tooltipLines();
    expect(lines).toContain('Bandwidth - at Node A: 1  kb/s');
    expect(lines).toContain('Throughput (%) - at Node A: 25.00%');
  });

  test('hovering either half names the Z side capacity after its end', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.Z.bandwidth = 1000;
      })
    );
    const lines = tooltipLines();
    expect(lines).toContain('Bandwidth - at Node B: 1  kb/s');
    expect(lines).toContain('Throughput (%) - at Node B: 50.00%');
    fireEvent.mouseMove(screen.getByTestId('link').querySelectorAll('polyline')[1]);
    expect(screen.getByTestId('weathermap-link-tooltip').textContent).toContain('Bandwidth - at Node B: 1  kb/s');
    expect(screen.getByTestId('weathermap-link-tooltip').textContent).not.toContain('n/a%');
  });

  test('a configured bandwidth query returning zero still has no capacity', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.bandwidthQuery = 'missing';
      })
    );
    const lines = tooltipLines();
    expect(lines.some((l) => l.startsWith('Bandwidth'))).toBe(false);
    expect(lines.some((l) => l.startsWith('Throughput'))).toBe(false);
  });

  test('a bandwidth query keeps both rows', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.bandwidthQuery = 'cap';
        wm.links[0].sides.Z.bandwidthQuery = 'cap';
      })
    );
    const lines = tooltipLines();
    expect(lines).toContain('Bandwidth - at Node A: 1  kb/s, at Node B: 1  kb/s');
    expect(lines).toContain('Throughput (%) - at Node A: 25.00%, at Node B: 50.00%');
  });

  test('a signed link never shows capacity rows even with saved bandwidth', () => {
    renderMap(signedMap(10));
    const lines = tooltipLines();
    expect(lines.some((l) => l.startsWith('Bandwidth - '))).toBe(false);
    expect(lines.some((l) => l.startsWith('Throughput (%) - '))).toBe(false);
  });

  // The signed-value demo dashboards (the first two showed the problem): every
  // link side has bandwidth 0 and no bandwidth query, so none of their
  // tooltips has the rows.
  const signedDemos = ['wm-dwdm-ring.json', 'wm-optical-levels.json', 'wm-sfp-dom.json', 'wm-wireless-backhaul.json'];
  test.each(signedDemos)('%s: no link has a bandwidth', (file) => {
    const dash = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', file), 'utf8')
    );
    const maps = dash.panels.map((p: any) => p.options?.weathermap).filter(Boolean);
    expect(maps.length).toBeGreaterThan(0);
    for (const wm of maps) {
      expect(wm.settings.link.signedValues).toBe(true);
      for (const link of wm.links) {
        for (const side of ['A', 'Z']) {
          expect(link.sides[side].bandwidth > 0 || Boolean(link.sides[side].bandwidthQuery)).toBe(false);
        }
      }
    }
  });
});

// UX review: rough tooltip microcopy. The header used an ASCII arrow
// ("Node A ---> Node B"), a side with a bandwidth but no reading showed
// "n/a%", and an empty "Click to see more." row padded every tooltip of a
// link without a drill-down link.
describe('link tooltip copy', () => {
  const tooltip = () => screen.getByTestId('weathermap-link-tooltip');

  test('the header names the direction with an arrow', () => {
    renderMap(throughputMap(() => undefined));
    expect(tooltipLines()[0]).toBe('Node A → Node B');
    fireEvent.mouseMove(screen.getByTestId('link').querySelectorAll('polyline')[1]);
    expect(Array.from(tooltip().children)[0].textContent).toBe('Node A ← Node B');
    expect(tooltip().textContent).not.toMatch(/--->|<---/);
  });

  test('a side with a bandwidth but no reading shows n/a, not n/a%', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.query = 'missing';
        wm.links[0].sides.A.bandwidth = 1000;
        wm.links[0].sides.Z.bandwidth = 1000;
      })
    );
    expect(tooltipLines()).toContain('Throughput (%) - at Node A: n/a, at Node B: 50.00%');
    expect(tooltip().textContent).not.toContain('n/a%');
  });

  test('without a drill-down link there is no Click to see more row, empty or not', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.dashboardLink = '';
        wm.links[0].sides.Z.dashboardLink = '';
      })
    );
    tooltipLines();
    expect(tooltip().textContent).not.toContain('Click to see more');
    const emptyRows = Array.from(tooltip().children).filter((c) => c.textContent === '' && c.children.length === 0);
    expect(emptyRows).toEqual([]);
  });

  test('with a drill-down link the row says Click to see more (control)', () => {
    renderMap(
      throughputMap((wm) => {
        wm.links[0].sides.A.dashboardLink = 'https://example.com/d/abc';
      })
    );
    expect(tooltipLines()).toContain('Click to see more.');
  });
});
