// What the second look at the port labels (#722, clearPortLabels in
// WeathermapPanel.tsx, `clearOnly` in labelClearance.ts) costs on a big map:
// a 500-node, 1,000-link map with a port label at both ends of every link
// (scripts/perf/large-map.js, as the scale budgets of #561 use).
//
// Counted, not timed, so it holds on any CI runner: the looking the step
// does (`tests`, as it counts them itself), in the passes of the layout and
// in the second look after them, each under its own name
// (clearLabels, clearLabelsAgain). The second look is one pass more, over
// the labels the layout's last pass looked for and left with a problem:
// - on the first render it looks a small part of what the layout looked,
//   and no more than a hundred tests a port label (againBudget);
// - on a refresh that changes the width of a few labels it looks in what it
//   found the time before, at the labels by those only;
// - a render that changes nothing the labels are worked out from does not
//   run it at all.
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
import { handleVersionedStateUpdates } from './utils';
import { AGAIN_WORK, againBudget } from './labelClearance';
import { labelBoxes, labelProblems, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { largeMap, seriesName } from '../scripts/perf/large-map';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
  TooltipPlugin: () => null,
}));
// The step, counted: the passes of a layout and the second look, apart.
// `off`: the second look moves nothing, which is the map as it was drawn.
// `found`: the labels a pass looked for a spot for or found as they were,
// and `gathered`, those it went through everything round again for: what
// such a label met is not what the memo had for it, nor the other
// layout's pass it looks in (#722, ClearMemo).
const step = {
  off: false,
  layout: { passes: 0, tests: 0, found: 0, gathered: 0 },
  again: { passes: 0, tests: 0, labels: 0, looked: 0, moved: 0, found: 0, gathered: 0 },
};
type Memo = {
  work: number;
  spared: number;
  passes: number;
  when: number[];
  found: Array<{ met: number[] } | undefined>;
};
// Runs a pass on `memo`, looking in `also`, and counts into `into` the labels it found and gathered for.
const gathering = <T,>(
  memo: Memo,
  also: Memo | null,
  count: number,
  into: { found: number; gathered: number },
  pass: () => T
): T => {
  const kept = memo.found.slice();
  const out = pass();
  for (let i = 0; i < count; i++) {
    if (memo.when[i] === memo.passes) {
      const { met } = memo.found[i]!;
      into.found++;
      into.gathered += met !== kept[i]?.met && met !== also?.found[i]?.met ? 1 : 0;
    }
  }
  return out;
};
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (
      labels: unknown[],
      obstacles: unknown,
      region: unknown,
      budget: unknown,
      memo: Memo,
      also: Memo | null
    ) => {
      const counted = memo ?? actual.clearMemo();
      const before = counted.work - counted.spared;
      const out = gathering(counted, also, labels.length, step.layout, () =>
        actual.clearLabels(labels, obstacles, region, budget, counted, also)
      );
      step.layout.passes++;
      step.layout.tests += counted.work - counted.spared - before;
      return out;
    },
    clearLabelsAgain: (
      labels: Array<{ fixed?: boolean }>,
      obstacles: unknown,
      region: unknown,
      budget: unknown,
      memo: Memo
    ) => {
      if (step.off) {
        return labels.map(() => null);
      }
      const counted = memo ?? actual.clearMemo();
      const before = counted.work - counted.spared;
      const out: unknown[] = gathering(counted, null, labels.length, step.again, () =>
        actual.clearLabelsAgain(labels, obstacles, region, budget, counted)
      );
      step.again.passes++;
      step.again.tests += counted.work - counted.spared - before;
      step.again.labels += labels.length;
      step.again.looked += labels.filter((l) => !l.fixed).length;
      step.again.moved += out.filter(Boolean).length;
      return out;
    },
  };
});
jest.setTimeout(120000);
measureTextLikeABrowser();

type Json = any;
const NODES = 500;
const LINKS = 1000;

const bigMap = (): Weathermap =>
  handleVersionedStateUpdates(largeMap({ nodes: NODES, links: LINKS, portLabels: true }) as Json, theme);
// One frame per series. `wider`: three value labels get a longer text.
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

type Work = { layout: typeof step.layout; again: typeof step.again; ms: number };
const counting = (run: () => void): Work => {
  step.layout = { passes: 0, tests: 0, found: 0, gathered: 0 };
  step.again = { passes: 0, tests: 0, labels: 0, looked: 0, moved: 0, found: 0, gathered: 0 };
  const from = performance.now();
  run();
  return {
    layout: { ...step.layout },
    again: { ...step.again },
    ms: Math.round(performance.now() - from),
  };
};
const report = (name: string, work: Work) => {
  if (process.env.SCALE_REPORT) {
    process.stdout.write(`${name}: ${JSON.stringify(work)}\n`);
  }
};
// The port labels with a problem, by label; and where every link label is.
const drawn = (container: HTMLElement) => {
  const svg = mapSvg(container)!;
  const problems = labelProblems(svg).filter((p) => p.key.includes('port "'));
  const spots = Object.fromEntries(
    labelBoxes(svg)
      .filter((b) => b.kind === 'value' || b.kind === 'port')
      .map((b) => [b.key, b.corners.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')])
  );
  return { problems, spots };
};

describe(`the second look at the port labels of a ${NODES}-node, ${LINKS}-link map (#722)`, () => {
  afterEach(() => {
    cleanup();
    step.off = false;
  });

  const view = (off: boolean) => {
    step.off = off;
    const wm = bigMap();
    let mounted!: ReturnType<typeof render>;
    const first = counting(() => {
      mounted = render(<WeathermapPanel {...props(update(false), wm)} />);
    });
    const firstDrawn = drawn(mounted.container);
    const refresh = counting(() => mounted.rerender(<WeathermapPanel {...props(update(true), wm)} />));
    const same = counting(() => mounted.rerender(<WeathermapPanel {...props(update(true), wm)} />));
    cleanup();
    step.off = false;
    return { first, refresh, same, drawn: firstDrawn };
  };
  const views = new Map<boolean, ReturnType<typeof view>>();
  const viewed = (off = false) => {
    if (!views.has(off)) {
      views.set(off, view(off));
    }
    return views.get(off)!;
  };

  test('one pass more, over the labels the layout left with a problem: a small part of the looking', () => {
    const { first, refresh, same } = viewed();
    report('first render', first);
    report('refresh, three labels wider', refresh);
    report('render with nothing changed', same);
    // Guard: the map has 2,000 port labels and the layout did look.
    expect(first.again.labels).toBe(2 * LINKS);
    expect(first.layout.tests).toBeGreaterThan(100000);
    expect(first.again.passes).toBe(1);
    // Guard: it has labels to look for, and finds some of them a spot.
    expect(first.again.looked).toBeGreaterThan(10);
    expect(first.again.moved).toBeGreaterThan(0);
    // Only the labels the layout's last pass looked for; on this map, drawn
    // far too small for its labels, that is three in four of them.
    expect(first.again.looked).toBeLessThan(first.again.labels);
    // What it looks is bounded by the number of labels (againBudget), one
    // label's looking over at most, and is a twentieth of what the layout
    // looked: it stops there, and the labels left stay where they are.
    expect(first.again.tests).toBeLessThanOrEqual(againBudget(first.again.labels) + AGAIN_WORK);
    expect(first.again.tests).toBeLessThan(first.layout.tests / 20);
  });

  test('a refresh that changes three widths looks in what it found before; a render that changes nothing does not look', () => {
    const { first, refresh, same } = viewed();
    // Guard: the refresh does lay the labels out again.
    expect(refresh.layout.passes).toBeGreaterThan(0);
    expect(refresh.again.passes).toBe(1);
    expect(refresh.again.tests).toBeLessThan(first.again.tests / 10);
    // And it goes through what is round a label again only by those three:
    // each label it finds as it was, it has without that (#722). In the
    // second look, and in every pass of the layout, whether it goes on from
    // the pass before or looks in that pass the time before: a twentieth at most.
    // Guard: those passes do find many labels.
    expect(refresh.layout.found).toBeGreaterThan(1000);
    expect(refresh.again.found).toBeGreaterThan(100);
    expect(refresh.layout.gathered).toBeLessThan(refresh.layout.found / 20);
    expect(refresh.again.gathered).toBeLessThan(refresh.again.found / 20);
    expect(same.layout.passes + same.again.passes).toBe(0);
  });

  test('it moves port labels only, each to a spot with no problem, and leaves no label with a problem it had not', () => {
    const [now, was] = [viewed().drawn, viewed(true).drawn];
    const moved = Object.keys(now.spots).filter((key) => now.spots[key] !== was.spots[key]);
    // Guard: both draw the same labels.
    expect(Object.keys(now.spots)).toEqual(Object.keys(was.spots));
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.filter((key) => !key.startsWith('port "'))).toEqual([]);
    const before = new Map(was.problems.map((p) => [p.key, p.px]));
    expect(now.problems.filter((p) => !(p.px <= (before.get(p.key) ?? 0) + 0.01)).map((p) => p.key)).toEqual([]);
    const inTrouble = (key: string) => now.problems.some((p) => p.key.split(' × ').includes(key));
    expect(moved.filter(inTrouble)).toEqual([]);
    expect(now.problems.length).toBeLessThan(was.problems.length);
  });
});
