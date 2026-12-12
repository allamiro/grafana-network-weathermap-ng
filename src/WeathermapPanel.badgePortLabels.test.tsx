// A down link's ✕ badges keep clear of the port labels, as they do of value
// labels and nodes (downMarkerSpots, #722). A badge pushed off a value pill
// toward the node used to land on the port label beside it. A degraded
// link's ! badges (#557) are placed the same way.
//
// Text widths: jsdom's canvas gives 1 px per character; measureTextLikeABrowser
// makes it about 0.55 em, as the label overlap tests do, so the boxes are
// the size a browser draws.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { labelBoxes, mapSvg, measureTextLikeABrowser, overlapDepth, parseTransform, Point } from './test/labelBoxes';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
measureTextLikeABrowser();

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic', type: FieldType.number, values: [40, 50] },
      { name: 'status-0', type: FieldType.number, values: [1, 0] },
      { name: 'status-0.75', type: FieldType.number, values: [1, 0.75] },
    ],
  }),
];

const draw = (
  status: string,
  a: { offset?: number; distance?: number; hideValues?: boolean; portLabels?: boolean; noText?: boolean }
) => {
  const wm: Weathermap = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.sides.A = {
    ...link.sides.A,
    query: 'traffic',
    bandwidth: 100,
    portLabel: a.noText ? undefined : 'Po10',
    portLabelOffset: a.offset,
    portLabelDistance: a.distance,
  };
  link.sides.Z = { ...link.sides.Z, query: 'traffic', bandwidth: 100, portLabel: a.noText ? undefined : 'ae1' };
  link.statusQuery = status;
  link.statusMappings = [
    { value: 0, state: 'down' },
    { value: 0.5, state: 'degraded' },
    { value: 1, state: 'up' },
  ];
  wm.settings.animation = { enabled: false };
  if (a.hideValues) {
    wm.settings.layers = { ...wm.settings.layers, valueLabels: false };
  }
  if (a.portLabels === false) {
    wm.settings.layers = { ...wm.settings.layers, portLabels: false };
  }
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  return render(<WeathermapPanel {...props} />);
};

const badgeCorners = (svg: Element, testId: string): Point[][] =>
  Array.from(svg.querySelectorAll(`[data-testid="${testId}"] circle`)).map((c) => {
    let m = [1, 0, 0, 1, 0, 0];
    for (let e: Element | null = c; e && e !== svg; e = e.parentElement) {
      const t = parseTransform(e.getAttribute('transform'));
      m = [
        t[0] * m[0] + t[2] * m[1],
        t[1] * m[0] + t[3] * m[1],
        t[0] * m[2] + t[2] * m[3],
        t[1] * m[2] + t[3] * m[3],
        t[0] * m[4] + t[2] * m[5] + t[4],
        t[1] * m[4] + t[3] * m[5] + t[5],
      ];
    }
    const [cx, cy, r] = ['cx', 'cy', 'r'].map((k) => Number(c.getAttribute(k)));
    const ap = (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
    return [ap(cx - r, cy - r), ap(cx + r, cy - r), ap(cx + r, cy + r), ap(cx - r, cy + r)];
  });

const worstOverlap = (container: HTMLElement, testId: string, count: number) => {
  const svg = mapSvg(container)!;
  const ports = labelBoxes(svg).filter((b) => b.kind === 'port');
  const badges = badgeCorners(svg, testId);
  expect(ports).toHaveLength(2);
  expect(badges).toHaveLength(count);
  return Math.max(0, ...badges.flatMap((b) => ports.map((p) => overlapDepth(b, p.corners))));
};

// Po10 slid along the link onto the first badge's spot, close to the line.
// Value labels are hidden, so nothing else moves the badges.
const PO10_ON_FIRST_SPOT = { offset: 20, distance: -10, hideValues: true };

test('a down link’s ✕ badges keep clear of its port labels', () => {
  const { container } = draw('status-0', PO10_ON_FIRST_SPOT);
  expect(worstOverlap(container, 'link-down-marker', 3)).toBe(0);
});

test('a degraded link’s ! badges keep clear of its port labels', () => {
  const { container } = draw('status-0.75', PO10_ON_FIRST_SPOT);
  expect(worstOverlap(container, 'link-degraded-marker', 3)).toBe(0);
});

test('where no spot in a badge’s third clears the port label, the badge keeps the spot it has without it', () => {
  // A short link: at each end the DOWN pill and the port label fill the
  // badge's third. Port labels never cost a badge (short links keep all
  // three, #487 and #545), so each keeps the spot it takes with the port
  // labels hidden.
  const spots = (portLabels: boolean) => {
    const { container, unmount } = draw('status-0', { distance: -10, portLabels });
    const out = badgeCorners(mapSvg(container)!, 'link-down-marker').map((c) => [c[0].x, c[0].y]);
    unmount();
    return out;
  };
  const shown = spots(true);
  expect(shown).toHaveLength(3);
  expect(shown).toEqual(spots(false));
});

test('with the port label layer hidden, the badges take the spots they would with no port labels', () => {
  const spots = (a: Parameters<typeof draw>[1]) => {
    const { container, unmount } = draw('status-0', a);
    const out = badgeCorners(mapSvg(container)!, 'link-down-marker').map((c) => [c[0].x, c[0].y]);
    unmount();
    return out;
  };
  const hidden = spots({ ...PO10_ON_FIRST_SPOT, portLabels: false });
  expect(hidden).toEqual(spots({ ...PO10_ON_FIRST_SPOT, noText: true }));
  expect(hidden).not.toEqual(spots(PO10_ON_FIRST_SPOT));
});
