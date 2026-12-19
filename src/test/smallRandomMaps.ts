// Small maps drawn from a seed (#722), for the checks that no saved map
// covers: a handful of nodes, sparse or crowded, with straight links, links
// through VIA points and links bent through waypoints, one-way links, Arrow
// Meet Point and Label Offset off their defaults, arrowheads drawn apart and
// port labels. The same seed gives the same map on every run. (randomMaps.ts
// draws larger maps, of the shapes the port label checks need.)
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from '../types';
import { getData, theme } from '../testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from '../utils';

// mulberry32: a number in [0, 1) each call.
export const seeded = (seed: number) => {
  let a = (seed >>> 0) + 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export interface RandomMapOptions {
  // nodes about 110 apart, not 200
  dense?: boolean;
  // port labels on about half of the link ends
  ports?: boolean;
  // Minimum Label Size, screen px
  minOnScreen?: number;
  // only straight links between two nodes
  straight?: boolean;
  // Label Offset where a link has one of its own: 20 to 100 unless given.
  // The editor's slider stops at 100; dashboard JSON can hold any number.
  labelOffsets?: { from: number; to: number };
}

export const RANDOM_VIEW = { width: 1000, height: 600 };

/** The map of `seed`. */
export const randomMap = (seed: number, opts: RandomMapOptions = {}): Weathermap => {
  const rnd = seeded(seed);
  const pick = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const int = (lo: number, hi: number) => Math.floor(pick(lo, hi + 1));
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.panel.panelSize = { ...RANDOM_VIEW };
  if (opts.minOnScreen !== undefined) {
    wm.settings.fontSizing.minOnScreen = opts.minOnScreen;
  }
  const nodes: Node[] = [];
  const apart = opts.dense ? 110 : 200;
  const count = int(3, 8);
  for (let tries = 0; nodes.length < count && tries < 400; tries++) {
    const at: [number, number] = [Math.round(pick(90, 910)), Math.round(pick(70, 530))];
    if (nodes.every((n) => Math.hypot(n.position[0] - at[0], n.position[1] - at[1]) >= apart)) {
      const node = generateBasicNode(`N${nodes.length}`, at, theme);
      node.id = `n${nodes.length}`;
      nodes.push(node);
    }
  }
  const links: Link[] = [];
  const vias: Node[] = [];
  const join = (a: Node, b: Node, id: string): Link => {
    const l = generateBasicLink([a, b]);
    l.id = id;
    l.sides.A.anchor = Anchor.Center;
    l.sides.Z.anchor = Anchor.Center;
    a.anchors[Anchor.Center].numLinks++;
    b.anchors[Anchor.Center].numLinks++;
    l.sides.A.query = rnd() < 0.5 ? 'traffic' : 'traffic2';
    l.sides.Z.query = rnd() < 0.5 ? 'traffic' : 'traffic2';
    return l;
  };
  // A point a way along the line from a to b, and a way off it.
  const beside = (a: Node, b: Node, along: number, off: number): [number, number] => {
    const [dx, dy] = [b.position[0] - a.position[0], b.position[1] - a.position[1]];
    const len = Math.hypot(dx, dy) || 1;
    return [
      Math.round(a.position[0] + dx * along + (-dy / len) * off),
      Math.round(a.position[1] + dy * along + (dx / len) * off),
    ];
  };
  const pairs = new Set<string>();
  const wanted = int(nodes.length - 1, Math.round(nodes.length * 1.5));
  for (let tries = 0; links.length < wanted && tries < 200; tries++) {
    const [i, j] = [int(0, nodes.length - 1), int(0, nodes.length - 1)];
    if (i === j || pairs.has(`${Math.min(i, j)}:${Math.max(i, j)}`)) {
      continue;
    }
    pairs.add(`${Math.min(i, j)}:${Math.max(i, j)}`);
    const k = pairs.size;
    const [a, b] = [nodes[i], nodes[j]];
    const kind = opts.straight ? 0 : rnd();
    const pieces: Link[] = [];
    if (kind < 0.4) {
      pieces.push(join(a, b, `l${k}`));
    } else if (kind < 0.7) {
      // Through one or two VIA points.
      const stops = int(1, 2);
      let from = a;
      for (let s = 1; s <= stops; s++) {
        const via = {
          ...generateBasicNode(`V${k}-${s}`, beside(a, b, pick(0.25, 0.85), pick(-90, 90)), theme),
          isConnection: true,
        };
        via.id = `v${k}-${s}`;
        vias.push(via);
        pieces.push(join(from, via, `l${k}-${s}`));
        from = via;
      }
      pieces.push(join(from, b, `l${k}-${stops + 1}`));
    } else {
      // Bent through one or two waypoints.
      const l = join(a, b, `l${k}`);
      const first = pick(0.2, 0.6);
      l.waypoints = [beside(a, b, first, pick(-90, 90))].map(([x, y]) => ({ x, y }));
      if (rnd() < 0.4) {
        const [x, y] = beside(a, b, pick(first + 0.1, 0.9), pick(-90, 90));
        l.waypoints.push({ x, y });
      }
      pieces.push(l);
    }
    const oneWay = rnd() < 0.2;
    const meet = rnd() < 0.3 ? int(20, 80) : undefined;
    const offset = rnd() < 0.2 ? int(0, 40) : undefined;
    const { from, to } = opts.labelOffsets ?? { from: 20, to: 100 };
    const [offsetA, offsetZ] = [rnd() < 0.3 ? int(from, to) : 55, rnd() < 0.3 ? int(from, to) : 55];
    pieces.forEach((l) => {
      l.singleDirection = oneWay;
      if (meet !== undefined) {
        l.arrowMeetPercent = meet;
      }
      if (offset !== undefined) {
        l.arrows.offset = offset;
      }
      l.sides.A.labelOffset = offsetA;
      l.sides.Z.labelOffset = offsetZ;
    });
    if (opts.ports) {
      if (rnd() < 0.5) {
        pieces[0].sides.A.portLabel = `Gi0/${k}`;
      }
      if (rnd() < 0.5) {
        pieces[pieces.length - 1].sides.Z.portLabel = `Te1/0/${k}`;
      }
    }
    links.push(...pieces);
  }
  wm.nodes = [...nodes, ...vias];
  wm.links = links;
  return wm;
};

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

/** The props that draw a map with the two series its links ask for. */
export const randomMapProps = (wm: Weathermap, width: number, height: number) =>
  ({
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', values: [1000, 2000] },
            { name: 'Value', values: [1e6, 2e6], config: { displayNameFromDS: 'traffic' } },
          ],
        }),
        toDataFrame({
          fields: [
            { name: 'Time', values: [1000, 2000] },
            { name: 'Value', values: [6.1e8, 7.345e8], config: { displayNameFromDS: 'traffic2' } },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: () => {},
  }) as unknown as PanelProps<SimpleOptions>;
