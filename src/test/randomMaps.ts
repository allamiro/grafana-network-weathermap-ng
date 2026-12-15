// Seeded random maps for panel tests (#722): the same maps every run, of
// shapes no saved map has. Nodes on a jittered grid, links mostly to a near
// node, some of them side by side (Link Offset); port labels of every
// length, some with a Port Label Distance or Offset; links with waypoints
// that bend, or lie on the line or just off it; now and then a connection
// node (VIA point). A seed names a map: a test can name the one that showed
// a bug, and it is drawn the same way for as long as this file draws it.
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from '../types';
import { getData, theme } from '../testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from '../utils';

/** mulberry32, as scripts/perf/large-map.js has it. */
export const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
// One frame, a value of each size a value label shows; a link side is bound to one of them, or none.
const VALUES = [5, 42, 553.2e3, 9.9e6, 259e6, 1.2e9, 87.65e9, 0];
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      ...VALUES.map((v, k) => ({ name: `v${k}`, type: FieldType.number, values: [v, v] })),
    ],
  }),
];

const PORTS = [
  'e1',
  'eth0',
  'eth1',
  'Te0/0/1',
  'xe-0/0/1',
  'Eth-Trunk1',
  'GigabitEthernet0/2',
  'HundredGigE0/0/9',
  'TenGigabitEthernet1/0/24',
  'AS64500',
  'po1',
];
const NAMES = ['A', 'R1', 'CORE', 'EDGE-1', 'SITE-ATL', 'CORE-ROUTER-LONG-NAME', 'sw', 'INET', 'DC1-SPINE-01'];

/** What a map is made of: each a range or a share of the links (or nodes) that have it. */
export interface MapShape {
  // how many nodes and links (default 5-12 nodes, as many links to 1.8 times as many)
  nodes?: [number, number];
  links?: [number, number];
  // the panel's size (default 900 × 600)
  area?: [number, number];
  // links drawn as two or three side by side (default 0.2)
  parallel?: number;
  // links with one to three waypoints (default 0.3); of those, waypoints on
  // the line (`collinear`, default 0.3) or just off it (`near`, 0.25), the
  // rest a bend
  waypoint?: number;
  collinear?: number;
  near?: number;
  // connection nodes (VIA points, default 0.08)
  via?: number;
  // link sides with a Port Label Distance (default 0.2); with
  // `negDistance` false, never a negative one
  distance?: number;
  negDistance?: boolean;
  // links with a long port label (default 0.25)
  long?: number;
  // links with no value labels (default 0.08)
  noValues?: number;
}

/** The map of a seed, with every link's port labels shown. */
export const randomMap = (seed: number, shape: MapShape = {}): Weathermap => {
  const rand = seeded(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const pick = <T>(of: T[]): T => of[int(0, of.length - 1)];
  const [W, H] = shape.area ?? [900, 600];
  const n = int(...(shape.nodes ?? [5, 12]));
  const cols = Math.ceil(Math.sqrt(n * (W / H)));
  const rows = Math.ceil(n / cols);
  const nodes: Node[] = [];
  for (let i = 0; i < n; i++) {
    const [c, r] = [i % cols, Math.floor(i / cols)];
    const x = Math.round(((c + 0.5) * W) / cols + (rand() - 0.5) * (W / cols) * 0.6);
    const y = Math.round(((r + 0.5) * H) / rows + (rand() - 0.5) * (H / rows) * 0.6);
    const node = generateBasicNode(`${pick(NAMES)}${i}`, [x, y], theme);
    node.id = `n${i}`;
    if (rand() < (shape.via ?? 0.08)) {
      node.isConnection = true;
    }
    nodes.push(node);
  }
  const links: Link[] = [];
  const m = int(...(shape.links ?? [n, Math.round(n * 1.8)]));
  const dist = (a: Node, b: Node) => Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1]);
  let id = 0;
  const add = (a: Node, z: Node, offset?: number) => {
    const l = generateBasicLink([a, z]);
    l.id = `l${id++}`;
    const anchors = rand() < 0.75 ? [Anchor.Center, Anchor.Center] : [int(0, 4) as Anchor, int(0, 4) as Anchor];
    const long = rand() < (shape.long ?? 0.25);
    const port = () =>
      rand() < 0.85 ? (long ? pick(PORTS.slice(5)) : pick(PORTS)) + (rand() < 0.3 ? `/${int(1, 48)}` : '') : undefined;
    l.sides.A = {
      ...l.sides.A,
      anchor: anchors[0],
      query: rand() < 0.9 ? `v${int(0, 7)}` : undefined,
      bandwidth: 1e9,
      portLabel: port(),
    };
    l.sides.Z = {
      ...l.sides.Z,
      anchor: anchors[1],
      query: rand() < 0.9 ? `v${int(0, 7)}` : undefined,
      bandwidth: 1e9,
      portLabel: port(),
    };
    (['A', 'Z'] as const).forEach((s) => {
      if (rand() < (shape.distance ?? 0.2)) {
        l.sides[s].portLabelDistance = pick(
          shape.negDistance === false ? [5, 10, 17, 25, 5, 10] : [5, 10, 17, 25, -5, -12]
        );
      }
      if (rand() < 0.15) {
        l.sides[s].portLabelOffset = pick([10, 25, 40, -10]);
      }
      if (rand() < 0.1) {
        l.sides[s].labelOffset = pick([30, 45, 70]);
      }
    });
    l.stroke = pick([2, 4, 8, 8, 12]);
    if (offset) {
      l.linkOffset = offset;
    }
    if (rand() < (shape.noValues ?? 0.08)) {
      l.valueLabels = false;
    }
    if (rand() < (shape.waypoint ?? 0.3)) {
      const k = int(1, 3);
      const kind = rand();
      const [ax, ay] = a.position;
      const [zx, zy] = z.position;
      const pts: Array<{ x: number; y: number }> = [];
      for (let w = 1; w <= k; w++) {
        const t = (w + (rand() - 0.5) * 0.5) / (k + 1);
        let [x, y] = [ax + (zx - ax) * t, ay + (zy - ay) * t];
        const len = Math.hypot(zx - ax, zy - ay) || 1;
        const [nx, ny] = [-(zy - ay) / len, (zx - ax) / len];
        if (kind < (shape.collinear ?? 0.3)) {
          // on the line, as far as floats go
        } else if (kind < (shape.collinear ?? 0.3) + (shape.near ?? 0.25)) {
          const off = pick([1e-9, 1e-4, 0.01, 0.3, 1, 2.5]) * (rand() < 0.5 ? -1 : 1);
          x += nx * off;
          y += ny * off;
        } else {
          const off = (rand() - 0.5) * 160;
          x += nx * off;
          y += ny * off;
        }
        pts.push({ x, y });
      }
      l.waypoints = pts;
      if (rand() < 0.2) {
        l.cornerRadius = pick([6, 12, 20]);
      }
    }
    a.anchors[anchors[0]].numLinks++;
    z.anchors[anchors[1]].numLinks++;
    links.push(l);
  };
  let guard = 0;
  while (links.length < m && guard++ < m * 20) {
    const a = pick(nodes);
    const near = nodes.filter((o) => o !== a).sort((p, q) => dist(a, p) - dist(a, q));
    const z = near[Math.min(near.length - 1, Math.floor(rand() * rand() * near.length))];
    if (!z || links.some((l) => (l.nodes[0] === a && l.nodes[1] === z) || (l.nodes[0] === z && l.nodes[1] === a))) {
      continue;
    }
    if (rand() < (shape.parallel ?? 0.2)) {
      const gap = pick([6, 10, 14, 20]);
      const count = int(2, 3);
      for (let p = 0; p < count; p++) {
        add(a, z, (p - (count - 1) / 2) * gap * 2 || undefined);
      }
    } else {
      add(a, z);
    }
  }
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: W, height: H };
  wm.settings.fontSizing.link = pick([7, 8, 8, 10, 12]);
  return wm;
};

/** The panel's props for a map, drawn `width` × `height`. */
export const randomMapProps = (wm: Weathermap, width = 900, height = 600): PanelProps<SimpleOptions> =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    replaceVariables: (s: string) => s,
    onOptionsChange: () => {},
  }) as unknown as PanelProps<SimpleOptions>;
