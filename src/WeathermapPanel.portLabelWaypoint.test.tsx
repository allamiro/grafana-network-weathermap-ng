// A port label is placed by one rule, whether its link is drawn straight or
// through waypoints (#722).
//
// A port label sits a set way along its link from its node, and is slid on
// along the link until it is out from under the node (#476). On a link with
// waypoints it is slid along the straight piece it is on only, and not round
// a bend (#618). That piece used to end at the first waypoint, bend or not:
// with a waypoint dropped exactly on a straight link, so that the link is
// drawn as it was, the label of a wide node stopped short of the waypoint
// and stayed under the node, where the same link with no waypoint has it
// clear of the node.
//
// A point of the path that is no bend is now no end of a piece: a link
// drawn straight through its waypoints has its labels where they are with
// no waypoint. A link that does bend is placed as it was.
//
// Text is measured as a browser does (measureTextLikeABrowser).
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates, pathBends } from './utils';
import { LabelBox, labelBoxes, labelProblems, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
measureTextLikeABrowser();

type XY = [number, number];
const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [553.2e6, 553.2e6] },
      { name: 'out', type: FieldType.number, values: [259e6, 259e6] },
    ],
  }),
];

interface Map {
  a: XY;
  z: XY;
  // the name of the node at A: a long one makes a wide node
  wide?: string;
  waypoints?: XY[];
  // the link's Link Offset and Corner Radius
  offset?: number;
  radius?: number;
  // Z is a connection node (a VIA point), and the link goes on from it to a third node
  via?: XY;
  // no value labels: the port labels alone
  bare?: boolean;
  // each port label's Port Label Offset, in percent of its link
  portOffset?: number;
}
const WIDE = 'CORE-ROUTER-WITH-A-VERY-LONG-NAME';
// One link from A to Z with a port label at both ends.
const mapOf = (map: Map): Weathermap => {
  const na: Node = generateBasicNode(map.wide ?? 'A', map.a, theme);
  const nz: Node = generateBasicNode('Z', map.z, theme);
  nz.isConnection = Boolean(map.via);
  const l: Link = generateBasicLink([na, nz]);
  l.id = 'link';
  l.sides.A = { ...l.sides.A, anchor: Anchor.Center, query: 'in', bandwidth: 1e9, portLabel: 'Te0/0/1' };
  l.sides.Z = { ...l.sides.Z, anchor: Anchor.Center, query: 'out', bandwidth: 1e9, portLabel: 'Te0/0/2' };
  if (map.portOffset !== undefined) {
    l.sides.A.portLabelOffset = map.portOffset;
    l.sides.Z.portLabelOffset = map.portOffset;
  }
  if (map.waypoints) {
    l.waypoints = map.waypoints.map(([x, y]) => ({ x, y }));
  }
  if (map.offset) {
    l.linkOffset = map.offset;
  }
  if (map.radius) {
    l.cornerRadius = map.radius;
  }
  if (map.bare) {
    l.valueLabels = false;
  }
  na.anchors[Anchor.Center].numLinks++;
  nz.anchors[Anchor.Center].numLinks++;
  const nodes = [na, nz];
  const links = [l];
  if (map.via) {
    const far: Node = generateBasicNode('FAR', map.via, theme);
    const on: Link = generateBasicLink([nz, far]);
    on.id = 'on';
    on.sides.A = { ...on.sides.A, anchor: Anchor.Center };
    on.sides.Z = { ...on.sides.Z, anchor: Anchor.Center, query: 'out', bandwidth: 1e9 };
    nz.anchors[Anchor.Center].numLinks++;
    far.anchors[Anchor.Center].numLinks++;
    nodes.push(far);
    links.push(on);
  }
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 900, height: 700 };
  wm.settings.fontSizing.link = 8;
  return wm;
};
const propsOf = (wm: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: structuredClone(wm) },
    width: 900,
    height: 700,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

interface Drawn {
  // each port label's corners, by its text
  ports: Record<string, LabelBox['corners']>;
  problems: string[];
  // the box of the node at A: left, right, top, bottom
  node: { x1: number; x2: number; y1: number; y2: number };
  // the link's own lines, as drawn
  lines: string[];
}
const read = (container: HTMLElement): Drawn => {
  const svg = mapSvg(container)!;
  const boxes = labelBoxes(svg);
  const node = boxes.find((b) => b.kind === 'node')!.corners;
  return {
    ports: Object.fromEntries(boxes.filter((b) => b.kind === 'port').map((b) => [b.text, b.corners])),
    problems: labelProblems(svg).map((p) => p.key),
    node: {
      x1: Math.min(...node.map((c) => c.x)),
      x2: Math.max(...node.map((c) => c.x)),
      y1: Math.min(...node.map((c) => c.y)),
      y2: Math.max(...node.map((c) => c.y)),
    },
    lines: Array.from(svg.querySelectorAll('g[data-testid="link"] > polyline:not([data-testid])')).map(
      (l) => l.getAttribute('points') ?? ''
    ),
  };
};
const draw = (map: Map): Drawn => {
  const { container } = render(<WeathermapPanel {...propsOf(mapOf(map))} />);
  try {
    return read(container);
  } finally {
    cleanup();
  }
};
const middle = (corners: LabelBox['corners']) => ({
  x: corners.reduce((s, c) => s + c.x, 0) / corners.length,
  y: corners.reduce((s, c) => s + c.y, 0) / corners.length,
});
// How far apart two drawings have a label, at the corner that differs most.
// The two are worked out along different points, so they agree to the last
// few bits, not to the last one.
const apart = (a: LabelBox['corners'], b: LabelBox['corners']) =>
  Math.max(...a.map((c, k) => Math.hypot(c.x - b[k].x, c.y - b[k].y)));
// Each label of `was` with how far `now` has it from there, when that is more than a hundredth of a px.
const moved = (was: Record<string, LabelBox['corners']>, now: Record<string, LabelBox['corners']>) =>
  Object.keys(was)
    .filter((k) => !now[k] || apart(was[k], now[k]) > 0.01)
    .map((k) => `${k}: ${now[k] ? apart(was[k], now[k]).toFixed(2) : 'gone'}`);
const underNode = (problems: string[]) => problems.filter((p) => /^node .* × port /.test(p));

afterEach(cleanup);

describe('a waypoint exactly on a straight link changes no port label (#722)', () => {
  // A wide node at A, a link level to Z 500 px away. The A label starts 30 px
  // along the link, under the node, and is slid on until it is clear of it.
  const level: Map = { a: [200, 300], z: [700, 300], wide: WIDE };

  test('the tracker’s map: with the waypoint the A label was left under the wide node', () => {
    const straight = draw(level);
    const through = draw({ ...level, waypoints: [[330, 300]] });
    // Guard: the two links are drawn alike, and the node is wide enough to hide a label 30 px along.
    expect(straight.node.x2 - 200).toBeGreaterThan(60);
    expect(underNode(straight.problems)).toEqual([]);
    expect(middle(straight.ports['Te0/0/1']).x).toBeGreaterThan(straight.node.x2);
    // With the waypoint: clear of the node, where the straight link has it.
    expect(underNode(through.problems)).toEqual([]);
    expect(moved(straight.ports, through.ports)).toEqual([]);
    expect(middle(through.ports['Te0/0/1']).x).toBeGreaterThan(through.node.x2);
  });

  // The waypoint anywhere on the line: under the node, just outside it, in
  // the middle, by Z; and two or three of them.
  test.each<[string, XY[]]>([
    ['under the node', [[240, 300]]],
    ['just outside the node', [[300, 300]]],
    ['a label’s length on', [[345, 300]]],
    ['in the middle', [[450, 300]]],
    ['by Z', [[660, 300]]],
    [
      'two of them',
      [
        [320, 300],
        [520, 300],
      ],
    ],
    [
      'three of them',
      [
        [260, 300],
        [330, 300],
        [600, 300],
      ],
    ],
  ])('level, the waypoint %s: both port labels are where the straight link has them', (_, at) => {
    const straight = draw(level);
    const through = draw({ ...level, waypoints: at });
    expect(moved(straight.ports, through.ports)).toEqual([]);
    expect(underNode(through.problems)).toEqual([]);
  });

  // At other angles, the waypoint a part of the way from A to Z: the
  // direction to it and on from it are the same but for the last bit or two.
  test.each<[string, XY, XY, number]>([
    ['down', [300, 120], [300, 620], 0.1],
    ['up', [300, 620], [300, 120], 0.12],
    ['to the left', [700, 300], [200, 300], 0.2],
    ['slanted down', [150, 150], [650, 450], 0.15],
    ['slanted up', [150, 550], [690, 190], 1 / 6],
    ['slanted back', [700, 500], [220, 180], 0.125],
    ['steep', [300, 100], [420, 640], 0.07],
  ])('%s: the same', (_, a, z, part) => {
    const straight = draw({ a, z, wide: WIDE });
    const on: XY = [a[0] + (z[0] - a[0]) * part, a[1] + (z[1] - a[1]) * part];
    const through = draw({ a, z, wide: WIDE, waypoints: [on] });
    // Guard: the link is drawn through the waypoint, on the straight line.
    expect(pathBends([a, on, z].map(([x, y]) => ({ x, y })))).toHaveLength(2);
    expect(moved(straight.ports, through.ports)).toEqual([]);
    expect(underNode(through.problems)).toEqual([]);
  });

  test('with a Link Offset, a Corner Radius, a Port Label Offset, and no value labels: the same', () => {
    for (const more of [{ offset: 14 }, { radius: 12 }, { portOffset: 8 }, { portOffset: -4 }, { bare: true }]) {
      const straight = draw({ ...level, ...more });
      const through = draw({ ...level, ...more, waypoints: [[330, 300]] });
      expect(moved(straight.ports, through.ports)).toEqual([]);
    }
  });

  test('a link to a VIA point, with a waypoint on its line: the same', () => {
    const via: Map = { ...level, via: [700, 520] };
    const straight = draw(via);
    const through = draw({ ...via, waypoints: [[330, 300]] });
    // Guard: only A has a port label on this piece: a VIA point has none.
    expect(Object.keys(straight.ports)).toEqual(['Te0/0/1']);
    expect(middle(straight.ports['Te0/0/1']).x).toBeGreaterThan(straight.node.x2);
    expect(moved(straight.ports, through.ports)).toEqual([]);
  });
});

describe('a link that does bend is placed as it was', () => {
  const level: Map = { a: [200, 300], z: [700, 300], wide: WIDE };

  test('a waypoint 1 px off the line is a bend: the label does not go round it', () => {
    const through = draw({ ...level, waypoints: [[330, 301]] });
    // Its point stays on the piece from A to the waypoint, as before: here
    // the label cannot clear the node on that piece, and is left where it starts.
    expect(middle(through.ports['Te0/0/1']).x).toBeLessThan(330);
  });

  test('a bend past the node’s edge: the label is slid clear of the node on its piece, short of the bend', () => {
    const bent = draw({ ...level, z: [700, 500], waypoints: [[520, 300]] });
    const corners = bent.ports['Te0/0/1'];
    expect(underNode(bent.problems)).toEqual([]);
    expect(Math.min(...corners.map((c) => c.x))).toBeGreaterThan(bent.node.x2);
    expect(Math.max(...corners.map((c) => c.x))).toBeLessThanOrEqual(520);
  });

  test('a waypoint on the line and then a bend: the label goes past the first, and not round the second', () => {
    const bent = draw({ ...level, z: [700, 500], waypoints: [[520, 300]] });
    const both = draw({
      ...level,
      z: [700, 500],
      waypoints: [
        [300, 300],
        [520, 300],
      ],
    });
    expect(moved(bent.ports, both.ports)).toEqual([]);
  });

  // Z's label is measured from Z, back along the path: a waypoint on the
  // last straight piece is no bend to it either.
  test('a bend and then a waypoint on the line into Z: Z’s label is where it is without that waypoint', () => {
    const wideZ = (waypoints: XY[]): Drawn => {
      const wm = mapOf({ a: [200, 500], z: [700, 300], waypoints });
      wm.nodes[1].label = WIDE;
      const { container } = render(<WeathermapPanel {...propsOf(wm)} />);
      try {
        return read(container);
      } finally {
        cleanup();
      }
    };
    const bent = wideZ([[380, 300]]);
    const both = wideZ([
      [380, 300],
      [600, 300],
    ]);
    expect(moved(bent.ports, both.ports)).toEqual([]);
    // Guard: Z's label is clear of its wide node, slid back along the last piece.
    expect(bent.problems.filter((p) => / × port "Te0\/0\/2"/.test(p))).toEqual([]);
  });
});

describe('pathBends: a path as its two ends and its bends', () => {
  const p = (pts: XY[]) => pts.map(([x, y]) => ({ x, y }));
  test.each<[string, XY[], XY[]]>([
    [
      'a point on the line is left out',
      [
        [0, 0],
        [50, 0],
        [200, 0],
      ],
      [
        [0, 0],
        [200, 0],
      ],
    ],
    [
      'a bend is kept',
      [
        [0, 0],
        [50, 1],
        [200, 0],
      ],
      [
        [0, 0],
        [50, 1],
        [200, 0],
      ],
    ],
    [
      'a point on the line before a bend, and one after it',
      [
        [0, 0],
        [30, 0],
        [100, 0],
        [100, 40],
        [100, 90],
      ],
      [
        [0, 0],
        [100, 0],
        [100, 90],
      ],
    ],
    [
      'a point repeated',
      [
        [0, 0],
        [40, 30],
        [40, 30],
        [80, 60],
      ],
      [
        [0, 0],
        [80, 60],
      ],
    ],
    [
      'a line that turns straight back keeps its turning point',
      [
        [0, 0],
        [100, 0],
        [40, 0],
      ],
      [
        [0, 0],
        [100, 0],
        [40, 0],
      ],
    ],
    [
      'two points alone',
      [
        [3, 4],
        [5, 6],
      ],
      [
        [3, 4],
        [5, 6],
      ],
    ],
  ])('%s', (_, path, bends) => {
    expect(pathBends(p(path))).toEqual(p(bends));
  });

  test('a point a third of the way along any slanted line is on it', () => {
    for (const [a, z] of [
      [
        [150, 550],
        [690, 190],
      ],
      [
        [17, 3],
        [911, 640],
      ],
      [
        [0.1, 0.7],
        [333.3, 77.7],
      ],
    ] as Array<[XY, XY]>) {
      const on: XY = [a[0] + (z[0] - a[0]) / 3, a[1] + (z[1] - a[1]) / 3];
      expect(pathBends(p([a, on, z]))).toEqual(p([a, z]));
    }
  });

  // Each piece is told by the direction it sets out in: a long run of points,
  // each turned from the one before by less than could be told, still bends.
  test('many small turns add up to a bend', () => {
    const arc: XY[] = [];
    for (let k = 0; k <= 400; k++) {
      const t = k * 1e-7;
      arc.push([1e6 * Math.sin(t) * 1000, 1e6 * (1 - Math.cos(t)) * 1000]);
    }
    expect(pathBends(p(arc)).length).toBeGreaterThan(2);
  });

  test('a path with no length keeps its two ends', () => {
    expect(
      pathBends(
        p([
          [5, 5],
          [5, 5],
          [5, 5],
        ])
      )
    ).toEqual(
      p([
        [5, 5],
        [5, 5],
      ])
    );
  });
});

describe('while a waypoint is dragged along and across its link', () => {
  // mulberry32, as scripts/perf/large-map.js has it.
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const firePointer = (el: Element, type: string, opts: MouseEventInit = {}) =>
    fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => editing.mockRestore());

  // Thirty drags of a waypoint that starts on a straight link (a fixed seed:
  // the same thirty every time), each in eight small steps along the link
  // and a little off it, and every third step back onto it exactly. The
  // labels of a link being reshaped are drawn where they are laid out on
  // every move (heldLabelLayout): off the line the waypoint is a bend, and a
  // label is not slid round it, as before; on the line the labels are the
  // straight link's, at every such step, not only before the drag.
  test('thirty drags, in steps: whenever the waypoint is on the line the labels are the straight link’s', () => {
    const rand = seeded(7);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    let steps = 0;
    let straightAgain = 0;
    for (let n = 0; n < 30; n++) {
      const a: XY = [int(160, 260), int(200, 400)];
      const z: XY = [a[0] + int(380, 520), a[1]];
      const at: XY = [a[0] + int(70, 300), a[1]];
      const map: Map = { a, z, wide: n % 2 ? WIDE : 'CORE', waypoints: [at] };
      const straight = draw({ ...map, waypoints: undefined });
      const view = render(<WeathermapPanel {...propsOf(mapOf(map))} />);
      const handle = view.container.querySelector('[data-testid="waypoint-handle"]')!;
      // Guard: before the drag the labels are the straight link's.
      expect(moved(straight.ports, read(view.container).ports)).toEqual([]);
      firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
      let [dx, dy] = [0, 0];
      for (let k = 0; k < 8; k++) {
        // Mostly along the link; now and then back onto it exactly.
        dx += int(-12, 12);
        dy = k % 3 === 2 ? 0 : dy + int(-3, 3);
        firePointer(handle, 'pointermove', { clientX: 100 + dx, clientY: 100 + dy });
        const now = read(view.container);
        steps++;
        expect(Object.keys(now.ports).sort()).toEqual(['Te0/0/1', 'Te0/0/2']);
        if (dy === 0) {
          // On the line again: the straight link's labels again.
          straightAgain++;
          expect(moved(straight.ports, now.ports)).toEqual([]);
        }
      }
      firePointer(handle, 'pointerup', { clientX: 100 + dx, clientY: 100 + dy });
      cleanup();
    }
    // Guard: the drags did pass over the line.
    expect(steps).toBe(240);
    expect(straightAgain).toBeGreaterThan(60);
  });
});
