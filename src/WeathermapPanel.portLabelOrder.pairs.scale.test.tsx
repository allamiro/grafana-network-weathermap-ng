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
jest.setTimeout(120000);
measureTextLikeABrowser();

type Json = any;
const PAIRS = 40;

// Two nodes and a link between them (scripts/perf/large-map.js), and below
// them PAIRS pairs of nodes, each with two links between them `spacing`
// apart and a port label at both ends of each, in rows of five.
const withPairs = (spacing: number): Weathermap => {
  const wm: Json = largeMap({ nodes: 2, links: 1, portLabels: true });
  for (let n = 0; n < PAIRS; n++) {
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
const update = (refresh: boolean): PanelData => {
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
    series: Array.from({ length: PAIRS }, (_, n) =>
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
}
const counting = (run: () => void): Work => {
  trouble.labels = trouble.calls = 0;
  (clearOfBoxes as jest.Mock).mockClear();
  run();
  const { calls } = (clearOfBoxes as jest.Mock).mock;
  return {
    trouble: trouble.labels,
    asked: trouble.calls,
    moves: calls.length,
    boxes: calls.reduce((sum, call) => sum + (call[4] as unknown[]).length, 0),
  };
};
const report = (name: string, work: Work) => {
  if (process.env.SCALE_REPORT) {
    process.stdout.write(`${name}: ${JSON.stringify(work)}\n`);
  }
};

describe(`a map with ${PAIRS} pairs of links side by side, 14 px apart (#722)`, () => {
  afterEach(cleanup);

  const view = (spacing: number) => {
    let mounted!: ReturnType<typeof render>;
    const map = withPairs(spacing);
    const first = counting(() => {
      mounted = render(<WeathermapPanel {...props(update(false), map)} />);
    });
    const stacks = portLabelStacks(mapSvg(mounted.container)!).filter((s) =>
      s.labels.every((l) => l.includes('"Eth-Trunk'))
    );
    const refresh = counting(() => mounted.rerender(<WeathermapPanel {...props(update(true), map)} />));
    cleanup();
    return { first, refresh, stacks };
  };
  // Each map is drawn once for all the tests.
  const views = new Map<number, ReturnType<typeof view>>();
  const viewed = (spacing: number) => {
    if (!views.has(spacing)) {
      views.set(spacing, view(spacing));
    }
    return views.get(spacing)!;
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
      expect(snug[when].asked).toBeGreaterThanOrEqual(apart[when].asked + 3);
      // A pair has eight labels: at most one and a half times as many looked
      // at a pair. (8 now: its four value labels with the rule, and the four
      // labels that differ, in both layouts. It was 24: every label round the
      // pairs, in each of the three looks; 16 with each worked out once.)
      expect(snug[when].trouble - apart[when].trouble).toBeLessThanOrEqual(12 * PAIRS);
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
