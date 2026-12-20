// What the rule for port labels beside parallel links (#722) costs on a map
// with many pairs of links side by side, 14 px apart: too close for a port
// label between the lines, so the rule places each pair's labels again and
// the layout without it is worked out to weigh the two. On this map the
// rule's layout is kept, every pair in order.
//
// Counted, not timed, so it holds on any CI runner. The same map with the
// pairs 40 px apart, in order as they are, where the rule does nothing, is
// what it is held against:
// - weighing the two layouts looks only at the labels that can be worse off
//   in one than in the other: the value labels of the pairs, and the labels
//   that are drawn elsewhere in one of them or come near one that is. It
//   looked at every label round the pairs in both layouts, and again round
//   the labels placed again, about three times as many (#722);
// - and with no problem among the labels that differ, as here, none is
//   worse off with the rule: what they have without it is not looked at,
//   and which of them are round the pairs is not worked out;
// - a port label placed off the value labels finds the other port labels
//   near it in a lookup of where each is, not by going through every port
//   label of the map: on a map with three times the pairs it has no more
//   to look at;
// - each move of a port label off the value labels (#480) is checked only
//   against the boxes in the stretch it sweeps, not every box near the
//   label: about one a move on this map, where it was five to twelve.
// Text is measured as a browser does (measureTextLikeABrowser).
import React from 'react';
import {
  DataFrame,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { theme } from './testData';
import { clearOfBoxes, generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { portLabelStacks } from './test/portLabelOrder';
import { largeMap } from '../scripts/perf/large-map';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
  TooltipPlugin: () => null,
}));
// The labels each look at what is wrong with a layout goes through
// (labelTrouble), and how often it is asked.
const trouble = { labels: 0, calls: 0 };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    labelTrouble: (placed: unknown[], obstacles: unknown, only?: number[]) => {
      trouble.calls++;
      trouble.labels += only ? only.length : placed.length;
      return actual.labelTrouble(placed, obstacles, only);
    },
  };
});
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return { ...actual, clearOfBoxes: jest.fn(actual.clearOfBoxes) };
});
// Every lookup of boxes that is made (boxIndex): how many boxes it has, how
// many of them were moved in it, how often it is asked and how many boxes it
// answers with in all.
interface Lookup {
  boxes: number;
  moved: number;
  asked: number;
  found: number;
}
const lookups: Lookup[] = [];
jest.mock('./labelGrowth', () => {
  const actual = jest.requireActual('./labelGrowth');
  return {
    ...actual,
    boxIndex: (boxes: unknown[], ...rest: unknown[]) => {
      const index = actual.boxIndex(boxes, ...rest);
      const lookup: Lookup = { boxes: boxes.length, moved: 0, asked: 0, found: 0 };
      lookups.push(lookup);
      return {
        near: (query: unknown) => {
          const out = index.near(query);
          lookup.asked++;
          lookup.found += out.length;
          return out;
        },
        add: (k: number, box: unknown) => {
          lookup.moved++;
          index.add(k, box);
        },
      };
    },
  };
});
jest.setTimeout(120000);
measureTextLikeABrowser();

type Json = any;
const PAIRS = 40;

// Two nodes and a link between them (scripts/perf/large-map.js), and below
// them PAIRS pairs of nodes, each with two links between them `spacing`
// apart and a port label at both ends of each, in rows of five.
const withPairs = (spacing: number, pairs = PAIRS): Weathermap => {
  const wm: Json = largeMap({ nodes: 2, links: 1, portLabels: true });
  for (let n = 0; n < pairs; n++) {
    const at: [number, number] = [100 + (n % 5) * 280, 1500 + Math.floor(n / 5) * 90];
    const [a, z] = [generateBasicNode(`P${n}-A`, at, theme), generateBasicNode(`P${n}-Z`, [at[0] + 200, at[1]], theme)];
    wm.nodes.push(a, z);
    [-spacing / 2, spacing / 2].forEach((offset, k) => {
      const l = generateBasicLink([a, z]);
      l.id = `P${n}-${k}`;
      l.sides.A = { ...l.sides.A, query: `pair ${n} ${k} in`, bandwidth: 1e9, portLabel: `Eth-Trunk${k + 1}` };
      l.sides.Z = { ...l.sides.Z, query: `pair ${n} ${k} out`, bandwidth: 1e9, portLabel: `Eth-Trunk${k + 1}z` };
      l.linkOffset = offset;
      a.anchors[0].numLinks++;
      z.anchors[0].numLinks++;
      wm.links.push(l);
    });
  }
  return handleVersionedStateUpdates(wm, theme);
};
// One frame per series. `refresh`: a value of every tenth pair is shorter.
const update = (refresh: boolean, pairs = PAIRS): PanelData => {
  const frame = (name: string, value: number): DataFrame =>
    toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'Value', type: FieldType.number, values: [value, value], config: { displayNameFromDS: name } },
      ],
    });
  return {
    state: LoadingState.Done,
    series: Array.from({ length: pairs }, (_, n) =>
      [0, 1].flatMap((k) => [
        frame(`pair ${n} ${k} in`, refresh && n % 10 === 3 ? 1.234e3 : 553.2e6),
        frame(`pair ${n} ${k} out`, 259e6),
      ])
    ).flat(),
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelData;
};
const props = (data: PanelData, map: Weathermap): PanelProps<SimpleOptions> =>
  ({
    id: 1,
    data,
    timeRange: data.timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: map },
    width: 1600,
    height: 900,
    replaceVariables: (s: string) => s,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

interface Work {
  // labels looked at by labelTrouble, and how many times it was asked
  trouble: number;
  asked: number;
  // moves of a port label off the value labels (clearOfBoxes), and the boxes those were checked against
  moves: number;
  boxes: number;
  // the lookups of where each port label is while they are placed: how many
  // were made, how often they were asked for the labels near one, and how
  // many labels they answered with in all
  around: { made: number; asked: number; found: number };
  // the lookups of the boxes of the labels placed again, for the labels
  // round them: made for the first look at the rule's layout (of each of a
  // pair's four labels where it is and where it starts, 8 boxes a pair) and
  // for weighing it against the other (and where it is in that one, 12)
  round: { first: number; weighing: number };
}
// The port labels of a map: both ends of the two links of each pair, and of the link above them.
const portLabels = (pairs: number) => 4 * pairs + 2;
const counting = (pairs: number, run: () => void): Work => {
  trouble.labels = trouble.calls = 0;
  lookups.length = 0;
  (clearOfBoxes as jest.Mock).mockClear();
  run();
  const { calls } = (clearOfBoxes as jest.Mock).mock;
  // Told from the other lookups: one box for each port label, and the only
  // ones boxes move in.
  const around = lookups.filter(({ boxes, moved }) => boxes === portLabels(pairs) && moved > 0);
  return {
    trouble: trouble.labels,
    asked: trouble.calls,
    moves: calls.length,
    boxes: calls.reduce((sum, call) => sum + (call[4] as unknown[]).length, 0),
    around: {
      made: around.length,
      asked: around.reduce((sum, l) => sum + l.asked, 0),
      found: around.reduce((sum, l) => sum + l.found, 0),
    },
    round: {
      first: lookups.filter(({ boxes }) => boxes === 8 * pairs).length,
      weighing: lookups.filter(({ boxes }) => boxes === 12 * pairs).length,
    },
  };
};
const report = (name: string, work: Work) => {
  if (process.env.SCALE_REPORT) {
    process.stdout.write(`${name}: ${JSON.stringify(work)}\n`);
  }
};

describe(`a map with ${PAIRS} pairs of links side by side, 14 px apart (#722)`, () => {
  afterEach(cleanup);

  const view = (spacing: number, pairs: number) => {
    let mounted!: ReturnType<typeof render>;
    const map = withPairs(spacing, pairs);
    const first = counting(pairs, () => {
      mounted = render(<WeathermapPanel {...props(update(false, pairs), map)} />);
    });
    const stacks = portLabelStacks(mapSvg(mounted.container)!).filter((s) =>
      s.labels.every((l) => l.includes('"Eth-Trunk'))
    );
    const refresh = counting(pairs, () => mounted.rerender(<WeathermapPanel {...props(update(true, pairs), map)} />));
    cleanup();
    return { first, refresh, stacks };
  };
  // Each map is drawn once for all the tests.
  const views = new Map<string, ReturnType<typeof view>>();
  const viewed = (spacing: number, pairs = PAIRS) => {
    const key = `${spacing} ${pairs}`;
    if (!views.has(key)) {
      views.set(key, view(spacing, pairs));
    }
    return views.get(key)!;
  };

  test('weighing the layout with the rule against the one without looks at the labels that can differ, not all round the pairs', () => {
    const apart = viewed(40);
    const snug = viewed(14);
    for (const when of ['first', 'refresh'] as const) {
      report(`${PAIRS} pairs 40 apart, ${when}`, apart[when]);
      report(`${PAIRS} pairs 14 apart, ${when}`, snug[when]);
    }
    // Guard: every pair is drawn in order, two stacks a pair: the rule's
    // layout is kept. And the two layouts were weighed: labelTrouble was
    // asked more often than for the map where the rule does nothing.
    expect(snug.stacks).toHaveLength(2 * PAIRS);
    expect(snug.stacks.filter((s) => !s.inOrder)).toEqual([]);
    expect(apart.stacks).toHaveLength(2 * PAIRS);
    for (const when of ['first', 'refresh'] as const) {
      expect(snug[when].asked).toBeGreaterThanOrEqual(apart[when].asked + 2);
      // A pair has eight labels: fewer than that are looked at a pair. (6
      // now: its four value labels with the rule, and the two labels that
      // differ, with the rule. Those two have no problem there, so they are
      // not looked at without the rule: it was 8 while they were. It was 24
      // with every label round the pairs in each of the three looks, and 16
      // with each worked out once.)
      expect(snug[when].trouble - apart[when].trouble).toBeLessThanOrEqual(7 * PAIRS);
      // And none of the labels that differ has a problem, so the labels
      // round the pairs are looked up for the first look only, where they
      // were looked up again for the weighing. (Guard: once, and not at all
      // where the rule does nothing.)
      expect(snug[when].round).toEqual({ first: 1, weighing: 0 });
      expect(apart[when].round).toEqual({ first: 0, weighing: 0 });
    }
  });

  test('a port label placed off the value labels looks up the other port labels near it, not every one of the map', () => {
    // Three times the pairs, in three times the rows.
    const MANY = 3 * PAIRS;
    for (const when of ['first', 'refresh'] as const) {
      const [apart, snug, many] = [viewed(40)[when], viewed(14)[when], viewed(14, MANY)[when]];
      report(`${MANY} pairs 14 apart, ${when}`, many);
      for (const work of [apart, snug, many]) {
        // One lookup a render, whatever the rule has placed again.
        expect(work.around.made).toBe(1);
      }
      // Guard: every label of the pairs lies on a value label where it
      // starts, and asks once when it is placed; once more where the rule
      // places it again.
      expect(apart.around.asked).toBeGreaterThanOrEqual(4 * PAIRS);
      expect(snug.around.asked).toBeGreaterThanOrEqual(8 * PAIRS);
      expect(many.around.asked).toBeGreaterThanOrEqual(8 * MANY);
      // What a label is answered with is what is round it, not the map:
      // about 22 labels on the small map and on the large one (16 with the
      // pairs 40 apart), where every one was gone through for each: 162 on
      // the small map and 482 on the large one.
      for (const work of [apart, snug, many]) {
        expect(work.around.found).toBeLessThanOrEqual(40 * work.around.asked);
      }
    }
  });

  test('each move of a port label off the value labels is checked against the boxes it can meet on the way', () => {
    for (const when of ['first', 'refresh'] as const) {
      const [apart, snug] = [viewed(40)[when], viewed(14)[when]];
      // Guard: the port labels are moved, every one of the 320 at least
      // twice, and the rule moves the snug pairs' labels again.
      expect(apart.moves).toBeGreaterThan(2 * 8 * PAIRS);
      expect(snug.moves).toBeGreaterThan(apart.moves + 4 * PAIRS);
      for (const work of [apart, snug]) {
        // About 1.3 boxes a move now; it was 5 (40 apart) and 11 (14 apart).
        expect(work.boxes).toBeLessThanOrEqual(3 * work.moves);
      }
    }
  });
});
