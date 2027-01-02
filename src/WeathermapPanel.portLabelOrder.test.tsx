// Port labels beside parallel links read in the order of their lines (#722).
//
// On the WAN demos CORE-A and CORE-B are joined by two trunks, Eth-Trunk1
// drawn above Eth-Trunk2, and the two port labels at CORE-A were stacked the
// other way round: "Eth-Trunk2" on top. A port label is placed beside its
// line and lifted off a value label that it covers (#480), away from its own
// line first. For the lower of two lines that is toward the upper one: the
// label went over the upper line, its value label and its port label, and
// came to rest above all three.
//
// The rule: of the links that join the same two nodes, a port label is never
// lifted past another one's line, and labels drawn one beyond the other at a
// node are in the order of their lines. A label that would break it goes to
// the other side of its own line, or along it. Being clear comes first: where
// that would leave any label worse off than it was (a value label with
// nowhere left to go, lines too close for a label between them), the links
// are drawn as before.
//
// The maps here are the demo itself, and pairs and threes of links between
// two nodes at every angle, with long and short port labels and with wide
// and narrow value labels. src/test/portLabelOrder.ts reads the stacks from
// the markup. Text is measured as a browser does (measureTextLikeABrowser).
import React from 'react';
import {
  createTheme,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelProps,
  ThemeContext,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import {
  labelBoxes,
  labelProblems,
  linkInks,
  mapSvg,
  measureTextLikeABrowser,
  portLabelLines,
} from './test/labelBoxes';
import { PortLabelByLine, portLabelsByLine, PortLabelStack, portLabelStacks } from './test/portLabelOrder';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMapsAtOwnSizes } from './test/savedMaps';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
// The clearance step (labelClearance.ts), counted: how often it runs
// (`calls`), and how much looking for a spot that came to (`tests`).
const step = { calls: 0, tests: 0 };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (
      labels: unknown,
      obstacles: unknown,
      region: unknown,
      budget: unknown,
      memo: { work: number; spared?: number } | null,
      also: unknown
    ) => {
      // A pass given nothing to go on from is given an empty memo, which changes no spot and counts its looking.
      const counted = memo ?? actual.clearMemo();
      const looked = () => counted.work - (counted.spared ?? 0);
      const before = looked();
      const out = actual.clearLabels(labels, obstacles, region, budget, counted, also);
      step.calls++;
      step.tests += looked() - before;
      return out;
    },
  };
});
measureTextLikeABrowser();

type Json = any;
type XY = [number, number];

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
// Each link side reads its own series: wide value labels ("553.2 Mb/s") as
// a rule, and narrower and wider ones by name (`values`).
const series = [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [553.2e6, 553.2e6] },
      { name: 'out', type: FieldType.number, values: [259e6, 259e6] },
      { name: 'small', type: FieldType.number, values: [3.2e6, 3.2e6] },
      { name: 'big', type: FieldType.number, values: [1.2e9, 1.2e9] },
      { name: 'tiny', type: FieldType.number, values: [12e3, 12e3] },
      { name: 'huge', type: FieldType.number, values: [999e9, 999e9] },
    ],
  }),
];

interface Trunks {
  a: XY;
  z: XY;
  // one link for each Link Offset
  offsets: number[];
  // with data the value labels are wide; without, they read "n/a"
  data?: boolean;
  // the series the A and the Z side of every link read, when not `in` and `out`
  values?: [string, string];
  // the link font size, when not 8
  font?: number;
  // the port labels are `${port}${n}` at A and `${port}${n}z` at Z
  port?: string;
  // or a name for each link, by its place in `offsets`, with `z` after it at Z
  ports?: string[];
  // the anchor of Z a link ends at, when not its centre: its line then runs at an angle to the others
  zAnchor?: Record<number, Anchor>;
  // the links drawn from Z to A, by their place in `offsets`
  reversed?: number[];
  // where each link ends, when not at Z: a node of its own, by its place in `offsets`
  ends?: Record<number, Node>;
  // the links that have port labels, by their place in `offsets`: all of them when not given
  labelled?: number[];
  // the one end they have them at, when not both
  labelledAt?: 'A' | 'Z';
  // Z is a connection node (a VIA point): the links that end there are one link to the panel
  via?: boolean;
  // the waypoints of a link, by its place in `offsets`
  waypoints?: Record<number, XY[]>;
  // the Port Label Distance of every label, in percent of its link, when not 0
  portOffset?: number;
}
// Links from A to Z side by side, each with a port label at both ends.
const trunks = (map: Trunks): Weathermap => {
  const { a, z, offsets, data = true, port = 'Eth-Trunk', reversed = [], ends = {}, labelled } = map;
  const nameOf = (k: number) => map.ports?.[k] ?? `${port}${k + 1}`;
  const na: Node = generateBasicNode('A', a, theme);
  const nz: Node = generateBasicNode('Z', z, theme);
  nz.isConnection = Boolean(map.via);
  const links: Link[] = offsets.map((offset, k) => {
    const far = ends[k] ?? nz;
    const back = reversed.includes(k);
    const l = generateBasicLink(back ? [far, na] : [na, far]);
    l.id = `trunk-${k + 1}`;
    const [atA, atZ] = back ? (['Z', 'A'] as const) : (['A', 'Z'] as const);
    const named = !labelled || labelled.includes(k);
    l.sides[atA] = {
      ...l.sides[atA],
      anchor: Anchor.Center,
      ...(named && map.labelledAt !== 'Z' ? { portLabel: nameOf(k) } : {}),
      ...(map.portOffset ? { portLabelOffset: map.portOffset } : {}),
    };
    l.sides[atZ] = {
      ...l.sides[atZ],
      anchor: map.zAnchor?.[k] ?? Anchor.Center,
      ...(named && map.labelledAt !== 'A' ? { portLabel: `${nameOf(k)}z` } : {}),
      ...(map.portOffset ? { portLabelOffset: map.portOffset } : {}),
    };
    if (data) {
      l.sides.A = { ...l.sides.A, query: map.values?.[0] ?? 'in', bandwidth: 1e9 };
      l.sides.Z = { ...l.sides.Z, query: map.values?.[1] ?? 'out', bandwidth: 1e9 };
    }
    // A link drawn the other way is moved the other way by the same offset.
    l.linkOffset = back ? -offset : offset;
    if (map.waypoints?.[k]) {
      l.waypoints = map.waypoints[k].map(([x, y]) => ({ x, y }));
    }
    na.anchors[Anchor.Center].numLinks++;
    far.anchors[Anchor.Center].numLinks++;
    return l;
  });
  const nodes = [na, nz, ...Object.values(ends)];
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 900, height: 700 };
  wm.settings.fontSizing.link = map.font ?? 8;
  return wm;
};
// A and Z `length` apart round the middle of the map, Z at `degrees` from A (0: to the right, 90: below).
const ends = (length: number, degrees: number): { a: XY; z: XY } => {
  const r = (degrees * Math.PI) / 180;
  const [dx, dy] = [(Math.cos(r) * length) / 2, (Math.sin(r) * length) / 2];
  return { a: [Math.round(450 - dx), Math.round(350 - dy)], z: [Math.round(450 + dx), Math.round(350 + dy)] };
};

// Several groups of links on one map, each with its own nodes.
const together = (groups: Array<[string, Trunks]>): Weathermap => {
  const wm = trunks(groups[0][1]);
  wm.nodes = [];
  wm.links = [];
  groups.forEach(([name, map]) => {
    const part = trunks(map);
    part.links.forEach((l) => (l.id = `${name}-${l.id}`));
    part.nodes.forEach((n) => (n.id = `${name}-${n.id}`));
    part.links.forEach((l) => l.nodes.forEach((n) => (n.id = `${name}-${n.id}`)));
    wm.nodes.push(...part.nodes);
    wm.links.push(...part.links);
  });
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

// Where every link label is drawn, by its name.
const spots = (container: HTMLElement): Record<string, string> =>
  Object.fromEntries(
    labelBoxes(mapSvg(container)!)
      .filter((b) => b.kind === 'value' || b.kind === 'port')
      .map((b) => [b.key, b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ')])
  );
// `problems`: the labels that overlap, and the lines through a label
// (labelProblems); `byLine`: each port label with the lines it is read by
// (portLabelsByLine).
interface Drawn {
  stacks: PortLabelStack[];
  spots: Record<string, string>;
  problems: string[];
  byLine: PortLabelByLine[];
}
const read = (container: HTMLElement): Drawn => {
  const svg = mapSvg(container)!;
  return {
    stacks: portLabelStacks(svg),
    spots: spots(container),
    problems: labelProblems(svg).map((p) => p.key),
    byLine: portLabelsByLine(svg),
  };
};
const drawn = (wm: Weathermap): Drawn => {
  const { container } = render(<WeathermapPanel {...propsOf(wm)} />);
  try {
    return read(container);
  } finally {
    cleanup();
  }
};
// The port labels with their own line through their text, and the ones
// nearer another link's line than their own.
const struck = (labels: PortLabelByLine[]) =>
  labels.filter((l) => l.struck > 0.5).map((l) => `${l.key}: its own line is ${l.struck.toFixed(1)} px into its text`);
const byAnotherLine = (labels: PortLabelByLine[]) =>
  labels
    .filter((l) => !(l.own < l.other))
    .map((l) => `${l.key}: ${l.own.toFixed(1)} px from its own line, ${l.other.toFixed(1)} from another`);
const outOfOrder = (stacks: PortLabelStack[]) =>
  stacks
    .filter((s) => !s.inOrder)
    .map((s) => `${s.labels.join(' over ')} at ${s.node}: lines ${s.lines.toFixed(1)}, texts ${s.texts.toFixed(1)}`);
const at = (stacks: PortLabelStack[], node: string) => stacks.filter((s) => s.node === node);

// A saved panel, drawn as a viewer sees it with the corpus data.
const DARK = createTheme({ colors: { mode: 'dark' } });
const drawnSaved = async (options: Json) => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...savedMapProps(options, 1000, 700)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container)!;
    const middleY = (text: string) => {
      const box = labelBoxes(svg).find((b) => b.kind === 'port' && b.text === text)!;
      return box.corners.reduce((s, c) => s + c.y, 0) / box.corners.length;
    };
    return { stacks: portLabelStacks(svg), lines: portLabelLines(svg), inks: linkInks(svg), middleY };
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};
const wanDemo = (): Json => savedMapsAtOwnSizes().find((m) => m.name === 'demo/wm-wan-utilization.json')!.panel;

describe('the WAN utilization demo: the trunks between CORE-A and CORE-B (#722)', () => {
  test('"Eth-Trunk1" is above trunk 1 and "Eth-Trunk2" below trunk 2: each label by its own line', async () => {
    const map = await drawnSaved(corpusOptions(wanDemo()));
    expect(outOfOrder(map.stacks)).toEqual([]);
    // Guard: the two labels are a stack at CORE-A.
    expect(at(map.stacks, 'CORE-A').map((s) => s.labels)).toEqual([['port "Eth-Trunk1"', 'port "Eth-Trunk2"']]);
    // The trunks are level: trunk 1 above trunk 2.
    const [trunk1, trunk2] = map.inks.filter((l) => l.name.startsWith('link "CORE-A–CORE-B"')).map((l) => l.path[0].y);
    expect(trunk1).toBeLessThan(trunk2);
    expect(map.middleY('Eth-Trunk1')).toBeLessThan(trunk1);
    expect(map.middleY('Eth-Trunk2')).toBeGreaterThan(trunk2);
    // And each is nearer its own trunk than the other.
    const trunkLabels = map.lines.filter((l) => /Eth-Trunk/.test(l.key));
    expect(trunkLabels).toHaveLength(2);
    expect(trunkLabels.filter((l) => !(l.own < l.other)).map((l) => l.key)).toEqual([]);
  });

  test('with port labels at CORE-B too: both ends read in the order of the trunks', async () => {
    const panel = wanDemo();
    const options = corpusOptions(panel);
    options.weathermap.links
      .filter((l: Json) => /^link-core-a<->core-b\//.test(l.id))
      .forEach((l: Json) => (l.sides.Z.portLabel = `${l.sides.A.portLabel}-B`));
    const map = await drawnSaved(options);
    expect(outOfOrder(map.stacks)).toEqual([]);
    expect(at(map.stacks, 'CORE-A')).toHaveLength(1);
    expect(at(map.stacks, 'CORE-B').map((s) => s.labels)).toEqual([['port "Eth-Trunk1-B"', 'port "Eth-Trunk2-B"']]);
    const trunkLabels = map.lines.filter((l) => /Eth-Trunk/.test(l.key));
    expect(trunkLabels).toHaveLength(4);
    expect(trunkLabels.filter((l) => !(l.own < l.other)).map((l) => l.key)).toEqual([]);
  });
});

// Maps the rule leaves alone.
const controls: Record<string, () => Trunks> = {
  // 40 px apart: each label has room beside its own line.
  wide: () => ({ ...ends(200, 0), offsets: [-20, 20] }),
  wideUpright: () => ({ ...ends(200, 270), offsets: [-20, 20], data: false }),
  // 6 px apart, the second link alone labelled: its label starts past the first link's line.
  close: () => ({ ...ends(200, 0), offsets: [-3, 3], labelled: [1] }),
  // Two links that leave A together for two nodes, 34 px apart.
  fan: () => ({ ...ends(200, 0), offsets: [0, 0], ends: { 1: generateBasicNode('Y', [552, 384], theme) } }),
  // 11 px apart, the second link alone labelled, short port labels: the same.
  lone: () => ({ ...ends(200, 0), offsets: [-5.5, 5.5], port: 'Gi', labelled: [1] }),
  // 14 px apart: the value labels cover each other and part along the links,
  // one of them to where the second port label would go below its line.
  snug: () => ({ ...ends(200, 0), offsets: [-7, 7] }),
  // Three links 19 px apart: no room between two lines for the middle link's
  // port label beside the value labels there.
  tight: () => ({ ...ends(200, 0), offsets: [-19, 0, 19] }),
};

describe('two and three links side by side, in any direction', () => {
  // Each of these was out of order at one end at least.
  const named: Array<[string, Trunks]> = [
    ['level, left to right', { ...ends(200, 0), offsets: [-10, 10] }],
    ['level, right to left', { ...ends(260, 180), offsets: [-10, 10], data: false }],
    ['upright, top to bottom', { ...ends(200, 90), offsets: [-10, 10], data: false }],
    ['upright, bottom to top', { ...ends(200, 270), offsets: [-10, 10], data: false }],
    ['steep, down and left', { ...ends(150, 105), offsets: [-10, 10], port: 'Gi' }],
    ['steep, up and right', { ...ends(150, 285), offsets: [-10, 10], port: 'Gi' }],
    ['slanted, up and left', { ...ends(150, 210), offsets: [-10, 10], port: 'Gi', data: false }],
    ['slanted, up and right', { ...ends(150, 330), offsets: [-10, 10], port: 'Gi', data: false }],
    ['level, 11 px apart, short value labels', { ...ends(200, 0), offsets: [-5.5, 5.5], data: false }],
    [
      'level, 11 px apart, one link drawn from Z to A, a short label and a long one',
      {
        ...ends(200, 0),
        offsets: [-5.5, 5.5],
        data: false,
        reversed: [0],
        ports: ['Gi1', 'HundredGigE0/0/2'],
      },
    ],
    ['upright, 11 px apart, one link drawn from Z to A', { ...ends(200, 90), offsets: [-5.5, 5.5], reversed: [0] }],
    // Long port labels on a short link: one of them comes out of order only
    // once another has been placed again, and is placed again after it.
    [
      'level, 150 px long, 18 px apart, long port labels',
      { ...ends(150, 0), offsets: [-9, 9], port: 'HundredGigE0/0/' },
    ],
    [
      'upright, the second link to the top of Z: lines that are not parallel',
      { ...ends(160, 90), offsets: [-5.5, 5.5], data: false, zAnchor: { 1: Anchor.Top } },
    ],
    // Three links 19 px apart leave the middle one's label room by its own
    // line only where the value labels are short and the port labels too.
    ['three links, slanted', { ...ends(150, 195), offsets: [-19, 0, 19], port: 'Gi', data: false }],
    ['three links, steep', { ...ends(150, 255), offsets: [-19, 0, 19], port: 'Gi', data: false }],
  ];
  test.each(named)('%s: the labels at each node are in the order of the lines', (_name, map) => {
    const { stacks, spots: labels } = drawn(trunks(map));
    expect(outOfOrder(stacks)).toEqual([]);
    // Guard: every link has its port label drawn at both nodes.
    expect(Object.keys(labels).filter((key) => key.startsWith('port '))).toHaveLength(2 * map.offsets.length);
  });

  test('one link drawn from Z to A: its Z label is in order with the other link’s A label', () => {
    const map: Trunks = { ...ends(200, 0), offsets: [-10, 10], reversed: [1] };
    const { stacks } = drawn(trunks(map));
    expect(outOfOrder(stacks)).toEqual([]);
    expect(at(stacks, 'A').map((s) => s.labels)).toEqual([['port "Eth-Trunk1"', 'port "Eth-Trunk2"']]);
    expect(at(stacks, 'Z').map((s) => s.labels)).toEqual([['port "Eth-Trunk1z"', 'port "Eth-Trunk2z"']]);
  });

  // Every 15 degrees, three lengths, long and short port labels, wide and
  // narrow value labels: 288 maps of each. Of every map: how many stacks are
  // out of order, how many port labels are not nearer their own line than
  // another, and how many have their own line through their text.
  interface Angle {
    name: string;
    wrong: number;
    byAnother: number;
    struck: number;
    stacks: number;
  }
  const everyAngle = (offsets: number[], values?: [string, string]): Angle[] => {
    const maps: Angle[] = [];
    for (const port of ['Eth-Trunk', 'Gi']) {
      for (const data of [true, false]) {
        for (const length of [150, 200, 260]) {
          for (let degrees = 0; degrees < 360; degrees += 15) {
            const { stacks, byLine } = drawn(trunks({ ...ends(length, degrees), offsets, data, port, values }));
            maps.push({
              name: `${port}, ${data ? 'data' : 'no data'}, ${length} px at ${degrees}°`,
              wrong: outOfOrder(stacks).length,
              byAnother: byAnotherLine(byLine).length,
              struck: struck(byLine).length,
              stacks: stacks.length,
            });
          }
        }
      }
    }
    return maps;
  };
  // The maps with more of something than on 1.8.9, which had `before` of it: a digit for each map, in the order drawn.
  const moreThan = (maps: Angle[], what: 'wrong' | 'byAnother' | 'struck', before: string) =>
    maps.flatMap((m, k) => (m[what] > +before[k] ? [`${m.name}: ${m[what]}, was ${before[k]}`] : []));
  // As 1.8.9 drew each set.
  const BEFORE = {
    two: {
      byAnother:
        '202222111110101111122220202222101110100111111210201111211110100001211111200220001100100110002200200110100100100110101100200001210000200001210000211111221111110001221110210022211001110011222111222222211111111111222222220001220001221011221011222222211111111111222222222222211111111111222222',
      struck:
        '000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000001100000000001000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
    },
    close: {
      wrong:
        '210000000001100000000000210001100001100000100001210000000001100000010001200000200001100001200000110001210001100000200000220001000001220000010002111010002000100010001011210000000000100100000011000000000000000000000000211220012111201100001220000000000000000000000000000000000000000000000000',
      byAnother:
        '222222111111200001122221212112100001210000111111211000000021200000011111200220200102200101202200210111210001200001201101220001000001220000010002111010002000200010001011210000000000200100000011000000000000000000000000211220012111201100001220000000000000000000000000000000000000000000000000',
      struck:
        '000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
    },
    three: {
      wrong:
        '200000000000000000000000200000000000000000000000200000000000000000000000200000000000000000000000200000100000000000100000200000000000200000000000210000010001000000010001210000000001000100000001000000000000000000000000210000010002210001010001000000000000000000000000000000000000000000000000',
      byAnother:
        '224444322221112222344442234433312212111121333433232322212111111111233322222442212211111221224422222332211111111111223322222222211111211111222222222222221121111111222222232233212112111211232233222222211111111111222222222222221112221112222222222222211111111111222222222222211111111111222222',
      struck:
        '000000000000000000000000000000000000000000000000000000000000000010010000000000000000000000000000000000000000000000000000000100000000000001010000000000000000000000001000002100000010002200000210000000000000000000000000000000001000000000001000000000000000000000000000000000000000000000000000',
    },
  };

  test('two links 20 px apart, at every angle: no stack is out of order, and no map has a label further from its own line', () => {
    const maps = everyAngle([-10, 10]);
    expect(maps.filter((m) => m.wrong > 0).map((m) => m.name)).toEqual([]);
    // Guard: the maps do have stacks, two on most of them.
    expect(maps.reduce((n, m) => n + m.stacks, 0)).toBeGreaterThan(400);
    expect(maps).toHaveLength(BEFORE.two.struck.length);
    expect(moreThan(maps, 'byAnother', BEFORE.two.byAnother)).toEqual([]);
    expect(moreThan(maps, 'struck', BEFORE.two.struck)).toEqual([]);
  });

  // 10 px apart, with a narrow value label at one end of each link and a
  // wide one at the other: a label has room on the far side of its line at
  // one end and not at the other. Placed there regardless, its own line ran
  // through its text on two of these maps.
  test('two links 10 px apart, at every angle: no map has more out of order, or a label further from its own line', () => {
    const maps = everyAngle([-5, 5], ['small', 'big']);
    expect(maps).toHaveLength(BEFORE.close.struck.length);
    expect(moreThan(maps, 'wrong', BEFORE.close.wrong)).toEqual([]);
    expect(moreThan(maps, 'byAnother', BEFORE.close.byAnother)).toEqual([]);
    expect(moreThan(maps, 'struck', BEFORE.close.struck)).toEqual([]);
    // Guard: the rule does bring most of them into order (72 of the maps had a stack out of order).
    expect(maps.filter((m) => m.wrong > 0).length).toBeLessThan(20);
  });

  // Three links 19 px apart have no clear spot by its own line for the
  // middle link's label on most of these maps, and those are drawn as before
  // (see "drawn as before" below). 29 of the maps had a stack out of order;
  // the ones with room are in order now.
  test('three links 19 px apart, at every angle: no map has more out of order, or a label further from its own line', () => {
    const maps = everyAngle([-19, 0, 19]);
    expect(maps).toHaveLength(BEFORE.three.struck.length);
    expect(moreThan(maps, 'wrong', BEFORE.three.wrong)).toEqual([]);
    expect(moreThan(maps, 'byAnother', BEFORE.three.byAnother)).toEqual([]);
    expect(moreThan(maps, 'struck', BEFORE.three.struck)).toEqual([]);
    expect(maps.reduce((n, m) => n + m.stacks, 0)).toBeGreaterThan(1000);
    // Guard: fewer of them have a stack out of order than the 29 that had.
    expect(maps.filter((m) => m.wrong > 0).length).toBeLessThan(29);
  });
});

describe('a port label is by its own line, whatever the other link has', () => {
  // Only the second link has port labels: no stack to be out of order, and
  // its label was lifted past the first link's line all the same. On the
  // third map it was then put between the two lines, nearer the first
  // link's than its own.
  test.each([
    ['level', { ...ends(200, 0), offsets: [-10, 10], labelled: [1] }],
    ['upright', { ...ends(200, 90), offsets: [-10, 10], labelled: [1], data: false }],
    ['slanted, 22 px apart', { a: [404, 295], z: [496, 405], offsets: [-11, 11], labelled: [1], port: 'Gi' }],
  ] as Array<[string, Trunks]>)('%s: the one labelled link of a pair', (_name, map) => {
    const { byLine } = drawn(trunks(map));
    const port = map.port ?? 'Eth-Trunk';
    expect(byLine.map((l) => l.key)).toEqual([`port "${port}2"`, `port "${port}2z"`]);
    // The middle of its text is nearer its own line than the other link's.
    expect(byAnotherLine(byLine)).toEqual([]);
    expect(struck(byLine)).toEqual([]);
  });

  // A label that is in order on the far side of its line is not in order
  // anywhere on that side: lifted only as far as clears the value labels, it
  // was drawn on its own line, which nothing else keeps a label off (a
  // label's own link is no obstacle to it). It starts as far beyond the line
  // as it is laid out before it.
  test.each([
    [
      'two links 10 px apart, a narrow value label at A and a wide one at Z',
      { a: [346, 399], z: [554, 301], offsets: [-5, 5], port: 'Gi', values: ['small', 'big'] },
    ],
    [
      'two links 20 px apart, up and to the right',
      { ...ends(200, 315), offsets: [-10, 10], port: 'Gi', values: ['small', 'big'] },
    ],
    [
      'two links 13 px apart, both drawn from Z to A: a label that was in order and clear of its line',
      { a: [355, 295], z: [545, 405], offsets: [-5, 8], port: 'Gi', reversed: [0, 1], values: ['tiny', 'huge'] },
    ],
  ] as Array<[string, Trunks]>)('%s: no label has its own line through its text', (_name, map) => {
    const { byLine, stacks, problems } = drawn(trunks(map));
    expect(struck(byLine)).toEqual([]);
    // Guard: all four labels are drawn, and the map is in order with no label on anything.
    expect(byLine).toHaveLength(4);
    expect(outOfOrder(stacks)).toEqual([]);
    expect(problems).toEqual([]);
  });

  // The second link's label makes way for the first link's, which is then
  // placed again: so is the second's, back by its own line, as near it as
  // the first link's label is to its line.
  test('both labels of a pair are placed again: neither is left where it made way for the other', () => {
    const { byLine, stacks, problems } = drawn(trunks({ ...ends(150, 180), offsets: [-9, 9], port: 'Gi' }));
    expect(byLine).toHaveLength(4);
    const own = byLine.map((l) => l.own);
    expect(Math.max(...own) - Math.min(...own)).toBeLessThan(0.5);
    expect(byAnotherLine(byLine)).toEqual([]);
    expect(outOfOrder(stacks)).toEqual([]);
    expect(problems).toEqual([]);
  });

  // Three links from a node to one connection node are one link to the
  // panel, so the line of one through a label of another is no problem to
  // the clearance step, and none to the check that weighs the rule unless
  // it looks for it. Each map lists the lines through labels it had on
  // 1.8.9 (through value labels: the step does not see those either); with
  // the rule it had more.
  test.each([
    [
      'a waypoint on the first link, a line through a port label',
      { 0: [[390, 300]] },
      ['link "A–A" #2 × value "n/a" #3', 'link "A–A" #3 × value "n/a" #2', 'link "A–A" × value "n/a" #3'],
    ],
    [
      'a waypoint on the first link, nearer the others',
      { 0: [[430, 300]] },
      [
        'link "A–A" #2 × value "n/a"',
        'link "A–A" #3 × value "n/a"',
        'link "A–A" #3 × value "n/a" #2',
        'link "A–A" × value "n/a" #2',
      ],
    ],
    [
      'a waypoint on the middle link, a line through a value label',
      { 1: [[450, 325]] },
      [
        'link "A–A" #2 × value "n/a"',
        'link "A–A" #3 × port "HundredGigE0/0/2"',
        'link "A–A" #3 × value "n/a" #2',
        'link "A–A" × value "n/a" #2',
      ],
    ],
  ] as Array<[string, Record<number, XY[]>, string[]]>)(
    'three links to one connection node, %s: no line through a label that had none',
    (_name, waypoints, before) => {
      const map: Trunks = {
        a: [450, 273],
        z: [450, 428],
        offsets: [-11, 0, 11],
        via: true,
        waypoints,
        data: false,
        port: 'HundredGigE0/0/',
      };
      const { problems, byLine } = drawn(trunks(map));
      expect(problems.filter((key) => !before.includes(key))).toEqual([]);
      // Guard: the three port labels at A are drawn (a connection node has none).
      expect(byLine.map((l) => l.key)).toEqual([1, 2, 3].map((n) => `port "HundredGigE0/0/${n}"`));
    }
  );
});

// Where 1.8.9 drew every link label of each control map.
const AS_BEFORE: Record<keyof typeof controls, Record<string, string>> = {
  wide: {
    'value "553  Mb/s"': '378.20,321.00 431.80,321.00 431.80,339.00 378.20,339.00',
    'value "553  Mb/s" #2': '378.20,361.00 431.80,361.00 431.80,379.00 378.20,379.00',
    'value "259  Mb/s"': '468.20,321.00 521.80,321.00 521.80,339.00 468.20,339.00',
    'value "259  Mb/s" #2': '468.20,361.00 521.80,361.00 521.80,379.00 468.20,379.00',
    'port "Eth-Trunk1"': '349.00,311.00 395.00,311.00 395.00,319.00 349.00,319.00',
    'port "Eth-Trunk1z"': '502.80,311.00 553.20,311.00 553.20,319.00 502.80,319.00',
    'port "Eth-Trunk2"': '364.75,351.00 410.75,351.00 410.75,359.00 364.75,359.00',
    'port "Eth-Trunk2z"': '484.85,351.00 535.25,351.00 535.25,359.00 484.85,359.00',
  },
  wideUpright: {
    'value "n/a"': '416.40,386.00 443.60,386.00 443.60,404.00 416.40,404.00',
    'value "n/a" #2': '456.40,386.00 483.60,386.00 483.60,404.00 456.40,404.00',
    'value "n/a" #3': '416.40,296.00 443.60,296.00 443.60,314.00 416.40,314.00',
    'value "n/a" #4': '456.40,296.00 483.60,296.00 483.60,314.00 456.40,314.00',
    'port "Eth-Trunk1"': '413.60,451.00 413.60,405.00 421.60,405.00 421.60,451.00',
    'port "Eth-Trunk1z"': '406.40,297.20 406.40,246.80 414.40,246.80 414.40,297.20',
    'port "Eth-Trunk2"': '446.40,439.00 446.40,393.00 454.40,393.00 454.40,439.00',
    'port "Eth-Trunk2z"': '446.40,311.40 446.40,261.00 454.40,261.00 454.40,311.40',
  },
  close: {
    'value "553  Mb/s"': '378.20,338.00 431.80,338.00 431.80,356.00 378.20,356.00',
    'value "553  Mb/s" #2': '378.20,357.00 431.80,357.00 431.80,375.00 378.20,375.00',
    'value "259  Mb/s"': '468.20,338.00 521.80,338.00 521.80,356.00 468.20,356.00',
    'value "259  Mb/s" #2': '468.20,357.00 521.80,357.00 521.80,375.00 468.20,375.00',
    'port "Eth-Trunk2"': '364.75,328.00 410.75,328.00 410.75,336.00 364.75,336.00',
    'port "Eth-Trunk2z"': '484.85,328.00 535.25,328.00 535.25,336.00 484.85,336.00',
  },
  fan: {
    'value "553  Mb/s"': '378.20,331.68 431.80,331.68 431.80,349.68 378.20,349.68',
    'value "553  Mb/s" #2': '377.97,355.00 431.57,355.00 431.57,373.00 377.97,373.00',
    'value "259  Mb/s"': '468.20,341.00 521.80,341.00 521.80,359.00 468.20,359.00',
    'value "259  Mb/s" #2': '469.65,365.65 523.25,365.65 523.25,383.65 469.65,383.65',
    'port "Eth-Trunk1"': '432.80,327.60 478.80,327.60 478.80,335.60 432.80,335.60',
    'port "Eth-Trunk1z"': '484.85,331.00 535.25,331.00 535.25,339.00 484.85,339.00',
    'port "Eth-Trunk2"': '370.58,309.17 415.94,316.80 414.61,324.69 369.25,317.06',
    'port "Eth-Trunk2z"': '493.91,387.40 543.61,395.76 542.29,403.65 492.59,395.29',
  },
  lone: {
    'value "553  Mb/s"': '380.95,327.00 434.55,327.00 434.55,345.00 380.95,345.00',
    'value "553  Mb/s" #2': '378.20,349.50 431.80,349.50 431.80,367.50 378.20,367.50',
    'value "259  Mb/s"': '468.20,332.50 521.80,332.50 521.80,350.50 468.20,350.50',
    'value "259  Mb/s" #2': '468.20,351.50 521.80,351.50 521.80,369.50 468.20,369.50',
    'port "Gi2"': '364.75,325.50 379.95,325.50 379.95,333.50 364.75,333.50',
    'port "Gi2z"': '515.65,370.50 535.25,370.50 535.25,378.50 515.65,378.50',
  },
  snug: {
    'value "553  Mb/s"': '378.20,334.00 431.80,334.00 431.80,352.00 378.20,352.00',
    'value "553  Mb/s" #2': '378.20,353.00 431.80,353.00 431.80,371.00 378.20,371.00',
    'value "259  Mb/s"': '468.20,334.00 521.80,334.00 521.80,352.00 468.20,352.00',
    'value "259  Mb/s" #2': '468.20,353.00 521.80,353.00 521.80,371.00 468.20,371.00',
    'port "Eth-Trunk1"': '349.00,324.00 395.00,324.00 395.00,332.00 349.00,332.00',
    'port "Eth-Trunk1z"': '502.80,324.00 553.20,324.00 553.20,332.00 502.80,332.00',
    'port "Eth-Trunk2"': '364.75,314.00 410.75,314.00 410.75,322.00 364.75,322.00',
    'port "Eth-Trunk2z"': '484.85,314.00 535.25,314.00 535.25,322.00 484.85,322.00',
  },
  tight: {
    'value "553  Mb/s"': '378.20,322.00 431.80,322.00 431.80,340.00 378.20,340.00',
    'value "553  Mb/s" #2': '378.20,341.00 431.80,341.00 431.80,359.00 378.20,359.00',
    'value "553  Mb/s" #3': '378.20,360.00 431.80,360.00 431.80,378.00 378.20,378.00',
    'value "259  Mb/s"': '468.20,322.00 521.80,322.00 521.80,340.00 468.20,340.00',
    'value "259  Mb/s" #2': '468.20,341.00 521.80,341.00 521.80,359.00 468.20,359.00',
    'value "259  Mb/s" #3': '468.20,360.00 521.80,360.00 521.80,378.00 468.20,378.00',
    'port "Eth-Trunk1"': '349.00,312.00 395.00,312.00 395.00,320.00 349.00,320.00',
    'port "Eth-Trunk1z"': '502.80,312.00 553.20,312.00 553.20,320.00 502.80,320.00',
    'port "Eth-Trunk2"': '364.75,302.00 410.75,302.00 410.75,310.00 364.75,310.00',
    'port "Eth-Trunk2z"': '484.85,302.00 535.25,302.00 535.25,310.00 484.85,310.00',
    'port "Eth-Trunk3"': '364.75,380.00 410.75,380.00 410.75,388.00 364.75,388.00',
    'port "Eth-Trunk3z"': '484.85,380.00 535.25,380.00 535.25,388.00 484.85,388.00',
  },
};

describe('a map with its port labels in order is drawn exactly as before', () => {
  test('links far enough apart for a label beside each line', () => {
    const level = drawn(trunks(controls.wide()));
    expect(level.stacks).toHaveLength(2);
    expect(outOfOrder(level.stacks)).toEqual([]);
    expect(level.spots).toEqual(AS_BEFORE.wide);
    const upright = drawn(trunks(controls.wideUpright()));
    expect(upright.stacks).toHaveLength(2);
    expect(outOfOrder(upright.stacks)).toEqual([]);
    expect(upright.spots).toEqual(AS_BEFORE.wideUpright);
  });

  test('lines too close for a label between them: a label that starts past the next line is lifted as it was', () => {
    expect(drawn(trunks(controls.close())).spots).toEqual(AS_BEFORE.close);
    expect(drawn(trunks(controls.lone())).spots).toEqual(AS_BEFORE.lone);
  });

  test('links that leave a node together for different nodes are no pair', () => {
    expect(drawn(trunks(controls.fan())).spots).toEqual(AS_BEFORE.fan);
  });

  // The other saved maps with stacked port labels: every one is in order, and
  // src/portLabelOrder.test.tsx checks each. These are the ones that were out
  // of order, all of them the WAN topology, and no other saved map changed.
});

// Being clear comes before being in order. On these maps the labels were
// out of order and none had a problem; in order, a value label would cover
// another, or a port label a value label.
describe('where the order would leave a label worse off, the map is drawn exactly as before', () => {
  test('lines 14 px apart: the port label below its line would have the spot a value label moves to', () => {
    const map = drawn(trunks(controls.snug()));
    expect(map.spots).toEqual(AS_BEFORE.snug);
    expect(map.problems).toEqual([]);
  });

  test('three links 19 px apart: the middle link’s port label has no clear spot by its own line', () => {
    const map = drawn(trunks(controls.tight()));
    expect(map.spots).toEqual(AS_BEFORE.tight);
    expect(map.problems).toEqual([]);
  });

  // The label that is worse off need not be right beside the one placed
  // again: a label of a link that passes there is weighed wherever it is
  // drawn, since it makes way along its link (the first map), and so is one
  // a little further off than the labels a pass moves first (the second).
  // In order, each of these maps had a label on another or a line through one.
  test.each([
    ['slanted, 12 px apart', { ...ends(200, 15), offsets: [-6, 6] }],
    ['upright, 10 px apart', { ...ends(200, 90), offsets: [-5, 5] }],
  ] as Array<[string, Trunks]>)('%s: a label made worse off further along the link counts too', (_name, map) => {
    const { problems, stacks, byLine } = drawn(trunks(map));
    expect(problems).toEqual([]);
    // Guard: all four port labels are drawn, and the pair is as it was, one stack out of order.
    expect(byLine).toHaveLength(4);
    expect(outOfOrder(stacks)).toHaveLength(1);
  });

  // A link the rule is left out for takes the links beside it with it. Left
  // in alone, the first link's label went past the second link's line here
  // to be in order with a label that was back where it started: 42 px from
  // its own line, 28 from the other.
  test('the rule left out for a link is left out for the links beside it: no label is placed in order with one that is not', () => {
    const { byLine, stacks, problems } = drawn(trunks({ ...ends(150, 195), offsets: [-7, 7], data: false }));
    expect(byLine).toHaveLength(4);
    expect(byAnotherLine(byLine)).toEqual([]);
    expect(outOfOrder(stacks)).toEqual([]);
    expect(problems).toEqual([]);
  });

  // Only the links where it costs a label are left as they were: the same
  // 14 px pair, with a pair 20 px apart 150 px above it on the same map.
  test('a pair with room and a pair without on one map: the first is in order, the second as before', () => {
    const snug = trunks(controls.snug());
    const roomy = trunks({ a: [350, 200], z: [550, 200], offsets: [-10, 10], port: 'Gi' });
    roomy.links.forEach((l) => (l.id = `roomy-${l.id}`));
    const wm: Weathermap = { ...snug, nodes: [...snug.nodes, ...roomy.nodes], links: [...snug.links, ...roomy.links] };
    const map = drawn(wm);
    // The 14 px pair is drawn first: its labels have the names they have alone.
    expect(Object.fromEntries(Object.keys(AS_BEFORE.snug).map((key) => [key, map.spots[key]]))).toEqual(AS_BEFORE.snug);
    const gi = map.stacks.filter((s) => s.labels.every((l) => l.includes('Gi')));
    expect(gi).toHaveLength(2);
    expect(outOfOrder(gi)).toEqual([]);
    expect(map.problems).toEqual([]);
  });
});

describe('the layout kept from render to render knows which links run side by side', () => {
  afterEach(cleanup);

  // Two nodes at one place, Z and its twin: a link to each from A is drawn
  // on the lines of a parallel pair, but joins other nodes. Moving the
  // second link from the twin to Z changes no line, node or label: only
  // which links are a pair.
  const twin = () => generateBasicNode('Z', ends(200, 0).z, theme);
  const apart = (): Weathermap => trunks({ ...ends(200, 0), offsets: [-10, 10], ends: { 1: twin() } });
  const paired = (): Weathermap => {
    const wm = trunks({ ...ends(200, 0), offsets: [-10, 10] });
    wm.nodes.push(twin());
    return wm;
  };

  test('a link moved onto the node its neighbour ends at: the labels are placed again, as a new panel places them', () => {
    step.calls = 0;
    const { container, rerender } = render(<WeathermapPanel {...propsOf(apart())} />);
    const calls = step.calls;
    const first = spots(container);
    rerender(<WeathermapPanel {...propsOf(paired())} />);
    expect(step.calls).toBeGreaterThan(calls);
    const now = spots(container);
    expect(outOfOrder(portLabelStacks(mapSvg(container)!))).toEqual([]);
    // Guard: as two links to two nodes the labels were placed otherwise.
    expect(now).not.toEqual(first);
    cleanup();
    const fresh = render(<WeathermapPanel {...propsOf(paired())} />);
    expect(now).toEqual(spots(fresh.container));
  });

  // The map with other values in the same series: every label that reads one of them is another width.
  const withData = (wm: Weathermap, values: Record<string, number>) => {
    const props = propsOf(wm);
    const fields = series[0].fields.map((f) => ({
      name: f.name,
      type: f.type,
      values: f.name in values ? [values[f.name], values[f.name]] : f.values,
    }));
    return { ...props, data: { ...props.data, series: [toDataFrame({ fields })] } } as typeof props;
  };
  const roomy: [string, Trunks] = ['roomy', { a: [150, 150], z: [350, 150], offsets: [-10, 10], port: 'Gi' }];
  const snug: [string, Trunks] = ['snug', { a: [150, 350], z: [350, 350], offsets: [-7, 7] }];
  const tight: [string, Trunks] = ['tight', { a: [500, 350], z: [700, 350], offsets: [-19, 0, 19] }];
  const mixed: [string, Trunks] = [
    'mixed',
    { a: [500, 150], z: [700, 150], offsets: [-5, 5], port: 'Gi', values: ['small', 'big'] },
  ];

  // A pair the rule holds for, a pair it is left out for (14 px apart) and
  // three links with no room (19 px apart) on one map: what the layout found
  // is kept from render to render, for each of the layouts the rule is
  // weighed by. A refresh that changes the width of value labels at each of
  // them draws what a new panel draws with that data.
  test('a refresh with wider and narrower value labels draws what a new panel draws', () => {
    const wm = together([roomy, snug, tight, mixed]);
    const then = withData(wm, {});
    const now = withData(wm, { in: 5.5e6, small: 123.4e9 });
    step.calls = 0;
    const { container, rerender } = render(<WeathermapPanel {...then} />);
    const first = spots(container);
    const calls = step.calls;
    rerender(<WeathermapPanel {...now} />);
    const refreshed = read(container);
    // Guard: the refresh did lay the labels out again, and they are elsewhere.
    expect(step.calls).toBeGreaterThan(calls);
    expect(refreshed.spots).not.toEqual(first);
    cleanup();
    const fresh = render(<WeathermapPanel {...now} />);
    expect(refreshed.spots).toEqual(spots(fresh.container));
    // And back again.
    fresh.rerender(<WeathermapPanel {...then} />);
    expect(spots(fresh.container)).toEqual(first);
    // Guard: the map has what it is here for: stacks in order (the roomy pair) and out of order (the tight three).
    expect(refreshed.stacks.length).toBeGreaterThan(8);
    expect(outOfOrder(refreshed.stacks).length).toBeGreaterThan(0);
    expect(outOfOrder(refreshed.stacks).length).toBeLessThan(refreshed.stacks.length);
  });

  // Maps whose labels are cleared more than once (each pass after the
  // first goes on from the first, and looks again at the labels by the ones
  // it holds where they were), with one link on its own far below. A
  // refresh that makes that link's value label wider looks for no spot at
  // all: the label meets nothing, and every pass of every layout looks in
  // what it found the time before, not the first pass only.
  test.each([
    ['a pair the rule is left out for', snug, 6],
    ['a pair it holds for', mixed, 4],
    [
      'a pair with short value labels',
      ['short', { a: [150, 350], z: [350, 350], offsets: [-5.5, 5.5], data: false }] as [string, Trunks],
      4,
    ],
  ])('%s: a refresh that changes one label far from it looks at no label again, in any pass', (_name, pair, passes) => {
    const lone: [string, Trunks] = [
      'lone',
      { a: [150, 600], z: [350, 600], offsets: [0], values: ['tiny', 'huge'], labelled: [] },
    ];
    const wm = together([pair, lone]);
    step.calls = step.tests = 0;
    const { container, rerender } = render(<WeathermapPanel {...withData(wm, {})} />);
    const first = spots(container);
    const { calls, tests } = step;
    rerender(<WeathermapPanel {...withData(wm, { tiny: 123.4e9 })} />);
    const now = spots(container);
    // Guard: the first render did look, in more passes than a layout's first two; the
    // refresh laid the map out as often, and only the one label is another.
    expect(calls).toBe(passes);
    expect(tests).toBeGreaterThan(1000);
    expect(step.calls - calls).toBe(calls);
    expect(Object.keys(first).filter((key) => now[key] === first[key])).toHaveLength(Object.keys(first).length - 1);
    expect(Object.keys(now).filter((key) => !(key in first))).toEqual(['value "123  Gb/s"']);
    expect(step.tests - tests).toBe(0);
  });

  test('a render with nothing new does not place them again', () => {
    const props = propsOf(paired());
    step.calls = 0;
    const { container, rerender } = render(<WeathermapPanel {...props} />);
    const calls = step.calls;
    expect(calls).toBeGreaterThan(0);
    const first = spots(container);
    rerender(<WeathermapPanel {...props} />);
    rerender(<WeathermapPanel {...propsOf(paired())} />);
    expect(step.calls).toBe(calls);
    expect(spots(container)).toEqual(first);
  });
});

describe('while a node is dragged', () => {
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => {
    cleanup();
    editing.mockRestore();
  });
  const nodeOf = (container: HTMLElement, label: string) =>
    Array.from(container.querySelectorAll('text'))
      .find((t) => t.textContent === label)!
      .closest('g')!;

  test('the labels of the links that move with it are in the order of their lines, and when it is dropped', () => {
    const props = propsOf(trunks({ ...ends(200, 0), offsets: [-10, 10] }));
    const { container } = render(<WeathermapPanel {...props} />);
    const from = nodeOf(container, 'Z').getAttribute('transform');
    step.calls = 0;
    fireEvent.mouseDown(nodeOf(container, 'Z'), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: 15, clientY: 0 });
    fireEvent.mouseMove(document, { clientX: 30, clientY: 0 });
    // Guard: the node is dragged, and the labels are held: not cleared on every move.
    expect(nodeOf(container, 'Z').getAttribute('transform')).not.toBe(from);
    expect(step.calls).toBe(0);
    const during = portLabelStacks(mapSvg(container)!);
    expect(during.length).toBeGreaterThan(0);
    expect(outOfOrder(during)).toEqual([]);
    fireEvent.mouseUp(document);
    expect(step.calls).toBeGreaterThan(0);
    expect(outOfOrder(portLabelStacks(mapSvg(container)!))).toEqual([]);
  });

  // Three links 19 px apart: the middle link's label has no clear spot by
  // its own line. It is lifted off the value labels as it was, not left on one.
  test('a label with no spot in order is not left on a value label', () => {
    const { container } = render(<WeathermapPanel {...propsOf(trunks(controls.tight()))} />);
    const from = nodeOf(container, 'Z').getAttribute('transform');
    fireEvent.mouseDown(nodeOf(container, 'Z'), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: -10, clientY: 0 });
    fireEvent.mouseMove(document, { clientX: -20, clientY: 0 });
    expect(nodeOf(container, 'Z').getAttribute('transform')).not.toBe(from);
    const svg = mapSvg(container)!;
    // Guard: all six port labels are drawn.
    expect(labelBoxes(svg).filter((b) => b.kind === 'port')).toHaveLength(6);
    expect(labelProblems(svg).map((p) => p.key)).toEqual([]);
    fireEvent.mouseUp(document);
  });

  // The problems the port labels have while Z is held `by` from where it was: with a value label, a node,
  // another label or another link's line, each by how deep (labelProblems). Of a map of several groups
  // (together), the Z of the first.
  const whileDragged = (map: Trunks | Weathermap, by: XY) => {
    const { container } = render(<WeathermapPanel {...propsOf('nodes' in map ? map : trunks(map))} />);
    const from = nodeOf(container, 'Z').getAttribute('transform');
    fireEvent.mouseDown(nodeOf(container, 'Z'), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: by[0], clientY: by[1] });
    const svg = mapSvg(container)!;
    const moved = nodeOf(container, 'Z').getAttribute('transform') !== from;
    const problems = labelProblems(svg).filter((p) => p.key.includes('port "'));
    const ports = labelBoxes(svg).filter((b) => b.kind === 'port').length;
    const stacks = portLabelStacks(svg);
    fireEvent.mouseUp(document);
    cleanup();
    return { moved, problems, ports, stacks };
  };

  // Four links, the last three with a port label at Z only. Nothing clears
  // the labels during a drag, so nothing weighed the rule there: it kept
  // "Eth-Trunk2z" in order, and "Eth-Trunk3z", which it did not place
  // itself, was left with no spot off the value labels of two links.
  test('a label the rule leaves no room for is not left on a value label: the links are drawn as before', () => {
    const map: Trunks = {
      a: [596, 389],
      z: [304, 311],
      offsets: [-24, -8, 8, 27],
      font: 10,
      data: false,
      labelled: [1, 2, 3],
      labelledAt: 'Z',
    };
    const { moved, problems, ports } = whileDragged(map, [14, 9]);
    expect(moved).toBe(true);
    expect(ports).toBe(3);
    expect(problems.filter((p) => p.key.includes('value "')).map((p) => `${p.key}: ${p.px.toFixed(1)} px`)).toEqual([]);
  });

  // Three links, the first two with port labels at both ends. At Z the
  // second link's label is on two value labels with the rule and without
  // it: no reason to give the rule up for the links, and at A the labels
  // stay in order and clear. Put back as #480 alone has them, "Eth-Trunk2"
  // was on two value labels at A as well, and out of order.
  test('a label that is on a value label without the rule too is no reason to leave the rule out', () => {
    const map: Trunks = {
      a: [531, 370],
      z: [369, 330],
      offsets: [-16, -1, 15],
      data: false,
      font: 10,
      labelled: [0, 1],
    };
    const { moved, problems, stacks } = whileDragged(map, [-16, -8]);
    expect(moved).toBe(true);
    expect(outOfOrder(stacks)).toEqual([]);
    expect(stacks.length).toBeGreaterThan(0);
    expect(problems.map((p) => p.key)).toEqual([
      'link "A–Z" × port "Eth-Trunk2z"',
      'port "Eth-Trunk2z" × value "n/a" #4',
      'port "Eth-Trunk2z" × value "n/a" #5',
    ]);
  });

  // Two groups 50 px apart, and the node of the first is dragged: the second
  // keeps still, and its labels the spots they were cleared to, which is not
  // where they are placed off the value labels. The rule placed the moving
  // "Eth-Trunk1" where that put no label, and it was drawn on the still
  // group's "Eth-Trunk1", all of it.
  test('a label placed again keeps clear of the labels of links that keep still, where those are drawn', () => {
    const groups: Array<[string, Trunks]> = [
      ['moved', { a: [591, 388], z: [309, 312], offsets: [-3, 3], font: 12, data: false, portOffset: -10 }],
      ['still', { a: [624, 443], z: [336, 337], offsets: [-18, 0, 18], font: 12, data: false, portOffset: -10 }],
    ];
    const { moved, problems, ports } = whileDragged(together(groups), [14, 9]);
    expect(moved).toBe(true);
    expect(ports).toBe(10);
    // The problems the port labels had on 1.8.9 (the two Z nodes are 20 px apart by then): none more.
    const before = [
      'link "A–Z" #4 × port "Eth-Trunk1z"',
      'link "A–Z" #5 × port "Eth-Trunk2" #2',
      'link "A–Z" × port "Eth-Trunk3"',
      'node "A" × port "Eth-Trunk3"',
      'node "Z" #2 × port "Eth-Trunk1z"',
      'node "Z" × port "Eth-Trunk1z"',
      'port "Eth-Trunk2" #2 × value "n/a" #4',
      'port "Eth-Trunk2" #2 × value "n/a" #5',
    ];
    expect(problems.filter((p) => !before.includes(p.key)).map((p) => `${p.key}: ${p.px.toFixed(1)} px`)).toEqual([]);
  });

  // Three more pairs of groups, each held to the problems its port labels
  // had on 1.8.9 (`before`). On the first the labels that move have a spot
  // in order clear of the still group's labels where those are drawn, and
  // take it: both stacks of the pair are in order (neither was). On the
  // second, with the rule weighed by whether a label is on something and
  // not by what it is on, the labels were 21 px deeper in things. On the
  // third a label in order had the edge of a still link's line in its text:
  // a line counts by its width.
  test.each([
    [
      'room beside the still labels',
      { a: [356, 346], z: [544, 354], offsets: [-8, 7], font: 9, port: 'Gi' },
      { a: [414, 341], z: [552, 457], offsets: [-18, 5, 23, 46], data: false, font: 9, labelled: [0, 2] },
      [8, -17],
      [
        'link "A–Z" #2 × port "Eth-Trunk3"',
        'link "A–Z" #4 × port "Eth-Trunk3"',
        'link "A–Z" #4 × port "Eth-Trunk3z"',
        'link "A–Z" × port "Eth-Trunk1"',
        'port "Eth-Trunk1" × value "259  Mb/s"',
        'port "Eth-Trunk3" × value "553  Mb/s" #2',
        'port "Eth-Trunk3" × value "n/a" #2',
        'port "Eth-Trunk3z" × value "n/a" #6',
        'port "Eth-Trunk3z" × value "n/a" #7',
      ],
    ],
    [
      'no room in order',
      { a: [535, 380], z: [365, 320], offsets: [-18, 1, 10], data: false, port: 'Gi', labelled: [1, 2] },
      { a: [552, 297], z: [356, 307], offsets: [-11, 15], data: false, labelled: [1], labelledAt: 'Z' },
      [13, -14],
      ['link "A–Z" #2 × port "Gi3z"', 'link "A–Z" #3 × port "Gi2"'],
    ],
    [
      'the edge of a line',
      { a: [513, 448], z: [387, 252], offsets: [-24, -4, 17], data: false, labelled: [1, 2], labelledAt: 'Z' },
      { a: [528, 280], z: [398, 518], offsets: [-18, -3, 21, 44], data: false, labelledAt: 'A' },
      [-25, -13],
      ['port "Eth-Trunk2" × value "n/a" #6'],
    ],
  ] as Array<[string, Trunks, Trunks, XY, string[]]>)(
    'a group dragged beside one that keeps still, %s: no label is on anything it was clear of',
    (name, moving, still, by, before) => {
      const { moved, problems, stacks } = whileDragged(
        together([
          ['moving', moving],
          ['still', still],
        ]),
        by
      );
      expect(moved).toBe(true);
      expect(problems.filter((p) => !before.includes(p.key)).map((p) => `${p.key}: ${p.px.toFixed(1)} px`)).toEqual([]);
      if (name === 'room beside the still labels') {
        expect(stacks).toHaveLength(4);
        expect(outOfOrder(stacks)).toEqual([]);
      }
    }
  );

  // mulberry32, as scripts/perf/large-map.js has it.
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // A group of two to four links side by side, at any angle and spacing, with port labels at some links
  // and one end or both, round the middle of the map or `off` from it.
  const anyGroup = (rand: () => number, off: XY = [0, 0]): Trunks => {
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const length = int(160, 320);
    const angle = rand() * 2 * Math.PI;
    const half = [(Math.cos(angle) * length) / 2, (Math.sin(angle) * length) / 2];
    const count = int(2, 4);
    const offsets: number[] = [];
    let at = -int(4, 12) * (count - 1);
    for (let k = 0; k < count; k++) {
      offsets.push(at);
      at += int(8, 26);
    }
    const some = offsets.map((_, k) => k).filter(() => rand() < 0.75);
    return {
      a: [Math.round(450 + off[0] - half[0]), Math.round(350 + off[1] - half[1])],
      z: [Math.round(450 + off[0] + half[0]), Math.round(350 + off[1] + half[1])],
      offsets,
      data: rand() < 0.4,
      font: int(8, 10),
      port: rand() < 0.6 ? 'Eth-Trunk' : 'Gi',
      labelled: some.length > 0 ? some : [0],
      labelledAt: ([undefined, 'A', 'Z'] as const)[int(0, 2)],
    };
  };

  // Fifty maps of two to four links side by side, at any angle and spacing,
  // with port labels at some links and one end or both, each dragged once
  // (a fixed seed: the same fifty every time). No map has a port label
  // deeper in anything than it was on 1.8.9, which is what each is held to;
  // with the rule unweighed, seven of them had (a label on a value label, or
  // on the line of the link beside its own).
  test('fifty random groups, dragged: no port label is deeper in a value label, a node, a label or a line than before', () => {
    const rand = seeded(2);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    // How deep the port labels of each map were in things on 1.8.9, in all, in px.
    const BEFORE = [
      0.0, 8.6, 0.0, 23.8, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 5.3, 0.0, 0.0, 0.0, 7.7, 3.4, 35.0, 10.0, 0.0,
      7.4, 0.0, 18.0, 3.6, 20.1, 0.0, 8.0, 1.7, 8.0, 11.4, 0.0, 49.0, 0.0, 12.0, 0.0, 4.3, 0.0, 0.0, 0.0, 0.0, 13.0,
      35.0, 0.0, 7.4, 0.0, 4.7, 0.0, 5.1,
    ];
    const deeper: string[] = [];
    let labels = 0;
    BEFORE.forEach((before, n) => {
      const map = anyGroup(rand);
      const { problems, ports } = whileDragged(map, [int(-25, 25), int(-25, 25)]);
      labels += ports;
      const depth = problems.reduce((sum, p) => sum + p.px, 0);
      if (depth > before + 0.5) {
        deeper.push(
          `map ${n}: ${problems.map((p) => `${p.key} ${p.px.toFixed(1)}`).join(', ')} (was ${before} px in all)`
        );
      }
    });
    expect(deeper).toEqual([]);
    // Guard: the maps have port labels, two or more each on average.
    expect(labels).toBeGreaterThan(2 * BEFORE.length);
  });

  // The same with a second group beside the first, 30 to 70 px off, that
  // keeps still while the first group's node is dragged: its port labels
  // are drawn where they were cleared to, and its lines are other lines to
  // the labels that move. Forty maps, held to 1.8.9 the same way; one of
  // them, clear on 1.8.9, had lines 17 px into a label placed in order.
  test('forty random groups dragged beside a group that keeps still: no port label is deeper in anything than before', () => {
    const rand = seeded(4);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    // How deep the port labels of each map were in things on 1.8.9, in all, in px.
    const BEFORE = [
      12.1, 21.9, 7.1, 61.2, 28.9, 123.5, 12.5, 24.0, 102.7, 7.7, 53.9, 57.1, 21.9, 121.6, 26.0, 24.9, 175.9, 0.0, 73.7,
      55.4, 22.3, 54.3, 21.9, 52.5, 20.5, 42.3, 31.4, 22.6, 5.3, 0.0, 18.7, 2.7, 7.4, 56.8, 0.0, 0.0, 9.2, 5.0, 36.1,
      18.8,
    ];
    const deeper: string[] = [];
    let labels = 0;
    BEFORE.forEach((before, n) => {
      const moving = anyGroup(rand);
      const turn = rand() * 2 * Math.PI;
      const far = int(30, 70);
      const still = anyGroup(rand, [Math.round(Math.cos(turn) * far), Math.round(Math.sin(turn) * far)]);
      // One link font for the map: the first group's.
      const wm = together([
        ['moving', moving],
        ['still', { ...still, font: moving.font }],
      ]);
      const { problems, ports } = whileDragged(wm, [int(-25, 25), int(-25, 25)]);
      labels += ports;
      const depth = problems.reduce((sum, p) => sum + p.px, 0);
      if (depth > before + 0.5) {
        deeper.push(
          `map ${n}: ${problems.map((p) => `${p.key} ${p.px.toFixed(1)}`).join(', ')} (was ${before} px in all)`
        );
      }
    });
    expect(deeper).toEqual([]);
    // Guard: the maps have port labels, four or more each on average.
    expect(labels).toBeGreaterThan(4 * BEFORE.length);
  });
});
