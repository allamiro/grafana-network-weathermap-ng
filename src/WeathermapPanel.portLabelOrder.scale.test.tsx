// What the rule for port labels beside parallel links (#722) costs on a big
// map: a 500-node, 1,000-link map with a port label at both ends of every
// link (scripts/perf/large-map.js, as the scale budgets of #561 use), and
// one pair of links side by side whose port labels the rule places again.
//
// Counted, not timed, so it holds on any CI runner. The same map with the
// pair far enough apart to be in order as it is, where the rule does nothing,
// is what it is held against:
// - the label layout is worked out as often (passes of the clearance step,
//   labelClearance.ts) and with as much looking (what a pass tests, as the
//   step counts it): a map with one pair out of order is not laid out twice;
// - a pair the rule is left out for is laid out twice, once with the rule
//   and once without, and the second time looks only at the labels by the
//   pair (each pass looks in what that pass of the first layout found, and
//   goes through what is round a label again only there);
// - a refresh that changes the width of a few labels looks at the labels by
//   those, in every pass (each looks in what it found the time before);
// - the port labels are placed off the value labels (#480) once, and only
//   the pair's are placed a second time, on a render and on each move of a
//   drag (clearOfBoxes, which every such move of a label goes through); a
//   drag has the rule place the labels of the links that move, and no others.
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
import { locationService } from '@grafana/runtime';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { theme } from './testData';
import { clearOfBoxes, generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { LABEL_WORK } from './labelClearance';
import { labelBoxes, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { portLabelStacks } from './test/portLabelOrder';
import { largeMap, seriesName } from '../scripts/perf/large-map';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
  TooltipPlugin: () => null,
}));
// The clearance step, counted: its passes, the looking each does (`tests`)
// and the looking it counts itself as having done, which is what a layout
// goes by (`counted`). A pass given nothing to go on from is given an empty
// memo, which changes no spot (labelClearance.ts) and counts its looking.
// With `blind`, no pass is given another layout's passes to look in.
// `lookedIn`: in the passes given another layout's pass to look in, the
// labels found a spot for or found as they were (`found`), and those gone
// through everything round again for (`gathered`): what such a label met
// is not what either memo had for it (#722, ClearMemo).
type Memo = {
  work: number;
  spared: number;
  pass: number;
  passes: number;
  when: number[];
  found: Array<{ met: number[] } | undefined>;
};
const step = { passes: 0, tests: 0, counted: 0, blind: false, lookedIn: { found: 0, gathered: 0 } };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (
      labels: unknown[],
      obstacles: unknown,
      region: unknown,
      budget: unknown,
      memo: Memo | null,
      also: Memo | null
    ) => {
      const counted: Memo = memo ?? actual.clearMemo();
      const before = counted.work - counted.spared;
      const work = counted.work;
      const kept = counted.found.slice();
      const out = actual.clearLabels(labels, obstacles, region, budget, counted, step.blind ? null : also);
      for (let i = 0; also && !step.blind && i < labels.length; i++) {
        if (counted.when[i] === counted.passes) {
          const { met } = counted.found[i]!;
          step.lookedIn.found++;
          step.lookedIn.gathered += met !== kept[i]?.met && met !== also.found[i]?.met ? 1 : 0;
        }
      }
      step.passes++;
      step.tests += counted.work - counted.spared - before;
      step.counted += counted.work - work + counted.pass;
      return out;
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
const NODES = 500;
const LINKS = 1000;

// The big map with two nodes beside the grid and two links between them,
// `spacing` apart. 20 apart, the second link's port label is lifted off its
// value label, over the first link (#480): out of the order of the lines.
// 40 apart, each label has room by its own line. 14 apart, there is no room
// for a label between the lines nor for the value labels beside the labels
// in order: the rule is left out for the pair.
// `others`: that many more pairs below it, as far apart. `links`: how many
// links the map has besides, with half as many nodes.
const OTHERS = 10;
const withPair = (spacing: number, others = 0, links = LINKS): Weathermap => {
  const wm: Json = largeMap({ nodes: links / 2, links, portLabels: true });
  const pair = (name: string, at: [number, number], apart: number, port: string) => {
    const [a, z] = [
      generateBasicNode(`${name}-A`, at, theme),
      generateBasicNode(`${name}-Z`, [at[0] + 200, at[1]], theme),
    ];
    wm.nodes.push(a, z);
    [-apart / 2, apart / 2].forEach((offset, k) => {
      const l = generateBasicLink([a, z]);
      l.id = `${name}-${k}`;
      l.sides.A = { ...l.sides.A, query: `pair ${k} in`, bandwidth: 1e9, portLabel: `${port}${k + 1}` };
      l.sides.Z = { ...l.sides.Z, query: `pair ${k} out`, bandwidth: 1e9, portLabel: `${port}${k + 1}z` };
      l.linkOffset = offset;
      a.anchors[0].numLinks++;
      z.anchors[0].numLinks++;
      wm.links.push(l);
    });
  };
  pair('PAIR', [1500, 1400], spacing, 'Eth-Trunk');
  for (let n = 0; n < others; n++) {
    pair(`OTHER${n}`, [100 + (n % 5) * 280, 1500 + Math.floor(n / 5) * 90], spacing, 'Gi');
  }
  return handleVersionedStateUpdates(wm, theme);
};
// One frame per series. `wider`: three value labels in the grid get a longer text.
const update = (wider: boolean): PanelData => {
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
    series: [
      ...Array.from({ length: LINKS * 2 }, (_, i) =>
        frame(seriesName('link', i), wider && [401, 902, 1403].includes(i) ? 123.4e3 : ((i * 7919) % 1000) * 1e7)
      ),
      ...Array.from({ length: NODES }, (_, i) => frame(seriesName('node', i), 1)),
      ...[0, 1].flatMap((k) => [frame(`pair ${k} in`, 553.2e6), frame(`pair ${k} out`, 259e6)]),
    ],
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
  passes: number;
  tests: number;
  counted: number;
  lookedIn: { found: number; gathered: number };
  // every move of a port label off the value labels that was tried (clearOfBoxes)
  placements: number;
  // and of those, the ones the rule tried: only it lifts a label off its
  // value label from beyond its line (as far again as the label is from
  // it), and up to four font sizes further, as every such lift goes
  ruled: number;
}
// The link font size of the map: 4 of these is how far a port label is lifted (#480).
const fontSize = (() => {
  let size = 0;
  return () => (size ||= (largeMap({ nodes: 2, links: 1, portLabels: true }) as Json).settings.fontSizing.link);
})();
const counting = (run: () => void): Work => {
  step.passes = step.tests = step.counted = 0;
  step.lookedIn = { found: 0, gathered: 0 };
  (clearOfBoxes as jest.Mock).mockClear();
  run();
  const { passes, tests, counted, lookedIn } = step;
  const { calls } = (clearOfBoxes as jest.Mock).mock;
  const ruled = calls.filter(([, , from, , , most]) => from > 0 && Math.abs(most - from - 4 * fontSize()) < 1e-9);
  return { passes, tests, counted, lookedIn: { ...lookedIn }, placements: calls.length, ruled: ruled.length };
};
const report = (name: string, work: Work) => {
  if (process.env.SCALE_REPORT) {
    process.stdout.write(`${name}: ${JSON.stringify(work)}\n`);
  }
};
// The stacks of the pairs: the pair's own, one at each node, and the other pairs'.
const pairStacks = (container: HTMLElement) => {
  const stacks = portLabelStacks(mapSvg(container)!);
  const of = (port: string) => stacks.filter((s) => s.labels.every((l) => l.includes(`"${port}`)));
  return { own: of('Eth-Trunk'), others: of('Gi') };
};

describe(`a ${NODES}-node, ${LINKS}-link map with port labels and one pair of links side by side (#722)`, () => {
  afterEach(cleanup);

  // Where every link label is drawn.
  const spotsOf = (container: HTMLElement) =>
    labelBoxes(mapSvg(container)!)
      .filter((b) => b.kind === 'value' || b.kind === 'port')
      .map((b) => `${b.key} ${b.corners.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}`);
  const view = (spacing: number, blind: boolean) => {
    step.blind = blind;
    try {
      const wm = withPair(spacing);
      let mounted!: ReturnType<typeof render>;
      const first = counting(() => {
        mounted = render(<WeathermapPanel {...props(update(false), wm)} />);
      });
      const stacks = pairStacks(mounted.container).own;
      const refresh = counting(() => mounted.rerender(<WeathermapPanel {...props(update(true), wm)} />));
      const spots = spotsOf(mounted.container);
      cleanup();
      return { first, refresh, stacks, spots };
    } finally {
      step.blind = false;
    }
  };
  // Each map is drawn once for all the tests.
  const views = new Map<string, ReturnType<typeof view>>();
  const viewed = (spacing: number, blind = false) => {
    const key = `${spacing} ${blind}`;
    if (!views.has(key)) {
      views.set(key, view(spacing, blind));
    }
    return views.get(key)!;
  };

  test('the pair’s labels placed again: the map is laid out once, on its first render and on a refresh that changes three widths', () => {
    const apart = viewed(40);
    const beside = viewed(20);
    report('pair 40 apart, first render', apart.first);
    report('pair 40 apart, refresh', apart.refresh);
    report('pair 20 apart, first render', beside.first);
    report('pair 20 apart, refresh', beside.refresh);
    // Guard: both maps draw the pair's labels as two stacks, in order; the
    // pair 20 apart is in order because the rule placed its labels again
    // (src/WeathermapPanel.portLabelOrder.test.tsx has the same pair alone).
    for (const map of [apart, beside]) {
      expect(map.stacks).toHaveLength(2);
      expect(map.stacks.filter((s) => !s.inOrder)).toEqual([]);
    }
    // Guard: the refresh does lay the labels out again.
    expect(apart.refresh.passes).toBeGreaterThan(0);
    // And every pass of it looks in what that pass found the time before: at
    // the labels by the three that changed, a tenth of the looking at most
    // (it was four tenths while only the first pass had that).
    expect(beside.refresh.tests).toBeLessThan(beside.first.tests / 10);
    for (const when of ['first', 'refresh'] as const) {
      expect(beside[when].passes).toBe(apart[when].passes);
      // The pair's own labels are four of 4,000: within a hundredth.
      expect(beside[when].tests).toBeLessThanOrEqual(apart[when].tests * 1.01);
      // Every port label is placed off the value labels once; the pair's four once or twice more.
      expect(beside[when].placements).toBeLessThanOrEqual(apart[when].placements + 40);
    }
  });

  test('a pair the rule is left out for: the map is laid out again without it, looking only at the labels by the pair', () => {
    const apart = viewed(40);
    const snug = viewed(14);
    report('pair 14 apart, first render', snug.first);
    report('pair 14 apart, refresh', snug.refresh);
    // Guard: the pair is as it was before the rule, each label over the
    // other link's line, and the map was laid out a second time to tell.
    expect(snug.stacks).toHaveLength(2);
    expect(snug.stacks.filter((s) => s.inOrder)).toEqual([]);
    for (const when of ['first', 'refresh'] as const) {
      expect(snug[when].passes).toBeGreaterThan(apart[when].passes);
      // The second layout looks at the pair's labels and the ones by them:
      // within a hundredth, and what the pair's own eight labels may look.
      expect(snug[when].tests).toBeLessThanOrEqual(apart[when].tests * 1.01 + 8 * LABEL_WORK);
      expect(snug[when].placements).toBeLessThanOrEqual(apart[when].placements + 40);
      // And it goes through what is round a label again only by the pair:
      // each label it finds as the first layout's pass found it, it has
      // without that (#722, ClearMemo). Guard: those passes find thousands.
      expect(snug[when].lookedIn.found).toBeGreaterThan(4000);
      expect(snug[when].lookedIn.gathered).toBeLessThan(snug[when].lookedIn.found / 50);
    }
  });

  // A layout stops looking once it has looked as much as a pass may
  // (workBudget), and this map comes to that: so what a pass is spared by
  // looking in another layout's is counted as looked for all the same, or
  // the second layout would go on where the same layout alone stops, and
  // draw another map.
  test('looking in the first layout’s passes changes no label, and nothing of what a layout counts itself as having looked', () => {
    const snug = viewed(14);
    const blind = viewed(14, true);
    report('pair 14 apart, nothing looked in, first render', blind.first);
    report('pair 14 apart, nothing looked in, refresh', blind.refresh);
    expect(snug.spots).toEqual(blind.spots);
    expect(snug.spots.length).toBeGreaterThan(4000);
    for (const when of ['first', 'refresh'] as const) {
      expect(snug[when].passes).toBe(blind[when].passes);
      expect(snug[when].counted).toBeCloseTo(blind[when].counted, 3);
      // Guard: it is the looking in that spares the second layout its work.
      expect(blind[when].tests).toBeGreaterThan(snug[when].tests * 1.2);
    }
  });

  // On a map of 300 links: a move places every port label of the map, so
  // what it costs is counted the same way on a smaller one, and the three
  // maps here are drawn in edit mode and moved three times each.
  test('each move of a drag of one of the pair’s nodes places the port labels once, and only the pair’s again', () => {
    const editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      const dragged = (spacing: number, others = 0) => {
        const { container } = render(<WeathermapPanel {...props(update(false), withPair(spacing, others, 300))} />);
        const node = Array.from(container.querySelectorAll('text'))
          .find((t) => t.textContent === 'PAIR-Z')!
          .closest('g')!;
        fireEvent.mouseDown(node, { clientX: 0, clientY: 0, button: 0 });
        const moves = 3;
        const work = counting(() => {
          for (let i = 1; i <= moves; i++) {
            fireEvent.mouseMove(document, { clientX: 10 * i, clientY: 0 });
          }
        });
        const { own: stacks, others: otherStacks } = pairStacks(container);
        fireEvent.mouseUp(document);
        cleanup();
        return { work, stacks, otherStacks, moves };
      };
      const apart = dragged(40);
      const beside = dragged(20);
      report('pair 40 apart, drag x3', apart.work);
      report('pair 20 apart, drag x3', beside.work);
      // Guard: the labels are held while the node is dragged, not cleared; and the pair is in order.
      expect(beside.work.passes).toBe(0);
      expect(beside.stacks.length).toBeGreaterThan(0);
      expect(beside.stacks.filter((s) => !s.inOrder)).toEqual([]);
      // Guard: a move does place the port labels.
      expect(apart.work.placements).toBeGreaterThan(0);
      expect(beside.work.placements).toBeLessThanOrEqual(apart.work.placements + 40 * beside.moves);
      // With ten more pairs on the map that the rule holds for, none of them
      // moving: those keep the spots they were laid out with, and no move
      // has the rule place their labels again. Only the pair that moves:
      // its four labels, each tried beyond its line a few times at most.
      const among = dragged(20, OTHERS);
      report(`pair 20 apart and ${OTHERS} more pairs 20 apart, drag x3`, among.work);
      expect(among.otherStacks).toHaveLength(2 * OTHERS);
      expect(among.otherStacks.filter((s) => !s.inOrder)).toEqual([]);
      expect(among.stacks.filter((s) => !s.inOrder)).toEqual([]);
      expect(beside.work.ruled).toBeGreaterThan(0);
      expect(apart.work.ruled).toBe(0);
      expect(among.work.ruled).toBe(beside.work.ruled);
    } finally {
      editing.mockRestore();
    }
  });
});
