// Scale budgets (#561): how much work the panel does to draw a 500-node,
// 1,000-link map with zones, on its first render, on a refresh, on a mouse
// move over a link and on each move of a node drag. Counted, not timed, so
// they hold on any CI runner: passes of the panel body (one a refresh and one
// a drag move, #722), drawn-link and drawn-node generations, zone layout
// passes, and the series names worked out. A change that makes any of them
// grow fails here. Browser timings for the same maps are in
// website/docs/performance.md, measured with scripts/perf/measure.js; the
// maps come from scripts/perf/large-map.js, the generator both use.
//
// The O(n²) paths found by #561 have their own tests next to their code: the
// series-name index (WeathermapPanel.perf.test.tsx), the link stroke index
// (WeathermapPanel.linkEnds.test.tsx) and the memory one
// (WeathermapPanel.memory.test.tsx). These budgets cover the whole render.
import React from 'react';
import { setFlagsFromString } from 'v8';
import { runInNewContext } from 'vm';
import {
  DataFrame,
  FieldType,
  getDefaultRelativeTimeRange,
  getFieldDisplayName,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, Node, SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import {
  clearOfBoxes,
  generateBasicLink,
  generateBasicNode,
  handleVersionedStateUpdates,
  isLayerVisible,
  labelHitsBoxes,
} from 'utils';
import { layoutZones } from 'zones';
import { growLabels, nearestClearAlong } from 'labelGrowth';
import { largeMap, seriesName } from '../scripts/perf/large-map';

// Each counter is a wrapped module export, as in the perf and hover-render
// tests (jest.spyOn on an ES export is unreliable under @swc/jest).
jest.mock('utils', () => {
  const actual = jest.requireActual('utils');
  return {
    ...actual,
    isLayerVisible: jest.fn(actual.isLayerVisible),
    labelHitsBoxes: jest.fn(actual.labelHitsBoxes),
    clearOfBoxes: jest.fn(actual.clearOfBoxes),
  };
});
jest.mock('zones', () => {
  const actual = jest.requireActual('zones');
  return { ...actual, layoutZones: jest.fn(actual.layoutZones) };
});
// The growth pass hands each label's place function `around`, its lookup of
// what is near a box: every call of it is counted (mockLookups), and the
// labels it grows.
jest.mock('labelGrowth', () => {
  const actual = jest.requireActual('labelGrowth');
  const lookups = { calls: 0, labels: 0 };
  type Item = { place: (size: number, around: (...a: unknown[]) => unknown, ...rest: unknown[]) => unknown };
  return {
    ...actual,
    mockLookups: lookups,
    growLabels: jest.fn((items: Item[], ...rest: unknown[]) => {
      lookups.labels += items.length;
      return actual.growLabels(
        items.map((it) => ({
          ...it,
          place: (size: number, around: (...a: unknown[]) => unknown, ...more: unknown[]) =>
            it.place(
              size,
              (...a: unknown[]) => {
                lookups.calls++;
                return around(...a);
              },
              ...more
            ),
        })),
        ...rest
      );
    }),
    nearestClearAlong: jest.fn(actual.nearestClearAlong),
  };
});
const lookups: { calls: number; labels: number } = jest.requireMock('labelGrowth').mockLookups;
jest.mock('@grafana/data', () => {
  const actual = jest.requireActual('@grafana/data');
  return { ...actual, getFieldDisplayName: jest.fn(actual.getFieldDisplayName) };
});
// The tooltip graph is Grafana's uPlot chart: not what is counted here.
jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));

// Garbage collection on demand, for the memory budget (as in
// WeathermapPanel.memory.test.tsx).
setFlagsFromString('--expose-gc');
const gc: () => void = runInNewContext('gc');

const NODES = 500;
const LINKS = 1000;

const wm: Weathermap = handleVersionedStateUpdates(largeMap({ nodes: NODES, links: LINKS, zones: true }), theme);
const ZONES = wm.zones!.length;
const SERIES = LINKS * 2 + NODES;
const FIRST_NODE_LABEL = wm.nodes[0].label!;
// Drill-down links are resolved only while a drawn link or node is
// generated, so one of each counts generations of all of them.
const LINK_PROBE = 'https://example.com/link-probe';
const NODE_PROBE = 'https://example.com/node-probe';
wm.links[0].sides.A.dashboardLink = LINK_PROBE;
wm.nodes[0].dashboardLink = NODE_PROBE;

// One frame per series, as Prometheus and TestData return them. `tick`
// changes every value, as a refresh does.
const update = (tick: number): PanelData => {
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
      ...Array.from({ length: LINKS * 2 }, (_, i) => frame(seriesName('link', i), ((i * 7919 + tick) % 1000) * 1e7)),
      ...Array.from({ length: NODES }, (_, i) => frame(seriesName('node', i), 1)),
    ],
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelData;
};

// Template variables resolve through replaceVariables while a link or node
// is generated, so the calls for one link's and one node's drill-down link
// count generations of every drawn link and node (as in #553's test).
const calls: string[] = [];
const replaceVariables = (s: string) => {
  calls.push(s);
  return s;
};

const props = (data: PanelData, map: Weathermap = wm): PanelProps<SimpleOptions> =>
  ({
    id: 1,
    data,
    timeRange: data.timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: map },
    width: 1600,
    height: 900,
    replaceVariables,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

interface Work {
  renders: number;
  linkGenerations: number;
  nodeGenerations: number;
  zoneLayouts: number;
  labelGrowths: number;
  boxChecks: number;
  stretchChecks: number;
  lookupsPerLabel: number;
  namesPerSeries: number;
}
const counting = (run: () => void): Work => {
  calls.length = 0;
  (isLayerVisible as jest.Mock).mockClear();
  (layoutZones as jest.Mock).mockClear();
  (growLabels as jest.Mock).mockClear();
  (nearestClearAlong as jest.Mock).mockClear();
  (labelHitsBoxes as jest.Mock).mockClear();
  (clearOfBoxes as jest.Mock).mockClear();
  (getFieldDisplayName as jest.Mock).mockClear();
  lookups.calls = 0;
  lookups.labels = 0;
  run();
  return {
    // The panel body asks once per render whether value labels are visible.
    renders: (isLayerVisible as jest.Mock).mock.calls.filter((c) => c[1] === 'valueLabels').length,
    linkGenerations: calls.filter((s) => s === LINK_PROBE).length,
    nodeGenerations: calls.filter((s) => s === NODE_PROBE).length,
    zoneLayouts: (layoutZones as jest.Mock).mock.calls.length,
    labelGrowths: (growLabels as jest.Mock).mock.calls.length,
    // Boxes the panel tested a label against: labelHitsBoxes(center, half,
    // boxes) and clearOfBoxes(origin, dir, from, half, boxes, max).
    boxChecks:
      (labelHitsBoxes as jest.Mock).mock.calls.reduce((n, c) => n + c[2].length, 0) +
      (clearOfBoxes as jest.Mock).mock.calls.reduce((n, c) => n + c[4].length, 0),
    // Boxes a growing value label was tested against over its stretch of
    // its link: nearestClearAlong(path, home, lo, hi, hw, hh, boxes, gap).
    // Only those: not the lookups that found them, nor anything else the
    // growth pass does (see the long-links map below).
    stretchChecks: (nearestClearAlong as jest.Mock).mock.calls.reduce((n, c) => n + c[6].length, 0),
    // Lookups of what is near a label (`around`) the labels made as they
    // grew, by label grown.
    lookupsPerLabel: lookups.labels > 0 ? lookups.calls / lookups.labels : 0,
    namesPerSeries: (getFieldDisplayName as jest.Mock).mock.calls.length / SERIES,
  };
};

const report = (name: string, work: Work) => {
  if (process.env.SCALE_REPORT) {
    process.stdout.write(`${name}: ${JSON.stringify(work)}\n`);
  }
};

describe(`a ${NODES}-node, ${LINKS}-link map with ${ZONES} zones stays within its work budget (#561)`, () => {
  // One mount for the viewer's scenarios, in order, to keep the suite quick:
  // the first render, a refresh, then mouse moves over a link.
  test('viewing: first render, a refresh, mouse moves over a link, then memory across refreshes', async () => {
    let rerender: ReturnType<typeof render>['rerender'] = () => undefined;
    let mountMs = 0;
    const first = counting(() => {
      const start = performance.now();
      rerender = render(<WeathermapPanel {...props(update(0))} />).rerender;
      mountMs = performance.now() - start;
    });
    report('first render', first);
    // The map is what the budgets are about: every link and zone is drawn.
    expect(screen.getAllByTestId('link')).toHaveLength(LINKS);
    expect(screen.getAllByTestId('zone')).toHaveLength(ZONES);
    expect(screen.getAllByTestId('link-value-label').length).toBeGreaterThanOrEqual(LINKS);
    // Links and nodes are generated once, in one pass of the panel body,
    // which lays the zones out once (#722). (The legend boxes they keep
    // clear of are measured after a render, and cost one more only when they
    // change: here they don't.)
    expect(first.linkGenerations).toBe(1);
    expect(first.nodeGenerations).toBe(1);
    expect(first.renders).toBe(1);
    expect(first.zoneLayouts).toBe(1);
    // Every series is named a fixed number of times, not once per node.
    expect(first.namesPerSeries).toBeLessThanOrEqual(6);
    // The one timed budget, and a loose one: ten times what this render
    // takes on a laptop, so a CI runner never trips it, while the O(nodes x
    // links) paths fixed in #722 took four times as long as that.
    expect(mountMs).toBeLessThan(10_000);

    const refresh = counting(() => rerender(<WeathermapPanel {...props(update(1))} />));
    report('refresh', refresh);
    expect(refresh.linkGenerations).toBe(1);
    expect(refresh.nodeGenerations).toBe(1);
    // One pass of the panel body, which lays the zones out once (#722). The
    // drawn nodes and links were state set while rendering, and React ran
    // the body again for it: two passes a refresh, and a drag move.
    expect(refresh.renders).toBe(1);
    expect(refresh.zoneLayouts).toBe(1);
    expect(refresh.namesPerSeries).toBeLessThanOrEqual(6);

    const link = screen.getAllByTestId('link')[LINKS / 2].firstChild as Element;
    const moves = 5;
    const hover = counting(() => {
      for (let i = 0; i < moves; i++) {
        act(() => {
          fireEvent.mouseMove(link, { clientX: 300 + i, clientY: 200 });
        });
      }
    });
    report(`hover x${moves}`, hover);
    expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();
    expect(hover.renders).toBeLessThanOrEqual(moves);
    expect(hover.linkGenerations).toBe(0);
    expect(hover.nodeGenerations).toBe(0);
    expect(hover.zoneLayouts).toBe(hover.renders);
    // The tooltip graph finds the hovered link's two series once, when the
    // link is first hovered, not on every move.
    expect(hover.namesPerSeries).toBeLessThanOrEqual(2);

    // Memory stays flat across refreshes: the same DOM, and the updates the
    // panel has drawn and replaced are collected. The newest two may stay
    // (the drawn state remembers what it was built from); the first three of
    // six must go. A refresh that keeps its data costs the size of a data
    // update every time (45 MB at this size in a browser, #722).
    const domNodes: number[] = [];
    const watched: Array<WeakRef<object>> = [];
    for (let tick = 2; tick < 8; tick++) {
      const data = update(tick);
      if (watched.length < 3) {
        watched.push(new WeakRef(data.series));
      }
      rerender(<WeathermapPanel {...props(data)} />);
      domNodes.push(document.getElementsByTagName('*').length);
    }
    expect(new Set(domNodes).size).toBe(1);
    // The counters above record every call's arguments, data included.
    jest.clearAllMocks();
    let alive = watched.length;
    await act(async () => {
      for (let i = 0; i < 3 && alive > 0; i++) {
        // A WeakRef keeps its target until the job that made or read it ends.
        await new Promise((r) => setTimeout(r, 0));
        gc();
        await new Promise((r) => setTimeout(r, 0));
        alive = watched.filter((ref) => ref.deref() !== undefined).length;
      }
    });
    expect(alive).toBe(0);
    // A minute: a 2-core CI runner renders this map several times slower than
    // a laptop, and a full garbage collection in a busy Jest worker can take
    // seconds. Nothing here is timed but the first render, above.
  }, 60_000);

  test('each move of a node drag generates the links once and the nodes never', () => {
    const getSearch = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      render(<WeathermapPanel {...props(update(0))} />);
      const node = screen.getByText(FIRST_NODE_LABEL).closest('g')!;
      fireEvent.mouseDown(node, { clientX: 100, clientY: 100 });
      const moves = 5;
      const drag = counting(() => {
        for (let i = 1; i <= moves; i++) {
          fireEvent.mouseMove(document, { clientX: 100 + 5 * i, clientY: 100 });
        }
      });
      report(`drag x${moves}`, drag);
      fireEvent.mouseUp(document, { clientX: 125, clientY: 100 });
      // One pass of the panel body a move, as for a refresh (#722).
      expect(drag.renders).toBe(moves);
      expect(drag.linkGenerations).toBe(moves);
      expect(drag.nodeGenerations).toBe(0);
      expect(drag.zoneLayouts).toBe(moves);
      expect(drag.namesPerSeries).toBe(0);
    } finally {
      getSearch.mockRestore();
    }
  });
});

// The same map with what 1.8.3 adds to a link and its labels: a type on
// every link (its marker placed clear of the labels), a name, port labels,
// and Minimum Label Size, which grows every label of a big map fitted to a
// panel (here drawn at about 0.4). Each is laid out once per pass. A drag
// move takes the same path as a refresh (links regenerated, labels grown
// once), as the first describe's drag test counts, so it is not mounted
// again here: growing every label of this map takes about a second in jsdom.
const full: Weathermap = handleVersionedStateUpdates(
  largeMap({
    nodes: NODES,
    links: LINKS,
    zones: true,
    linkTypes: true,
    linkNames: true,
    portLabels: true,
    minLabelSize: 9,
  }),
  theme
);
full.links[0].sides.A.dashboardLink = LINK_PROBE;
full.nodes[0].dashboardLink = NODE_PROBE;

describe(`the ${NODES}-node map with link types, names, port labels and Minimum Label Size (#561)`, () => {
  test('first render and a refresh lay each of them out once', () => {
    let rerender: ReturnType<typeof render>['rerender'] = () => undefined;
    const first = counting(() => {
      rerender = render(<WeathermapPanel {...props(update(0), full)} />).rerender;
    });
    report('1.8.3 features, first render', first);
    // What the budgets are about is drawn: every link with its marker and
    // its two port labels.
    expect(screen.getAllByTestId('link')).toHaveLength(LINKS);
    // On a map this dense a marker with no clear spot goes without (#268):
    // 228 of the 1,000 find one. With the minimum off it is 189, and 1.8.9
    // drew 230 with it on. A marker is placed after the labels, in the room
    // they leave on its link. Off, the pills are small and by the link's
    // ends. A grown pill grows over its own link's arrowheads, as in 1.8.9,
    // but stays clear of other links' arrowheads and lines and within reach
    // of where it is laid out (#722). So some grow where they are and take
    // room a marker would have had there: the labels are served first, and
    // 2 fewer links show their type. Evened out over the whole map, and not
    // link by link, the labels left room for 218.
    expect(screen.getAllByTestId('link-type-marker')).toHaveLength(228);
    expect(screen.getAllByText(/^et-0\/[01]\/\d+$/)).toHaveLength(2 * LINKS);
    expect(first.linkGenerations).toBe(1);
    expect(first.nodeGenerations).toBe(1);
    expect(first.renders).toBe(1);
    expect(first.zoneLayouts).toBe(1);
    // The growth pass works on every label of the map at once: once a
    // render, never once per label or per pass of the body.
    expect(first.labelGrowths).toBe(1);
    expect(first.namesPerSeries).toBeLessThanOrEqual(6);

    const refresh = counting(() => rerender(<WeathermapPanel {...props(update(1), full)} />));
    report('1.8.3 features, refresh', refresh);
    expect(refresh.linkGenerations).toBe(1);
    expect(refresh.nodeGenerations).toBe(1);
    expect(refresh.renders).toBe(1);
    expect(refresh.zoneLayouts).toBe(1);
    expect(refresh.labelGrowths).toBe(1);
    expect(refresh.namesPerSeries).toBeLessThanOrEqual(6);
    // The boxes the labels were tested against: those near each label, from
    // grids of the nodes, pills and port labels (#722), about 240 a link
    // (320 in 1.8.16, which tried a size with no room again and again).
    // Testing each port label and ✕ badge against every node and pill on
    // the map, as before them, is 1,150 a link, and grows with the map.
    expect(first.boxChecks).toBeLessThan(290 * LINKS);
    expect(refresh.boxChecks).toBeLessThan(290 * LINKS);
    // What the labels looked up as they grew (#722): 28 lookups of what is
    // near a label (`around`) for each label, on the first render and on a
    // refresh. 1.8.16 made 40: a size a label had no room for was tried again
    // where nothing near had changed, and larger ones after it
    // (growthShortCuts). So under 34, which that breaks; and over 5, as a
    // label that grows looks at least once for each size it tries: a budget
    // met by not looking would say nothing.
    for (const work of [first, refresh]) {
      expect(work.lookupsPerLabel).toBeLessThan(34);
      expect(work.lookupsPerLabel).toBeGreaterThan(5);
    }
  }, 60_000);
});

// A map of long links (#722): two columns of nodes 1440 apart, each left
// node linked to three right ones, so every link runs the width of the map
// and crosses most of the others. A growing value label looks for room on
// its own stretch of its link (no more than 120 from where it is laid out),
// and is tested against what is near that stretch: 615 boxes a link here,
// on the first render and on a refresh. Tested against everything near the
// whole link it is 1,900 a link (1.8.9), and with the links' lines in its
// way as well 13,700 a link: a refresh of 480 such links then took 1.6 s
// where it takes 0.3 s with the option off.
//
// What this bounds, and what it does not. It counts one thing: the boxes
// handed to the search along a stretch (nearestClearAlong), on this map. So
// it fails when a label is again tested against what is near its whole
// link, or against every line of the map.
// - It is not a bound on a link at any size. Every link here crosses most
//   of the others, so what is near a stretch grows with the map: 316 boxes
//   a link with 120 links, 615 with these 240, 951 with 480. The budget
//   below is for this map.
// - It is not a bound on the time the growth pass takes. Looking up what is
//   around a label, cutting a turned shape into level boxes and the last
//   check that everything moved fits are inside labelGrowth.ts and the
//   panel, and are not counted: a change there can cost several times the
//   time with this count as it was. Nothing in this file times the growth
//   pass (the one timed budget, above, is of a map drawn with the option
//   off, and a loose one).
const LONG_ROWS = 80;
const LONG_LINKS = 3 * LONG_ROWS;
const longLinks = (): Weathermap => {
  const map = handleVersionedStateUpdates(getData(theme), theme);
  map.settings.panel.panelSize = { width: 1600, height: 900 };
  map.settings.fontSizing.minOnScreen = 9;
  const column = (name: string, x: number): Node[] =>
    Array.from({ length: LONG_ROWS }, (_, k) =>
      generateBasicNode(`${name}${k}`, [x, 20 + (860 * k) / (LONG_ROWS - 1)], theme)
    );
  const [left, right] = [column('L', 80), column('R', 1520)];
  map.nodes = [...left, ...right];
  map.links = left.flatMap((a, k) =>
    [0, 1, 2].map((s) => {
      const z = right[(k + s * 7) % LONG_ROWS];
      const link = generateBasicLink([a, z]);
      link.id = `long-${k}-${s}`;
      (['A', 'Z'] as const).forEach((side) => {
        link.sides[side].anchor = Anchor.Center;
        link.sides[side].query = 'traffic';
      });
      a.anchors[Anchor.Center].numLinks++;
      z.anchors[Anchor.Center].numLinks++;
      return link;
    })
  );
  return map;
};
const traffic = (value: number): PanelData =>
  ({
    state: LoadingState.Done,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'Value', type: FieldType.number, values: [value, value], config: { displayNameFromDS: 'traffic' } },
        ],
      }),
    ],
    timeRange: getDefaultRelativeTimeRange(),
  }) as unknown as PanelData;

describe(`a map of ${LONG_LINKS} links that run its whole width, with Minimum Label Size (#722)`, () => {
  test('the boxes a growing value label is tested against along its stretch stay within this map’s budget', () => {
    const map = longLinks();
    let rerender: ReturnType<typeof render>['rerender'] = () => undefined;
    const first = counting(() => {
      rerender = render(<WeathermapPanel {...props(traffic(2e6), map)} />).rerender;
    });
    report('long links, first render', first);
    expect(screen.getAllByTestId('link')).toHaveLength(LONG_LINKS);
    expect(screen.getAllByTestId('link-value-label')).toHaveLength(2 * LONG_LINKS);
    expect(first.labelGrowths).toBe(1);
    const refresh = counting(() => rerender(<WeathermapPanel {...props(traffic(3e6), map)} />));
    report('long links, refresh', refresh);
    expect(refresh.labelGrowths).toBe(1);
    // The labels did look for room: the budget is not met by not looking.
    expect((nearestClearAlong as jest.Mock).mock.calls.length).toBeGreaterThan(LONG_LINKS);
    // 615 a link, first render and refresh alike. Under 1,000: well clear
    // of the 1,900 of the whole link, with room for a label to try a few
    // more spots. And over 300, so the count is of this map as described: a
    // budget met because the labels stopped looking would say nothing.
    for (const work of [first, refresh]) {
      expect(work.stretchChecks).toBeLessThan(1000 * LONG_LINKS);
      expect(work.stretchChecks).toBeGreaterThan(300 * LONG_LINKS);
    }
  }, 60_000);
});
