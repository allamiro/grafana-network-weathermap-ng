// Status Mappings on a link's Status Query (#557): a third state, degraded,
// between up and down. A bundle running on 3 of 4 members, or a path that is
// up but out of SLA, maps to degraded: the line keeps its utilization color,
// values and traffic, and gets an outline in the degraded color, with no
// dash, no ✕ badges and no DOWN labels.
//
// What must not change: a link without mappings reads as it always has (any
// value under 1 is DOWN), and a status with no reading follows Missing Data
// Shows As (#568) whether or not the link has mappings.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { LinkStatusMapping, LinkType, MissingDataMode, SimpleOptions, Threshold, Weathermap } from './types';
import { DEFAULT_SCALE } from './forms/newItemDefaults';
import { colorDistance, DEGRADED_COLOR, MIN_LINE_DISTANCE, readableOn } from './linkStatus';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// A hovered link's tooltip draws its graph; its hover plugin updates after
// the render, outside act(). Nothing here reads it.
jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// Live values are the last sample: traffic 50 of 100 on both sides, and one
// status series per reading under test.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic', type: FieldType.number, values: [40, 50] },
      { name: 'traffic-70', type: FieldType.number, values: [70, 70] },
      { name: 'traffic-10', type: FieldType.number, values: [10, 10] },
      { name: 'status-1', type: FieldType.number, values: [0, 1] },
      { name: 'status-0.75', type: FieldType.number, values: [1, 0.75] },
      { name: 'status-0.2', type: FieldType.number, values: [1, 0.2] },
      { name: 'status-0', type: FieldType.number, values: [1, 0] },
      { name: 'status-null', type: FieldType.number, values: [null, null] },
    ],
  }),
  // A status series with no samples at all.
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [] },
      { name: 'status-empty', type: FieldType.number, values: [] },
    ],
  }),
];

const THREE_STATES: LinkStatusMapping[] = [
  { value: 0, state: 'down' },
  { value: 0.5, state: 'degraded' },
  { value: 1, state: 'up' },
];

type Setup = {
  status: string;
  mappings?: unknown;
  degradedColor?: string;
  animation?: boolean;
  missingData?: MissingDataMode;
  legend?: boolean;
  traffic?: string;
  // Z's query, when it differs from A's.
  trafficZ?: string;
  scale?: Threshold[];
  background?: string;
  // A link type (#268), for its marker.
  type?: LinkType;
  // Where node B is, to make the link shorter.
  zx?: number;
};

const mapWith = ({
  status,
  mappings,
  degradedColor,
  animation,
  missingData,
  legend,
  traffic = 'traffic',
  trafficZ,
  scale,
  background,
  type,
  zx,
}: Setup): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.id = 'status-mapping-link';
  link.sides.A = { ...link.sides.A, query: traffic, bandwidth: 100 };
  link.sides.Z = { ...link.sides.Z, query: trafficZ ?? traffic, bandwidth: 100 };
  if (scale) {
    wm.scale = scale;
  }
  if (background) {
    wm.settings.panel.backgroundColor = background;
  }
  link.statusQuery = status;
  if (type) {
    link.type = type;
  }
  if (zx !== undefined) {
    wm.nodes[1].position = [zx, wm.nodes[1].position[1]];
  }
  if (mappings !== undefined) {
    link.statusMappings = mappings as LinkStatusMapping[];
  }
  if (degradedColor) {
    link.statusDegradedColor = degradedColor;
  }
  wm.settings.animation = { enabled: animation ?? false };
  if (missingData) {
    wm.settings.missingData = missingData;
  }
  if (legend) {
    wm.settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items: [] };
  }
  return wm;
};

const props = (wm: Weathermap) =>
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

const renderMap = (setup: Setup) => render(<WeathermapPanel {...props(mapWith(setup))} />);

// The link's two drawn halves: the polylines with a hover handler, not the
// outline's.
const halves = () =>
  Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline')).filter(
    (p) => !p.closest('[data-testid="link-degraded-outline"]')
  );
const outline = () => screen.queryByTestId('link-degraded-outline');
const linkName = () =>
  document.querySelector('[data-a11y-target="link:status-mapping-link"]')?.getAttribute('aria-label') ?? '';

const hoverStatusRow = () => {
  fireEvent.mouseMove(halves()[0], { clientX: 100, clientY: 150 });
  return screen.queryByTestId('weathermap-tooltip-link-status')?.textContent ?? null;
};

const expectDown = () => {
  halves().forEach((half) => expect(half).toHaveAttribute('stroke-dasharray', '8 4'));
  expect(screen.getAllByText('DOWN')).toHaveLength(2);
  expect(outline()).toBeNull();
};

describe('a link without Status Mappings reads as before', () => {
  test.each(['status-0.75', 'status-0.2', 'status-0'])('%s is DOWN: any value under 1', (status) => {
    renderMap({ status });
    expectDown();
    expect(hoverStatusRow()).toBeNull();
  });

  test('1 is up, with no status row and no outline', () => {
    renderMap({ status: 'status-1' });
    halves().forEach((half) => expect(half).not.toHaveAttribute('stroke-dasharray'));
    expect(screen.queryByText('DOWN')).toBeNull();
    expect(outline()).toBeNull();
    expect(hoverStatusRow()).toBeNull();
  });

  test('an empty mapping list is no mappings', () => {
    renderMap({ status: 'status-0.75', mappings: [] });
    expectDown();
    expect(hoverStatusRow()).toBeNull();
  });
});

describe('a degraded link', () => {
  test('keeps its color and values, has an amber outline and no dash, DOWN or ✕', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES });

    halves().forEach((half) => {
      expect(half).not.toHaveAttribute('stroke-dasharray');
      expect(half.getAttribute('stroke')).not.toBe('#d32f2f');
    });
    expect(screen.queryByText('DOWN')).toBeNull();
    expect(screen.getAllByText('50 b/s')).toHaveLength(2);
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);

    // The outline: a band in the degraded color (made to read on the test
    // map's white background), then a gap in the map's background, both
    // wider than the line, drawn under it.
    const [band, gap] = Array.from(outline()!.querySelectorAll('polyline'));
    const lineWidth = Number(halves()[0].getAttribute('stroke-width'));
    expect(band).toHaveAttribute('stroke', readableOn(DEGRADED_COLOR, theme.colors.background.primary));
    expect(Number(band.getAttribute('stroke-width'))).toBe(lineWidth + 6);
    expect(Number(gap.getAttribute('stroke-width'))).toBe(lineWidth + 2);
    expect(gap.getAttribute('stroke')).not.toBe(band.getAttribute('stroke'));
    expect(outline()!.compareDocumentPosition(halves()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('has three ! badges, where a down link has its ✕ badges', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES });
    const badges = screen.getAllByTestId('link-degraded-marker');
    expect(badges).toHaveLength(3);
    badges.forEach((b) => expect(b).toHaveTextContent(/^!$/));
  });

  test('has its ! badges and no ✕ badges with traffic animation on', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES, animation: true });
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
    expect(screen.getAllByTestId('link-degraded-marker')).toHaveLength(3);
    expect(outline()).not.toBeNull();
  });

  test('its ! badges keep clear of the value labels, as ✕ badges do (downMarkerSpots)', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES });
    const pills = screen.getAllByTestId('link-value-label').map((g) => {
      const [, tx, ty] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute('transform')!)!.map(Number);
      const r = g.querySelector('rect')!;
      const x = tx + Number(r.getAttribute('x'));
      const y = ty + Number(r.getAttribute('y'));
      return { x1: x, y1: y, x2: x + Number(r.getAttribute('width')), y2: y + Number(r.getAttribute('height')) };
    });
    const badges = screen.getAllByTestId('link-degraded-marker').map((b) => {
      const c = b.querySelector('circle')!;
      const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => Number(c.getAttribute(a)));
      return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
    });
    expect(badges).toHaveLength(3);
    for (const b of badges) {
      for (const p of pills) {
        expect(b.x1 >= p.x2 || b.x2 <= p.x1 || b.y1 >= p.y2 || b.y2 <= p.y1).toBe(true);
      }
    }
  });

  test('a typed link’s marker keeps clear of the ! badges, as of ✕ badges (#268)', () => {
    const box = (c: Element) => {
      const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => Number(c.getAttribute(a)));
      return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
    };
    // Shorter and shorter links: the marker takes a spot clear of the
    // badges, or goes without; it never sits on one.
    let drawn = 0;
    for (const zx of [400, 340, 320, 300]) {
      const { unmount } = renderMap({ status: 'status-0.75', mappings: THREE_STATES, type: 'fiber', zx });
      const markers = Array.from(document.querySelectorAll('[data-testid="link-type-marker"] circle')).map(box);
      const badges = screen.getAllByTestId('link-degraded-marker').map((b) => box(b.querySelector('circle')!));
      drawn += markers.length;
      for (const m of markers) {
        for (const b of badges) {
          expect(m.x1 >= b.x2 || m.x2 <= b.x1 || m.y1 >= b.y2 || m.y2 <= b.y1).toBe(true);
        }
      }
      unmount();
    }
    expect(drawn).toBeGreaterThan(0);
  });

  test('an up link with the same mappings has no ! badges', () => {
    renderMap({ status: 'status-1', mappings: THREE_STATES });
    expect(screen.queryAllByTestId('link-degraded-marker')).toHaveLength(0);
  });

  test('the outline takes the link’s Degraded Color', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES, degradedColor: '#00AAFF' });
    expect(outline()!.querySelector('polyline')).toHaveAttribute(
      'stroke',
      readableOn('#00AAFF', theme.colors.background.primary)
    );
    expect(readableOn('#00AAFF', '#181b1f')).toBe('#00AAFF');
  });

  test('says so in the tooltip and the accessible name', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES });
    expect(linkName()).toMatch(/, degraded, /);
    expect(hoverStatusRow()).toBe('Status: Degraded (0.75)');
  });
});

// At 60-80 % on the default scale the line is the scale's orange, the default
// Degraded Color's own: the outline must still differ from the line, and the
// ! badges say degraded without color. On a dark map (the dark theme's
// background) and a light one (the light theme's).
describe.each([
  ['dark', '#181b1f'],
  ['light', '#ffffff'],
])('a degraded link at 70 %% on the default scale, %s map', (_mode, background) => {
  const at70 = (status: string) =>
    renderMap({ status, mappings: THREE_STATES, traffic: 'traffic-70', scale: DEFAULT_SCALE, background });

  test('is told apart from the same link up: outline in a color far from the line, and ! badges', () => {
    const { unmount } = at70('status-1');
    const upStroke = halves()[0].getAttribute('stroke');
    expect(upStroke).toBe('#FF9830');
    expect(outline()).toBeNull();
    expect(screen.queryAllByTestId('link-degraded-marker')).toHaveLength(0);
    unmount();

    at70('status-0.75');
    // The line itself is drawn exactly as when up.
    expect(halves()[0].getAttribute('stroke')).toBe(upStroke);
    const band = outline()!.querySelector('polyline')!.getAttribute('stroke')!;
    expect(colorDistance(band, upStroke!)).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
    expect(screen.getAllByTestId('link-degraded-marker')).toHaveLength(3);
  });

  test('the outline is checked against both halves: a green A half and a 70 % orange Z half', () => {
    renderMap({
      status: 'status-0.75',
      mappings: THREE_STATES,
      traffic: 'traffic-10',
      trafficZ: 'traffic-70',
      scale: DEFAULT_SCALE,
      background,
    });
    const [a, z] = halves().map((h) => h.getAttribute('stroke')!);
    expect(a).toBe('#73BF69');
    expect(z).toBe('#FF9830');
    const band = outline()!.querySelector('polyline')!.getAttribute('stroke')!;
    expect(colorDistance(band, a)).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
    expect(colorDistance(band, z)).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
  });
});

describe('the other states of a link with mappings', () => {
  test('a reading at the down threshold is DOWN, with a status row', () => {
    renderMap({ status: 'status-0', mappings: THREE_STATES });
    expectDown();
    expect(linkName()).toMatch(/, DOWN/);
    expect(hoverStatusRow()).toBe('Status: Down (0)');
  });

  test('a reading below every threshold is DOWN', () => {
    renderMap({
      status: 'status-0.2',
      mappings: [
        { value: 0.5, state: 'degraded' },
        { value: 1, state: 'up' },
      ],
    });
    expectDown();
    expect(hoverStatusRow()).toBe('Status: Down (0.2)');
  });

  test('a reading at the up threshold is up', () => {
    renderMap({ status: 'status-1', mappings: THREE_STATES });
    halves().forEach((half) => expect(half).not.toHaveAttribute('stroke-dasharray'));
    expect(outline()).toBeNull();
    expect(linkName()).not.toMatch(/degraded|DOWN/);
    expect(hoverStatusRow()).toBe('Status: Up (1)');
  });

  test('mappings apply in threshold order, whatever order they are saved in, and bad entries are skipped', () => {
    renderMap({
      status: 'status-0.75',
      mappings: [{ value: 1, state: 'up' }, null, { value: 'x', state: 'down' }, { value: 0.5, state: 'degraded' }],
    });
    expect(outline()).not.toBeNull();
    expect(hoverStatusRow()).toBe('Status: Degraded (0.75)');
  });

  test('mappings that are all invalid leave the default rule', () => {
    renderMap({ status: 'status-0.75', mappings: [{ value: 0.5, state: 'amber' }] });
    expectDown();
    expect(hoverStatusRow()).toBeNull();
  });
});

describe('a status with no reading follows Missing Data Shows As, mappings or not', () => {
  test('Unknown: grey and short-dashed, no outline, no status row', () => {
    renderMap({ status: 'status-null', mappings: THREE_STATES, missingData: 'unknown' });
    halves().forEach((half) => expect(half).toHaveAttribute('stroke-dasharray', '4 4'));
    expect(outline()).toBeNull();
    expect(screen.queryAllByTestId('link-degraded-marker')).toHaveLength(0);
    expect(linkName()).toMatch(/status unknown/);
    expect(hoverStatusRow()).toBeNull();
    expect(screen.getAllByTestId('weathermap-tooltip-no-data')[0]).toHaveTextContent(/^Status: /);
  });

  test('Down (maps saved before 1.8.0): DOWN', () => {
    renderMap({ status: 'status-null', mappings: THREE_STATES });
    expectDown();
  });

  test('Down, with a status query that names no series: DOWN, with no status row', () => {
    renderMap({ status: 'status-gone', mappings: THREE_STATES });
    expectDown();
    expect(hoverStatusRow()).toBeNull();
  });

  test('Lowest threshold: up, no outline', () => {
    renderMap({ status: 'status-null', mappings: THREE_STATES, missingData: 'lowestThreshold' });
    halves().forEach((half) => expect(half).not.toHaveAttribute('stroke-dasharray'));
    expect(outline()).toBeNull();
  });

  // #722: with no reading the series still resolves to a stand-in 0, which a
  // mapping of 0 to Up must not turn into a healthy link.
  describe('Down, with mappings that map 0 to Up', () => {
    const ZERO_IS_UP: LinkStatusMapping[] = [
      { value: 0, state: 'up' },
      { value: 1, state: 'down' },
    ];

    test.each([
      ['only nulls', 'status-null'],
      ['no samples', 'status-empty'],
    ])('a series of %s is DOWN, with no status row', (_, status) => {
      renderMap({ status, mappings: ZERO_IS_UP, missingData: 'down' });
      expectDown();
      expect(hoverStatusRow()).toBeNull();
    });

    test('a real reading of 0 is still Up', () => {
      renderMap({ status: 'status-0', mappings: ZERO_IS_UP, missingData: 'down' });
      halves().forEach((half) => expect(half).not.toHaveAttribute('stroke-dasharray'));
      expect(screen.queryByText('DOWN')).toBeNull();
      expect(hoverStatusRow()).toBe('Status: Up (0)');
    });
  });
});

describe('the status legend', () => {
  test('gains a Degraded row while a link is degraded', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES, legend: true });
    expect(screen.getByTestId('status-legend-degraded')).toHaveTextContent('Degraded');
  });

  test('has none while no link is degraded', () => {
    renderMap({ status: 'status-1', mappings: THREE_STATES, legend: true });
    expect(screen.queryByTestId('status-legend-degraded')).toBeNull();
  });

  test('is not shown for a degraded link when it is off', () => {
    renderMap({ status: 'status-0.75', mappings: THREE_STATES });
    expect(screen.queryByTestId('status-legend')).toBeNull();
  });
});

// A link whose halves open different pages is two keyboard stops, one per
// half (#656). Each stop is named like the single one: the link's own name
// (#557), its degraded state and its role, not only its ends and type.
describe('a link split into two stops says its name, degraded state and role on each', () => {
  test('both halves', () => {
    const wm = mapWith({ status: 'status-0.75', mappings: THREE_STATES });
    const link = wm.links[0];
    link.name = 'Uplink 1';
    link.role = 'backup';
    link.sides.A.dashboardLink = 'https://example.com/a';
    link.sides.Z.dashboardLink = 'https://example.com/z';
    render(<WeathermapPanel {...props(wm)} />);
    const names = Array.from(document.querySelectorAll('[data-a11y-target^="link:"]')).map(
      (t) => t.getAttribute('aria-label') ?? ''
    );
    expect(names).toHaveLength(2);
    names.forEach((name) => {
      expect(name).toMatch(/^Uplink 1, /);
      expect(name).toContain(', degraded');
      expect(name).toMatch(/, backup, /);
    });
  });
});
