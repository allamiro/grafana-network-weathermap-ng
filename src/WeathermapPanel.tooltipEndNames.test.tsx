import React from 'react';
import { FieldType, getDefaultRelativeTimeRange, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getConnectedLinkData, getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

// #596: on a link without direction labels, every row of the tooltip and the
// graph legend name each value after the end it was measured at, "at CORE-A".
// Before, one tooltip used "Inbound" and "Outbound" with three meanings: the
// hovered side, the editor's metric "Inbound Query" (A, now "A Side Query"),
// and the legend's "Outbound" (A). Each reading below is distinct, so a value
// under the wrong end shows.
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

const props = (wm: Weathermap, configure: (wm: Weathermap) => void) => {
  const map = handleVersionedStateUpdates(wm, theme);
  configure(map);
  const timeRange = getDefaultRelativeTimeRange();
  return {
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: map },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

// One link, CORE-A (A) to CORE-B (Z), no direction labels, a tooltip metric.
const renderMap = (configure: (wm: Weathermap) => void = () => {}) =>
  render(
    <WeathermapPanel
      {...props(getData(theme), (wm) => {
        wm.nodes[0].label = 'CORE-A';
        wm.nodes[1].label = 'CORE-B';
        const link = wm.links[0];
        link.units = 'bps';
        link.sides.A.query = 'a-rx';
        link.sides.Z.query = 'z-rx';
        link.sides.A.bandwidth = 1000;
        link.sides.Z.bandwidth = 2000;
        link.tooltipMetrics = [{ label: 'SNR', queryA: 'a-snr', queryZ: 'z-snr', units: 'none' }];
        configure(wm);
      })}
    />
  );

// Hover one half of a link: the half whose header arrow points the hovered
// way (→ for A, ← for Z). Awaited inside act() so the work the tooltip graph
// schedules after mounting lands before the assertions.
const hoverHalf = async (side: 'A' | 'Z', linkIndex = 0) => {
  const polylines = Array.from(screen.getAllByTestId('link')[linkIndex].querySelectorAll('polyline'));
  for (const p of side === 'A' ? polylines : [...polylines].reverse()) {
    await act(async () => {
      fireEvent.mouseMove(p, { clientX: 100, clientY: 150 });
    });
    if (screen.queryByTestId('weathermap-link-tooltip')?.textContent?.includes(side === 'A' ? '→' : '←')) {
      break;
    }
  }
  const tip = screen.getByTestId('weathermap-link-tooltip');
  expect(tip.textContent).toContain(side === 'A' ? '→' : '←');
  return tip;
};

// The tooltip's text rows ("Usage - …"), in document order. A row is a div
// with no div inside: its values sit in spans (#722).
const rows = (tip: HTMLElement) =>
  Array.from(tip.querySelectorAll('div'))
    .map((d) => (d.querySelector('div') === null ? (d.textContent ?? '') : ''))
    .filter((t) => / - /.test(t));

// The graph legend's two labels, in document order. They are the only leaf
// elements whose whole text is a side name; the rows carry a value after it.
const legend = (tip: HTMLElement, names: RegExp) =>
  within(tip)
    .getAllByText(names)
    .map((el) => el.textContent);

const ROWS = [
  'Usage - at CORE-A: 100  b/s, at CORE-B: 300  b/s',
  'Bandwidth - at CORE-A: 1  kb/s, at CORE-B: 2  kb/s',
  'Throughput (%) - at CORE-A: 10.00%, at CORE-B: 15.00%',
  'SNR - at CORE-A: 21, at CORE-B: 34',
];

describe('without direction labels, the tooltip names the end each value was measured at (#596)', () => {
  test.each(['A', 'Z'] as const)('hovering the %s half: every row names both ends', async (side) => {
    renderMap();
    const tip = await hoverHalf(side);
    expect(rows(tip)).toEqual(ROWS);
  });

  test.each(['A', 'Z'] as const)('hovering the %s half: the graph legend names both ends, A first', async (side) => {
    renderMap();
    const tip = await hoverHalf(side);
    expect(legend(tip, /^at CORE-[AB]$/)).toEqual(['at CORE-A', 'at CORE-B']);
  });

  // The rule, across the shapes a tooltip can take: no generic direction word
  // anywhere, whichever half is hovered and whichever rows are present.
  test.each([
    ['both halves of a plain link', () => {}],
    [
      'a metric with only an A query',
      (wm: Weathermap) => (wm.links[0].tooltipMetrics = [{ label: 'SNR', queryA: 'a-snr' }]),
    ],
    [
      'a metric with only a Z query',
      (wm: Weathermap) => (wm.links[0].tooltipMetrics = [{ label: 'SNR', queryZ: 'z-snr' }]),
    ],
    ['no bandwidth', (wm: Weathermap) => (wm.links[0].sides.A.bandwidth = wm.links[0].sides.Z.bandwidth = 0)],
    ['signed values', (wm: Weathermap) => (wm.settings.link.signedValues = true)],
  ])('no "Inbound" or "Outbound" in the tooltip: %s', async (_name, configure) => {
    for (const side of ['A', 'Z'] as const) {
      const { unmount } = renderMap(configure);
      const tip = await hoverHalf(side);
      expect(tip.textContent).not.toMatch(/inbound|outbound/i);
      expect(tip.textContent).toContain('at CORE-A');
      unmount();
    }
  });

  test('a metric with one query names only that end', async () => {
    renderMap((wm) => (wm.links[0].tooltipMetrics = [{ label: 'SNR', queryZ: 'z-snr', units: 'none' }]));
    expect(rows(await hoverHalf('A'))).toContain('SNR - at CORE-B: 34');
  });

  test('a side with a direction label keeps it; the other side names its end', async () => {
    renderMap((wm) => (wm.links[0].sides.A.directionLabel = 'To WAN'));
    const tip = await hoverHalf('Z');
    expect(rows(tip)).toEqual(ROWS.map((r) => r.replace('at CORE-A', 'To WAN')));
    expect(legend(tip, /^(To WAN|at CORE-B)$/)).toEqual(['To WAN', 'at CORE-B']);
  });

  // Control: links with direction labels read exactly as before.
  test('a link with both direction labels is unchanged', async () => {
    renderMap((wm) => {
      wm.links[0].sides.A.directionLabel = 'TX';
      wm.links[0].sides.Z.directionLabel = 'RX';
    });
    const tip = await hoverHalf('A');
    expect(rows(tip)[0]).toBe('Usage - TX: 100  b/s, RX: 300  b/s');
    expect(rows(tip)[3]).toBe('SNR - TX: 21, RX: 34');
    expect(legend(tip, /^(TX|RX)$/)).toEqual(['TX', 'RX']);
  });

  test('a node without a label: its side reads "A side" or "Z side"', async () => {
    renderMap((wm) => {
      wm.nodes[0].label = '';
      wm.nodes[1].label = '   ';
    });
    const tip = await hoverHalf('A');
    expect(rows(tip)[0]).toBe('Usage - A side: 100  b/s, Z side: 300  b/s');
    expect(legend(tip, /^[AZ] side$/)).toEqual(['A side', 'Z side']);
  });

  // A label of spaces only says nothing, so the side is named after its end,
  // as an empty label is.
  test('a direction label of spaces only names the end instead', async () => {
    renderMap((wm) => {
      wm.links[0].sides.A.directionLabel = '   ';
      wm.links[0].sides.Z.directionLabel = '\t';
    });
    const tip = await hoverHalf('A');
    expect(rows(tip)).toEqual(ROWS);
    expect(legend(tip, /^at CORE-[AB]$/)).toEqual(['at CORE-A', 'at CORE-B']);
  });

  // A node label can span lines on the map; in a row it reads as one line.
  test("a node label's line breaks and runs of spaces read as single spaces", async () => {
    renderMap((wm) => {
      wm.nodes[0].label = 'CORE-A\neast';
      wm.nodes[1].label = '  CORE-B   west ';
    });
    const tip = await hoverHalf('A');
    expect(rows(tip)[0]).toBe('Usage - at CORE-A east: 100  b/s, at CORE-B west: 300  b/s');
    expect(legend(tip, /^at CORE-[AB] (east|west)$/)).toEqual(['at CORE-A east', 'at CORE-B west']);
  });

  // A link through a VIA is two links joined at a hidden connection node. The
  // tooltip of either half reads the A data from the first link and the Z
  // data from the last, so the ends are the real nodes, never the VIA's C0.
  test.each([0, 1])('a link through a VIA: hovering segment %i names the real ends', async (segment) => {
    render(
      <WeathermapPanel
        {...props(getConnectedLinkData(theme), (wm) => {
          wm.nodes[0].label = 'CORE-A';
          wm.nodes[1].label = 'CORE-B';
          wm.links.forEach((l) => (l.units = 'bps'));
          wm.links[0].sides.A.query = 'a-rx';
          wm.links[1].sides.Z.query = 'z-rx';
        })}
      />
    );
    const tip = await hoverHalf('A', segment);
    expect(rows(tip)[0]).toBe('Usage - at CORE-A: 100  b/s, at CORE-B: 300  b/s');
    expect(tip.textContent).not.toContain('at C0');
  });
});

// A link keeps a copy of each end node (link.nodes), and maps saved since
// v1.5.14 can hold a renamed node's old label there. The tooltip names the
// ends by the nodes themselves: this pins that it never reads the copies.
test('after a rename, the header and every row use the new label, not the link’s copy of the node', async () => {
  renderMap((wm) => {
    wm.links[0].nodes = [
      { ...wm.nodes[0], label: 'OLD-A' },
      { ...wm.nodes[1], label: 'OLD-B' },
    ];
  });
  const tip = await hoverHalf('A');
  expect(tip.textContent).toContain('CORE-A → CORE-B');
  expect(rows(tip)).toEqual(ROWS);
  expect(tip.textContent).not.toMatch(/OLD-/);
});
