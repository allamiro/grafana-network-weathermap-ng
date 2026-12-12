// Paint order of the map's layers (#617).
//
// SVG paints in document order: what comes later is drawn on top. The traffic
// particle layer (the moving dots, and the ✕ badges of down links) came after
// the value labels and port labels, so on an animated map the dots ran across
// the labels and their digits flickered under them.
//
// The rule, for every kind of link: link lines, then the particle layer, then
// the value and port labels, then the nodes. Only the order changed: the
// positions of dots, badges and labels are pinned by the render-control
// snapshots, whose re-recorded diff is a pure move of the particle layer.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getConnectedLinkData, getData, getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// Live values are the last sample.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic-60', type: FieldType.number, values: [1, 60] },
      { name: 'traffic-90', type: FieldType.number, values: [1, 90] },
      { name: 'status-up', type: FieldType.number, values: [1, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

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

// Both sides of every link carry traffic and a port label, and the map
// animates, so each link has dots (or ✕ badges), value labels and port labels.
const animated = (wm: Weathermap, edit?: (wm: Weathermap) => void) => {
  wm.settings.animation = { enabled: true };
  wm.links.forEach((link, i) => {
    link.id = `paint-order-${i}`;
    link.sides.A = { ...link.sides.A, query: 'traffic-60', bandwidth: 100, portLabel: `xe-0/0/${i}` };
    link.sides.Z = { ...link.sides.Z, query: 'traffic-90', bandwidth: 100, portLabel: `xe-0/1/${i}` };
  });
  edit?.(wm);
  return wm;
};
const oneLink = (edit?: (wm: Weathermap) => void) => animated(handleVersionedStateUpdates(getData(theme), theme), edit);

const SHAPES: Array<[string, () => Weathermap]> = [
  ['an up link with traffic', () => oneLink()],
  ['two links between the same nodes', () => animated(handleVersionedStateUpdates(getData2(theme), theme))],
  ['a single-direction link', () => oneLink((wm) => (wm.links[0].singleDirection = true))],
  [
    'a bent link (waypoints)',
    () =>
      oneLink((wm) => {
        wm.links[0].waypoints = [{ x: 240, y: 200 }];
      }),
  ],
  [
    'a link through a connection (VIA) node',
    () => animated(handleVersionedStateUpdates(getConnectedLinkData(theme), theme)),
  ],
  ['a DOWN link: its ✕ badges', () => oneLink((wm) => (wm.links[0].statusQuery = 'status-down'))],
  [
    'a DOWN link with animation off: its static ✕ badges',
    () =>
      oneLink((wm) => {
        wm.links[0].statusQuery = 'status-down';
        wm.links[0].animation = 'disabled';
      }),
  ],
];

const follows = (later: Element, earlier: Element) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('traffic dots and ✕ badges paint under the value and port labels (#617)', () => {
  test.each(SHAPES)('%s', (_, map) => {
    const wm = map();
    const { container } = render(<WeathermapPanel {...props(wm)} />);
    const particles = [...screen.queryAllByTestId('link-anim-dot'), ...screen.queryAllByTestId('link-down-marker')];
    const valueLabels = screen.getAllByTestId('link-value-label');
    const portLabels = Array.from(container.querySelectorAll('text')).filter((t) =>
      /^xe-0\/[01]\/\d$/.test(t.textContent ?? '')
    );
    const lines = screen.getAllByTestId('link');
    const nodes = wm.nodes.filter((n) => !n.isConnection).map((n) => screen.getByText(n.label!, { selector: 'text' }));

    // Not vacuous: each shape draws dots or badges, and labels of both kinds.
    expect(particles.length).toBeGreaterThan(0);
    expect(valueLabels.length).toBeGreaterThan(0);
    expect(portLabels.length).toBeGreaterThan(0);

    particles.forEach((p) => {
      [...valueLabels, ...portLabels].forEach((label) => expect(follows(label, p)).toBe(true));
      // Still over the link lines, and still under the nodes.
      lines.forEach((line) => expect(follows(p, line)).toBe(true));
      nodes.forEach((node) => expect(follows(node, p)).toBe(true));
    });
  });
});
