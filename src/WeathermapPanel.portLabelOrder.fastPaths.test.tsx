// The short cuts of the port label placement and of the rule for port
// labels beside parallel links (#722, orderFastPaths in the panel) change no
// label: each map is drawn with them and without them, on its first render
// and on a refresh that makes some value labels wider, and every value and
// port label is where the other drew it, to the last digit. This holds the
// panel to itself, not to where the labels are today, so a change to the
// layout does not touch it.
//
// The maps are seeded random maps with two or three links side by side 10
// to 18 px apart, as tight as the rule meets, and a map of the random-map
// tests (src/test/randomMaps.ts). On some of them a short cut made a little
// too short moved a label: one that weighs only the labels drawn elsewhere,
// not the ones beside them (seeds 3 and 5071), or one that drops the margin
// before a move starts (5081, 5197, 5293). The rest are the first forty
// seeds from 5000 with at most 12 nodes, to keep this quick.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import {
  createTheme,
  DataFrame,
  FieldType,
  getDefaultRelativeTimeRange,
  LoadingState,
  PanelProps,
  ThemeContext,
  toDataFrame,
} from '@grafana/data';
import { orderFastPaths, WeathermapPanel } from './WeathermapPanel';
import { labelBoxes, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { randomMap as testMap, randomMapProps, seeded } from './test/randomMaps';
import { getData, theme } from './testData';
import { Anchor, Link, Node, SimpleOptions } from './types';
import { clearOfBoxes, generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
  TooltipPlugin: () => null,
}));
// The work the short cuts spare, counted: the labels looked at by
// labelTrouble, and the boxes each move of a port label is checked against.
const work = { trouble: 0 };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    labelTrouble: (placed: unknown[], obstacles: unknown, only?: number[]) => {
      work.trouble += only ? only.length : placed.length;
      return actual.labelTrouble(placed, obstacles, only);
    },
  };
});
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return { ...actual, clearOfBoxes: jest.fn(actual.clearOfBoxes) };
});
jest.setTimeout(120000);
measureTextLikeABrowser();

const DARK = createTheme({ colors: { mode: 'dark' } });

// A seeded map of 4 to 36 nodes anywhere, with links between them: the
// first two or three side by side, and two in five of the rest, each group
// 10 to 18 px apart; port labels on some ends, values on most sides.
const tightMap = (seed: number): PanelProps<SimpleOptions> => {
  const rand = seeded(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const count = int(4, 36);
  const nodes: Node[] = Array.from({ length: count }, (_, k) => {
    const n = generateBasicNode(
      pick(['R', 'core-sw', 'EDGE-ROUTER-01', 'fw']) + k,
      [int(30, 1100), int(30, 700)],
      theme
    );
    n.id = `n${seed}-${k}`;
    n.isConnection = rand() < 0.05;
    return n;
  });
  const links: Link[] = [];
  const series: DataFrame[] = [];
  const frame = (name: string, value: number) =>
    toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'Value', type: FieldType.number, values: [value, value], config: { displayNameFromDS: name } },
      ],
    });
  const ports = ['Gi0/1', 'Eth-Trunk1', 'xe-0/0/12', 'HundredGigE0/0/9', 'eth1', 'GigabitEthernet0/2', 'p'];
  const total = int(count, count * 3);
  for (let l = 0; l < total && count > 1; l++) {
    const a = int(0, count - 1);
    const z = (a + int(1, count - 1)) % count;
    const group = l === 0 ? int(2, 3) : rand() < 0.4 ? int(2, 3) : 1;
    const step = int(10, 18);
    let offset = group > 1 ? (-step * (group - 1)) / 2 : 0;
    const anchor = rand() < 0.6 ? Anchor.Center : (int(0, 4) as Anchor);
    for (let g = 0; g < group; g++) {
      const link = generateBasicLink([nodes[a], nodes[z]]);
      link.id = `l${seed}-${l}-${g}`;
      const name = `s${seed}-${l}-${g}`;
      const bandwidth = pick([0, 1e9, 10e9, 1e8]);
      link.sides.A = { ...link.sides.A, anchor, query: rand() < 0.85 ? `${name}a` : undefined, bandwidth };
      link.sides.Z = { ...link.sides.Z, anchor, query: rand() < 0.85 ? `${name}z` : undefined, bandwidth };
      if (rand() < 0.6) {
        link.sides.A.portLabel = pick(ports);
      }
      if (rand() < 0.6) {
        link.sides.Z.portLabel = pick(ports);
      }
      if (group > 1) {
        link.linkOffset = offset;
        offset += step;
      } else if (rand() < 0.1) {
        const [p, q] = [nodes[a].position, nodes[z].position];
        link.waypoints = [{ x: (p[0] + q[0]) / 2 + int(-80, 80), y: (p[1] + q[1]) / 2 + int(-80, 80) }];
      }
      if (rand() < 0.15) {
        link.stroke = int(2, 12);
      }
      nodes[a].anchors[anchor].numLinks++;
      nodes[z].anchors[anchor].numLinks++;
      links.push(link);
      series.push(frame(`${name}a`, int(0, 999) * 10 ** int(3, 9)), frame(`${name}z`, int(0, 999) * 10 ** int(3, 9)));
    }
  }
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 1150, height: 750 };
  wm.settings.fontSizing.link = int(7, 12);
  const [width, height] = pick([
    [900, 600],
    [1440, 900],
    [600, 400],
  ]);
  return {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: 'utc',
    options: { weathermap: wm },
    width,
    height,
    replaceVariables: (s: string) => s,
    onOptionsChange: () => {},
  } as unknown as PanelProps<SimpleOptions>;
};

// The data of a refresh: every fourth value a thousand times as large, so its label is wider.
const wider = (series: DataFrame[]): DataFrame[] =>
  series.map((f, n) =>
    toDataFrame({
      name: f.name,
      refId: f.refId,
      fields: f.fields.map((field, j) => {
        // A frame of one value: by the frame's place; of several (randomMaps.ts): by the field's.
        const at = f.fields.length > 2 ? j - 1 : n;
        const values = Array.from(field.values as ArrayLike<unknown>).map((v) =>
          j > 0 && typeof v === 'number' && at % 4 === 1 ? v * 1000 + 7 : v
        );
        return { name: field.name, type: field.type, values, config: field.config };
      }),
    })
  );

// Every value and port label, exactly, on the first render and after the refresh.
const drawn = async (props: PanelProps<SimpleOptions>, fast: boolean): Promise<string[][]> => {
  orderFastPaths.on = fast;
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const view = (p: PanelProps<SimpleOptions>) => (
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...p} />
      </ThemeContext.Provider>
    );
    const labels = (container: HTMLElement) =>
      labelBoxes(mapSvg(container)!)
        .filter((b) => b.kind === 'value' || b.kind === 'port')
        .map((b) => `${b.kind} ${b.key} ${b.corners.map((p) => `${p.x},${p.y}`).join(' ')}`);
    const settle = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
    const mounted = render(view(props));
    await settle();
    const first = labels(mounted.container);
    mounted.rerender(view({ ...props, data: { ...props.data, series: wider(props.data.series) } }));
    await settle();
    return [first, labels(mounted.container)];
  } finally {
    orderFastPaths.on = true;
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

// How many nodes the map of a seed has: its first draw, as tightMap makes it.
const nodesOf = (seed: number) => 4 + Math.floor(seeded(seed)() * 33);
const NAMED = [5071, 5081, 5197, 5293];
const SEEDS = [
  ...NAMED,
  ...Array.from({ length: 200 }, (_, k) => 5000 + k)
    .filter((seed) => !NAMED.includes(seed) && nodesOf(seed) <= 12)
    .slice(0, 40),
];
const spared = { with: { trouble: 0, boxes: 0 }, without: { trouble: 0, boxes: 0 } };
const counted = async (props: () => PanelProps<SimpleOptions>, fast: boolean) => {
  work.trouble = 0;
  (clearOfBoxes as jest.Mock).mockClear();
  const out = await drawn(props(), fast);
  const tally = spared[fast ? 'with' : 'without'];
  tally.trouble += work.trouble;
  tally.boxes += (clearOfBoxes as jest.Mock).mock.calls.reduce((sum, call) => sum + (call[4] as unknown[]).length, 0);
  return out;
};

describe('the short cuts of the port label placement and the order rule change no label (#722)', () => {
  test.each(SEEDS)('links 10 to 18 px apart, seed %i', async (seed) => {
    const fast = await counted(() => tightMap(seed), true);
    const slow = await counted(() => tightMap(seed), false);
    expect(fast).toEqual(slow);
    // Guard: the map has labels to compare.
    expect(slow[0].length).toBeGreaterThan(0);
  });

  test('the random-map tests’ map of seed 3', async () => {
    const props = () => randomMapProps(testMap(3)) as PanelProps<SimpleOptions>;
    const fast = await counted(props, true);
    const slow = await counted(props, false);
    expect(fast).toEqual(slow);
    expect(slow[0].length).toBeGreaterThan(0);
  });

  // Guard: the maps are drawn both ways, the short cuts taken and not.
  test('the short cuts were taken: less weighed, fewer boxes checked', () => {
    expect(spared.with.trouble).toBeGreaterThan(0);
    expect(spared.with.trouble).toBeLessThan(spared.without.trouble);
    expect(spared.with.boxes).toBeLessThan(spared.without.boxes / 2);
  });
});
