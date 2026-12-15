// Link labels keep clear of what hides them (labelClearance.ts, #722), as
// the panel draws them. Each map here is one of the spots seen crowded on a
// demo, cut down to the nodes and links that make it:
//
// - a link so short that both its value labels were stacked under its node;
// - a port label on a parallel pair, crossed by the other link's line;
// - a value label half under a node its link passes;
// - a value label on a parallel pair, on the other link's line and arrowheads.
//
// Every map is drawn twice: with the clearance step as it is, and with a
// stand-in that moves nothing (how the panel placed labels before). The
// stand-in drawing must show the problem, so each test is about something
// real, and the drawing with the step must not.
//
// Text widths: jsdom's canvas gives 1 px per character;
// measureTextLikeABrowser makes it about 0.55 em, as the label overlap tests
// do, so the boxes are the size a browser draws.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { type Box, generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import type { Label as ClearLabel, Obstacle } from './labelClearance';
import {
  labelBoxes,
  labelProblems,
  mapSvg,
  measureTextLikeABrowser,
  PortLabelLine,
  portLabelLines,
} from './test/labelBoxes';
import { useLegendSpots } from './legendPlacement';
import { MapContent } from './legendContent';

// What the panel gives its legend placement to keep clear of (#557), read from the call.
jest.mock('./legendPlacement', () => {
  const actual = jest.requireActual('./legendPlacement');
  return { ...actual, useLegendSpots: jest.fn(actual.useLegendSpots) };
});
const useLegendSpotsMock = useLegendSpots as jest.Mock;

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
// The step, or a stand-in that leaves every label where it is laid out.
// `seen`: what it was given, call by call, when `record` is on. `judged`: how
// many labels each look at the labels' problems was about.
const step = {
  on: true,
  calls: 0,
  edgeless: false,
  unbounded: false,
  record: false,
  seen: [] as Array<{ labels: ClearLabel[]; obstacles: Obstacle[]; region: Box | null }>,
  judged: [] as number[],
};
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    // `unbounded`: the step with no bound on its work, in a pass or in all.
    workBudget: (count: number) => (step.unbounded ? Infinity : actual.workBudget(count)),
    labelTrouble: (placed: unknown[], obstacles: unknown, only?: number[]) => {
      step.judged.push(only ? only.length : placed.length);
      return actual.labelTrouble(placed, obstacles, only);
    },
    clearLabels: (labels: unknown[], ...rest: unknown[]) => {
      step.calls++;
      if (step.record) {
        step.seen.push({ labels, obstacles: rest[0], region: rest[1] } as (typeof step.seen)[number]);
      }
      if (!step.on) {
        return labels.map(() => null);
      }
      if (step.unbounded) {
        return actual.clearLabels(labels, rest[0], rest[1], Infinity, rest[3]);
      }
      // `edgeless`: the step as it is, not told where the map ends.
      return step.edgeless ? actual.clearLabels(labels, rest[0], null) : actual.clearLabels(labels, ...rest);
    },
  };
});
const theStep = jest.requireActual('./labelClearance') as typeof import('./labelClearance');
// Text as wide as measureTextLikeABrowser makes it, or, with `narrowOnes`, in
// a font whose 1 is narrower than its other digits, as most are.
const font = { narrowOnes: false };
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return {
    ...actual,
    measureText: (text: string, fontSize: number) =>
      font.narrowOnes
        ? {
            width: Array.from(text).reduce((w, ch) => w + (ch === '1' ? 0.3 : 0.55) * fontSize, 0),
            actualBoundingBoxAscent: 0.7 * fontSize,
          }
        : actual.measureText(text, fontSize),
  };
});
measureTextLikeABrowser();

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
// Each link side reads its own series: `in` and `out`, in bits per second.
const series = (values: { in: number; out: number }) => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [values.in, values.in] },
      { name: 'out', type: FieldType.number, values: [values.out, values.out] },
    ],
  }),
];
const DATA = { in: 553.2e6, out: 259e6 };

const nodeAt = (label: string, position: [number, number]): Node => generateBasicNode(label, position, theme);
const link = (a: Node, z: Node, edit: (l: Link) => void = () => {}): Link => {
  const l = generateBasicLink([a, z]);
  l.id = `${a.label}-${z.label}-${a.anchors[Anchor.Center].numLinks}`;
  l.sides.A = { ...l.sides.A, anchor: Anchor.Center, query: 'in', bandwidth: 1e9 };
  l.sides.Z = { ...l.sides.Z, anchor: Anchor.Center, query: 'out', bandwidth: 1e9 };
  a.anchors[Anchor.Center].numLinks++;
  z.anchors[Anchor.Center].numLinks++;
  edit(l);
  return l;
};
const mapOf = (nodes: Node[], links: Link[], edit: (wm: Weathermap) => void = () => {}): Weathermap => {
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 800, height: 600 };
  edit(wm);
  return wm;
};

interface Drawing {
  problems: string[];
  labels: Record<string, string>;
  markup: string;
  // what the legends were given to keep clear of
  content: MapContent;
}
// The map as drawn: its label problems, where each link label is, and its markup.
const draw = (
  wm: Weathermap,
  on: boolean,
  opts: { width?: number; height?: number; data?: { in: number; out: number }; editing?: boolean } = {}
): Drawing => {
  step.on = on;
  const spy = opts.editing
    ? jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'))
    : null;
  try {
    const props = {
      id: 1,
      data: { state: LoadingState.Done, series: series(opts.data ?? DATA), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      width: opts.width ?? 800,
      height: opts.height ?? 600,
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
    const { container } = render(<WeathermapPanel {...props} />);
    const svg = mapSvg(container)!;
    const labels = Object.fromEntries(
      labelBoxes(svg)
        .filter((b) => b.kind === 'value' || b.kind === 'port')
        .map((b) => [b.key, b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ')])
    );
    const calls = useLegendSpotsMock.mock.calls;
    const content: MapContent = calls[calls.length - 1][6]();
    return { problems: labelProblems(svg).map((p) => p.key), labels, markup: svg.outerHTML, content };
  } finally {
    spy?.mockRestore();
    step.on = true;
    cleanup();
  }
};
const about = (problems: string[], what: RegExp) => problems.filter((p) => what.test(p));
const moved = (before: Drawing, after: Drawing) =>
  Object.keys(before.labels).filter((k) => before.labels[k] !== after.labels[k]);

// INET right above CORE-B on the drag demo: 30 px between their centres, 12 px
// of the link showing between the two boxes, less than a value label is high.
const shortLink = () => {
  const core = nodeAt('CORE-B', [400, 300]);
  const inet = nodeAt('INET', [404, 270]);
  return mapOf([core, inet], [link(core, inet)]);
};
// The TRANSIT pair of the BGP demo: two links 10 px apart, an AS number as
// the port label at each end.
const parallelPair = (edit: (l: Link, k: number) => void) => {
  const a = nodeAt('TRANSIT-A', [150, 120]);
  const z = nodeAt('EDGE1', [450, 420]);
  return mapOf(
    [a, z],
    [-5, 5].map((offset, k) =>
      link(a, z, (l) => {
        l.linkOffset = offset;
        edit(l, k);
      })
    )
  );
};
const asNumbers = () =>
  parallelPair((l, k) => {
    l.sides.A.portLabel = `AS6450${k}`;
    l.sides.Z.portLabel = `AS6500${k}`;
    l.valueLabels = false;
  });
// EDGE-1 to SITE-ATL on the drag demo, SITE-DFW sitting on the link where its
// value label goes.
const passedNode = () => {
  const edge = nodeAt('EDGE-1', [560, 160]);
  const atl = nodeAt('SITE-ATL', [140, 440]);
  const dfw = nodeAt('SITE-DFW', [258, 370]);
  return mapOf([edge, atl, dfw], [link(edge, atl)]);
};

describe('the crowded spots of the demos, drawn by the panel (#722)', () => {
  test('a link too short for its two value labels: neither is under a node, nor on the other', () => {
    const wm = shortLink();
    const before = draw(wm, false).problems;
    expect(about(before, /^node .* × value/).length).toBeGreaterThan(0);
    expect(about(before, /^value .* × value/)).toHaveLength(1);
    const after = draw(wm, true);
    expect(about(after.problems, /value/)).toEqual([]);
    expect(Object.keys(after.labels).filter((k) => k.startsWith('value'))).toHaveLength(2);
  });

  test('a port label on a parallel pair: no other link’s line runs through it', () => {
    const wm = asNumbers();
    const before = draw(wm, false);
    expect(about(before.problems, /^link .* × port/).length).toBeGreaterThan(0);
    const after = draw(wm, true);
    expect(about(after.problems, /port/)).toEqual([]);
    expect(Object.keys(after.labels).filter((k) => k.startsWith('port'))).toHaveLength(4);
  });

  test('a value label where its link passes another node: it is not under that node', () => {
    const wm = passedNode();
    const before = draw(wm, false);
    expect(about(before.problems, /^node "SITE-DFW" × value/)).toHaveLength(1);
    const after = draw(wm, true);
    expect(after.problems).toEqual([]);
    // Only the label that was under the node moved.
    expect(moved(before, after)).toHaveLength(1);
  });

  test('value labels on a parallel pair: none sits on the other link’s line or arrowheads', () => {
    const wm = parallelPair(() => {});
    const before = draw(wm, false);
    expect(about(before.problems, /^link .* × value/).length).toBeGreaterThan(0);
    const after = draw(wm, true);
    expect(after.problems).toEqual([]);
    expect(Object.keys(after.labels)).toHaveLength(4);
  });
});

describe('the legends keep clear of the labels where they are drawn (#557)', () => {
  const corner = (corners: string) => corners.split(' ')[0].split(',').map(Number);
  const wide = (corners: string) => {
    const xs = corners.split(' ').map((c) => Number(c.split(',')[0]));
    return Math.max(...xs) - Math.min(...xs);
  };

  test('the legends are given a label that moved where it is now, not where it was laid out', () => {
    const wm = passedNode();
    const before = draw(wm, false);
    const after = draw(wm, true);
    const [label] = moved(before, after);
    expect(after.content.boxes).toHaveLength(before.content.boxes.length);
    const changed = after.content.boxes.flatMap((now, k) => {
      const was = before.content.boxes[k];
      return now.left !== was.left || now.top !== was.top ? [{ was, now }] : [];
    });
    // One box of the content is elsewhere: the label's, moved as far as the label, at the panel's scale.
    expect(changed).toHaveLength(1);
    const scale = changed[0].now.width / wide(after.labels[label]);
    const [fromX, fromY] = corner(before.labels[label]);
    const [toX, toY] = corner(after.labels[label]);
    expect(Math.hypot(toX - fromX, toY - fromY)).toBeGreaterThan(5);
    expect(changed[0].now.left - changed[0].was.left).toBeCloseTo((toX - fromX) * scale, 1);
    expect(changed[0].now.top - changed[0].was.top).toBeCloseTo((toY - fromY) * scale, 1);
  });

  // The labels are placed without a look at the legends, and the legends
  // then keep clear of the labels: one pass, with nothing to settle. A legend
  // put right over a label that moved, and over where it was laid out, moves
  // no label, and is given the same content.
  test('a legend over a label does not move the label: the labels first, the legends round them', () => {
    const wm = passedNode();
    step.calls = 0;
    const plain = draw(wm, true);
    const calls = step.calls;
    const [label] = moved(draw(wm, false), plain);
    const [x, y] = corner(plain.labels[label]);
    step.calls = 0;
    const under = draw(
      mapOf(wm.nodes, wm.links, (m) => {
        m.settings.scale.position = { x: x - 20, y: y - 20 };
      }),
      true
    );
    expect(under.labels).toEqual(plain.labels);
    expect(under.content).toEqual(plain.content);
    expect(step.calls).toBe(calls);
  });
});

// The layout is worked out again only when something it is worked out from
// changes: `step.calls` counts the times the step ran.
describe('the layout is kept from render to render', () => {
  const propsOf = (wm: Weathermap, data = DATA) =>
    ({
      id: 1,
      data: { state: LoadingState.Done, series: series(data), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      width: 800,
      height: 600,
      onOptionsChange: jest.fn(),
    }) as unknown as PanelProps<SimpleOptions>;
  const spots = (container: HTMLElement) =>
    Object.fromEntries(
      labelBoxes(mapSvg(container)!)
        .filter((b) => b.kind === 'value' || b.kind === 'port')
        .map((b) => [
          b.key.replace(/"[^"]*"/, ''),
          b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' '),
        ])
    );
  afterEach(cleanup);

  test('a hover, or a render with nothing new, does not work the layout out again', () => {
    const props = propsOf(passedNode());
    step.calls = 0;
    const { container, rerender } = render(<WeathermapPanel {...props} />);
    const calls = step.calls;
    expect(calls).toBeGreaterThan(0);
    const first = spots(container);
    rerender(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(container.querySelector('[data-testid="link-value-label"]')!);
    fireEvent.mouseOut(container.querySelector('[data-testid="link-value-label"]')!);
    expect(step.calls).toBe(calls);
    expect(spots(container)).toEqual(first);
  });

  test('a data refresh that changes the digits, not what is drawn where, does not work it out again', () => {
    const wm = passedNode();
    step.calls = 0;
    const { container, rerender } = render(<WeathermapPanel {...propsOf(wm, { in: 111e6, out: 444e6 })} />);
    const calls = step.calls;
    expect(calls).toBeGreaterThan(0);
    const first = spots(container);
    rerender(<WeathermapPanel {...propsOf(wm, { in: 888e6, out: 777e6 })} />);
    // Guard: the new data is drawn.
    expect(container.textContent).toContain('888');
    expect(step.calls).toBe(calls);
    expect(spots(container)).toEqual(first);
  });

  test('a node moved off the link: the layout is worked out again, and is the one a new panel draws', () => {
    const wm = passedNode();
    step.calls = 0;
    const { container, rerender } = render(<WeathermapPanel {...propsOf(wm)} />);
    const calls = step.calls;
    const first = spots(container);
    const apart = structuredClone(wm);
    apart.nodes.find((n) => n.label === 'SITE-DFW')!.position = [500, 500];
    rerender(<WeathermapPanel {...propsOf(apart)} />);
    expect(step.calls).toBeGreaterThan(calls);
    const now = spots(container);
    expect(now).not.toEqual(first);
    cleanup();
    const fresh = render(<WeathermapPanel {...propsOf(apart)} />);
    expect(now).toEqual(spots(fresh.container));
  });
});

describe('while a node is dragged the labels are held, and cleared again when it is dropped', () => {
  const propsOf = (wm: Weathermap) =>
    ({
      id: 1,
      data: { state: LoadingState.Done, series: series(DATA), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      width: 800,
      height: 600,
      onOptionsChange: jest.fn(),
    }) as unknown as PanelProps<SimpleOptions>;
  const spots = (container: HTMLElement) =>
    Object.fromEntries(
      labelBoxes(mapSvg(container)!)
        .filter((b) => b.kind === 'value' || b.kind === 'port')
        .map((b) => [
          b.key.replace(/"[^"]*"/, ''),
          b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' '),
        ])
    );
  const nodeOf = (container: HTMLElement, label: string) =>
    Array.from(container.querySelectorAll('text'))
      .find((t) => t.textContent === label)!
      .closest('g')!;
  // The link past SITE-DFW, its value label moved off that node, and a node
  // of its own that no link ends at.
  const withSpare = () => {
    const wm = passedNode();
    wm.nodes.push(nodeAt('SPARE', [650, 500]));
    return wm;
  };
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => {
    cleanup();
    step.on = true;
    editing.mockRestore();
  });
  // The map as it stands in the middle of a drag of `label` by (dx, dy), with the step or the stand-in.
  const held = (wm: Weathermap, label: string, dx: number, dy: number, on: boolean) => {
    step.on = on;
    const props = propsOf(wm);
    const view = render(<WeathermapPanel {...props} />);
    const first = spots(view.container);
    const from = nodeOf(view.container, label).getAttribute('transform');
    step.calls = 0;
    fireEvent.mouseDown(nodeOf(view.container, label), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: dx / 2, clientY: dy / 2 });
    fireEvent.mouseMove(document, { clientX: dx, clientY: dy });
    // Guard: the node is dragged.
    expect(nodeOf(view.container, label).getAttribute('transform')).not.toBe(from);
    return { ...view, props, first, during: spots(view.container), calls: step.calls };
  };

  test('a node no link ends at: no move of it clears the labels again, and every label keeps its spot', () => {
    const laidOut = held(withSpare(), 'SPARE', 60, -40, false);
    fireEvent.mouseUp(document);
    cleanup();
    const drag = held(withSpare(), 'SPARE', 60, -40, true);
    // Guard: a label is where the step put it.
    expect(drag.first).not.toEqual(laidOut.first);
    expect(drag.calls).toBe(0);
    expect(drag.during).toEqual(drag.first);
    fireEvent.mouseUp(document);
  });

  test('the node a link ends at: its labels are drawn where they are laid out while it moves', () => {
    const laidOut = held(withSpare(), 'EDGE-1', -40, 30, false);
    fireEvent.mouseUp(document);
    cleanup();
    const drag = held(withSpare(), 'EDGE-1', -40, 30, true);
    expect(drag.calls).toBe(0);
    // Guard: a label was where the step put it, and the link moved with its node.
    expect(drag.first).not.toEqual(laidOut.first);
    expect(laidOut.during).not.toEqual(laidOut.first);
    expect(drag.during).toEqual(laidOut.during);
    fireEvent.mouseUp(document);
  });

  test('dropped: the labels are cleared for where the node is now, as a new panel draws them', () => {
    const drag = held(withSpare(), 'EDGE-1', -40, 30, true);
    fireEvent.mouseUp(document);
    expect(step.calls).toBeGreaterThan(0);
    const dropped = spots(drag.container);
    const saved = (drag.props.onOptionsChange as jest.Mock).mock.calls.at(-1)![0].weathermap as Weathermap;
    // Guard: the node was saved where it was dropped.
    expect(saved.nodes.find((n) => n.label === 'EDGE-1')!.position).toEqual([520, 190]);
    cleanup();
    const fresh = render(<WeathermapPanel {...propsOf(saved)} />);
    expect(dropped).toEqual(spots(fresh.container));
    // Guard: the step has a label to move there.
    cleanup();
    step.on = false;
    expect(spots(render(<WeathermapPanel {...propsOf(saved)} />).container)).not.toEqual(dropped);
  });

  // What the legends keep clear of (#557) follows the labels: as held while
  // the node moves, as cleared once it is dropped (as for a waypoint, below).
  test('dropped: the legends are given the labels where they are cleared to, as a new panel gives them', () => {
    const boxes = (content: MapContent) =>
      content.boxes.map((b) => [b.left, b.top, b.width, b.height].map((v) => v.toFixed(2)).join(' ')).sort();
    const given = (): MapContent => useLegendSpotsMock.mock.calls.at(-1)![6]();
    const drag = held(withSpare(), 'EDGE-1', -40, 30, true);
    const during = given();
    fireEvent.mouseUp(document);
    const dropped = given();
    const saved = (drag.props.onOptionsChange as jest.Mock).mock.calls.at(-1)![0].weathermap as Weathermap;
    cleanup();
    render(<WeathermapPanel {...propsOf(saved)} />);
    expect(boxes(dropped)).toEqual(boxes(given()));
    expect(dropped.lines).toEqual(given().lines);
    // Guard: the drop moved a label, so the content held through the drag is not that one.
    expect(boxes(during)).not.toEqual(boxes(dropped));
  });
});

describe('no label is the worse for a move', () => {
  // The short link with a port label at each end, both clear as laid out.
  // Its two value labels are under the nodes; beside the nodes there is room
  // for one of them and the port labels, not for both. The second pill would
  // take a port label's spot and leave it nowhere clear to go: it stays.
  test('a pill that could only move where a port label is stays: the port labels keep clear', () => {
    const wm = shortLink();
    wm.links[0].sides.A.portLabel = 'Hu0/1';
    wm.links[0].sides.Z.portLabel = 'Hu0/9';
    const before = draw(wm, false);
    const after = draw(wm, true);
    expect(about(before.problems, /port /)).toEqual([]);
    expect(about(after.problems, /port /)).toEqual([]);
    expect(after.problems.filter((p) => !before.problems.includes(p))).toEqual([]);
    // Guard: the step did move a label, and cleared it.
    expect(moved(before, after).length).toBeGreaterThan(0);
    expect(after.problems.length).toBeLessThan(before.problems.length);
  });
});

describe('links drawn on one and the same line are one line', () => {
  // Three links between the same anchors lie on top of each other; the
  // collision solver (#179) has their pills apart along the line. A pill
  // there is on its own line, not on another link's: nothing moves.
  test('pills the collision solver spaced along the line stay on it', () => {
    const a = nodeAt('A', [150, 300]);
    const b = nodeAt('B', [650, 300]);
    const wm = mapOf([a, b], [link(a, b), link(a, b), link(a, b)], (m) => {
      m.settings.link.labelCollision = true;
    });
    const without = draw(wm, false);
    const withStep = draw(wm, true);
    // Guard: six pills, all on the one line, none on another.
    const heights = Object.entries(without.labels)
      .filter(([k]) => k.startsWith('value '))
      .map(([, corners]) =>
        corners
          .split(' ')
          .map((c) => c.split(',')[1])
          .sort()
          .join(' ')
      );
    expect(heights).toHaveLength(6);
    expect(new Set(heights).size).toBe(1);
    expect(about(without.problems, /^value .* × value /)).toEqual([]);
    expect(withStep.labels).toEqual(without.labels);
  });
});

describe('a label that was clear is drawn exactly where it was', () => {
  test('a map with room: the drawing is the same, byte for byte, with the step and without', () => {
    const a = nodeAt('A', [150, 150]);
    const b = nodeAt('B', [650, 150]);
    const c = nodeAt('C', [150, 450]);
    const d = nodeAt('D', [650, 450]);
    const wm = mapOf(
      [a, b, c, d],
      [link(a, b), link(c, d), link(a, c)].map((l, k) => {
        l.sides.A.portLabel = `xe-0/0/${k}`;
        l.sides.Z.portLabel = `xe-1/0/${k}`;
        return l;
      })
    );
    step.calls = 0;
    const without = draw(wm, false);
    const withStep = draw(wm, true);
    expect(without.problems).toEqual([]);
    expect(withStep.markup).toBe(without.markup);
    // The control: the panel did go through the step, for value labels and for port labels.
    expect(step.calls).toBeGreaterThanOrEqual(4);
    expect(Object.keys(withStep.labels)).toHaveLength(12);
  });

  test('on a crowded map only the labels with a problem move; every other label stays to the pixel', () => {
    // The pair of the BGP demo and, away from it, a link with nothing near it.
    const a = nodeAt('TRANSIT-A', [150, 120]);
    const z = nodeAt('EDGE1', [450, 420]);
    const p = nodeAt('P', [560, 100]);
    const q = nodeAt('Q', [740, 320]);
    const wm = mapOf(
      [a, z, p, q],
      [
        ...[-5, 5].map((offset) => link(a, z, (l) => (l.linkOffset = offset))),
        link(p, q, (l) => {
          l.sides.A.query = undefined;
          l.sides.Z.query = undefined;
          l.sides.A.portLabel = 'ge-0/0/1';
        }),
      ]
    );
    const before = draw(wm, false);
    const after = draw(wm, true);
    expect(after.problems).toEqual([]);
    const movedKeys = moved(before, after);
    expect(movedKeys.length).toBeGreaterThan(0);
    // Each label that moved is named in a problem of the drawing without the step.
    movedKeys.forEach((k) => expect(before.problems.some((p2) => p2.includes(k))).toBe(true));
    // The lone link's labels are where they were.
    ['port "ge-0/0/1"', 'value "n/a"', 'value "n/a" #2'].forEach((k) => {
      expect(after.labels[k]).toBeDefined();
      expect(after.labels[k]).toBe(before.labels[k]);
    });
  });
});

describe('the same map and sizes give the same spots', () => {
  test('drawn twice: every label in the same place', () => {
    const wm = parallelPair(() => {});
    expect(draw(wm, true).labels).toEqual(draw(wm, true).labels);
  });

  test('a refresh that only changes the digits moves no label', () => {
    const wm = parallelPair(() => {});
    const first = draw(wm, true, { data: { in: 553.2e6, out: 259e6 } });
    const next = draw(wm, true, { data: { in: 118.7e6, out: 604e6 } });
    const places = (d: Drawing) => Object.values(d.labels).sort();
    expect(Object.keys(first.labels)).not.toEqual(Object.keys(next.labels));
    expect(places(next)).toEqual(places(first));
  });
});

describe('a refresh in a font whose digits differ in width', () => {
  beforeEach(() => {
    font.narrowOnes = true;
  });
  afterEach(() => {
    font.narrowOnes = false;
  });
  const middles = (d: Drawing) =>
    Object.values(d.labels)
      .map((corners) => {
        const pts = corners.split(' ').map((c) => c.split(',').map(Number));
        return `${(pts.reduce((sum, p) => sum + p[0], 0) / 4).toFixed(1)},${(pts.reduce((sum, p) => sum + p[1], 0) / 4).toFixed(1)}`;
      })
      .sort();
  const widths = (d: Drawing) =>
    Object.values(d.labels).map((corners) => {
      const xs = corners.split(' ').map((c) => Number(c.split(',')[0]));
      return Math.max(...xs) - Math.min(...xs);
    });

  test.each([
    ['slid along its link, off a node', passedNode],
    ['stepped beside its line, off a parallel link', () => parallelPair(() => {})],
  ])('a value label that %s stays where it is when only its digits change', (_name, map) => {
    const wm = map();
    const ones = draw(wm, true, { data: { in: 111e6, out: 111e6 } });
    const eights = draw(wm, true, { data: { in: 888e6, out: 888e6 } });
    // The pills are drawn narrower with 1s than with 8s, and their middles are where they were.
    expect(Math.max(...widths(ones))).toBeLessThan(Math.max(...widths(eights)) - 5);
    expect(middles(ones)).toEqual(middles(eights));
    // And they did move: not where the panel lays them out.
    expect(middles(draw(wm, false, { data: { in: 888e6, out: 888e6 } }))).not.toEqual(middles(eights));
  });
});

describe('everywhere the map is drawn', () => {
  test('in the panel editor: the same spots as viewed', () => {
    const wm = passedNode();
    const viewed = draw(wm, true);
    const editing = draw(wm, true, { editing: true });
    expect(editing.problems).toEqual([]);
    expect(editing.labels).toEqual(viewed.labels);
  });

  test('a node dragged onto a link’s value label: the label moves off it; dragged away again, it is back', () => {
    const apart = passedNode();
    apart.nodes[2].position = [300, 520];
    const home = draw(apart, true);
    expect(home.problems).toEqual([]);
    expect(home.labels).toEqual(draw(apart, false).labels);
    const onIt = draw(passedNode(), true);
    expect(onIt.problems).toEqual([]);
    expect(moved(home, onIt)).toHaveLength(1);
    expect(draw(apart, true).labels).toEqual(home.labels);
  });

  // Minimum Label Size (#545) places the labels it grows itself, off nodes
  // and each other; the step leaves those alone and the two do not fight.
  test.each([
    [800, 600],
    [600, 450],
    [420, 300],
  ])('with Minimum Label Size at %i x %i: no value label is under a node or on a parallel line', (width, height) => {
    for (const map of [passedNode(), parallelPair(() => {}), shortLink()]) {
      map.settings.fontSizing.minOnScreen = 9;
      const drawn = draw(map, true, { width, height });
      expect(about(drawn.problems, /^(node|link) .* × value/)).toEqual([]);
      expect(Object.keys(drawn.labels).length).toBeGreaterThanOrEqual(2);
    }
  });

  test('a parallel pair along the top edge of the map: no label leaves the map to get clear', () => {
    // The upper link's value labels are clear of the lower link 2 px higher: off the map.
    const a = nodeAt('A', [100, 18]);
    const z = nodeAt('Z', [600, 18]);
    const wm = mapOf(
      [a, z],
      [-5, 5].map((offset) => link(a, z, (l) => (l.linkOffset = offset)))
    );
    expect(about(draw(wm, false).problems, /value/).length).toBeGreaterThan(0);
    // The control: the step, not told where the map ends, sends them over the edge.
    step.edgeless = true;
    const edgeless = draw(wm, true);
    step.edgeless = false;
    expect(about(edgeless.problems, /^value .* clipped$/)).toHaveLength(2);
    // Told, it slides them along their link instead.
    expect(draw(wm, true).problems).toEqual([]);
  });
});

describe('a large map: the labels of the last links are cleared as those of the first are', () => {
  // Nodes on a grid, a link between every two neighbours, three links in five
  // doubled into a parallel pair 10 px apart: every pill of a pair starts on
  // the other link's line. Built here, not saved: about 720 or 1840 links.
  const gridMap = (cols: number, rows: number, dx: number, dy: number): Weathermap => {
    const nodes: Node[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        nodes.push(nodeAt(`N${c}-${r}`, [80 + c * dx, 60 + r * dy]));
      }
    }
    const links: Link[] = [];
    const join = (a: Node, z: Node, pair: boolean) =>
      (pair ? [-5, 5] : [0]).forEach((offset) =>
        links.push(
          link(a, z, (l) => {
            l.id = `l${links.length}`;
            if (offset) {
              l.linkOffset = offset;
            }
          })
        )
      );
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = nodes[r * cols + c];
        if (c + 1 < cols) {
          join(a, nodes[r * cols + c + 1], (c * 7 + r * 3) % 5 < 3);
        }
        if (r + 1 < rows) {
          join(a, nodes[(r + 1) * cols + c], (c * 7 + r * 3 + 1) % 5 < 3);
        }
      }
    }
    return mapOf(nodes, links, (wm) => {
      wm.settings.panel.panelSize = { width: 160 + (cols - 1) * dx, height: 120 + (rows - 1) * dy };
    });
  };
  afterEach(() => {
    step.unbounded = false;
    step.record = false;
    step.on = true;
    step.seen = [];
    cleanup();
  });
  // Where the panel draws every value label of the map, in drawing order.
  const placed = (wm: Weathermap, size: { width: number; height: number }): string[] => {
    const props = {
      id: 1,
      data: { state: LoadingState.Done, series: series(DATA), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      ...size,
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
    const { container } = render(<WeathermapPanel {...props} />);
    const out = labelBoxes(mapSvg(container)!)
      .filter((b) => b.kind === 'value')
      .map((b) => b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' '));
    cleanup();
    return out;
  };

  // The map as the detector reads it: the roomy grid has no value label left
  // with a problem, from the first link to the last.
  test('20 x 12 nodes, 200 x 140 px apart: no value label is left on a node, another label or a parallel line', () => {
    const wm = gridMap(20, 12, 200, 140);
    const size = { width: wm.settings.panel.panelSize.width, height: wm.settings.panel.panelSize.height };
    expect(about(draw(wm, false, size).problems, /value/).length).toBeGreaterThan(500);
    expect(about(draw(wm, true, size).problems, /value/)).toEqual([]);
  }, 120000);

  test.each([
    [20, 12, 200, 140],
    [30, 20, 200, 140],
    [20, 12, 150, 90],
  ])(
    '%i x %i nodes, %i x %i px apart: the pass does what a pass with no bound does, whatever the order of the links',
    (cols, rows, dx, dy) => {
      const wm = gridMap(cols, rows, dx, dy);
      const size = { width: wm.settings.panel.panelSize.width, height: wm.settings.panel.panelSize.height };
      step.seen = [];
      step.record = true;
      const drawn = placed(wm, size);
      step.record = false;
      // The value labels as the panel gave them to the step.
      const { labels, obstacles, region } = step.seen[0];
      expect(labels).toHaveLength(2 * wm.links.length);
      const full = theStep.clearLabels(labels, obstacles, region, Infinity);
      const moved = full.filter((spot) => spot !== null).length;
      // Guard: hundreds of labels have to move, in every part of the list.
      expect(moved).toBeGreaterThan(labels.length / 2);
      const tenth = Math.floor(labels.length / 10);
      expect(full.slice(-tenth).filter((spot) => spot !== null).length).toBeGreaterThan(tenth / 3);
      expect(theStep.clearLabels(labels, obstacles, region)).toEqual(full);
      // The links in another order: the second half of them first.
      const half = 2 * Math.floor(wm.links.length / 2);
      const turned = [...labels.slice(half), ...labels.slice(0, half)];
      const turnedFull = theStep.clearLabels(turned, obstacles, region, Infinity);
      expect(theStep.clearLabels(turned, obstacles, region)).toEqual(turnedFull);
      expect(turnedFull.filter((spot) => spot !== null).length).toBeGreaterThan(labels.length / 2);
      // And the map as the panel draws it is the one it draws with no bound at all.
      step.unbounded = true;
      const unbounded = placed(wm, size);
      step.unbounded = false;
      expect(drawn).toEqual(unbounded);
      // Guard: that drawing is not the one with every label where it is laid out.
      step.on = false;
      const laidOut = placed(wm, size);
      step.on = true;
      expect(drawn.filter((corners, k) => corners !== laidOut[k]).length).toBeGreaterThan(labels.length / 2);
    },
    240000
  );
});

describe('a port label slid off a value label is not slid on past its piece of the link', () => {
  // A link that runs down from A and turns right at y 420. Its port label,
  // set 32 % along, starts on the value label; a node beside it leaves no
  // room to lift it off the line, so it is slid on past the value label
  // (#480), to within 72 px of the bend. There another link's line runs
  // through it; clear of that line it would end 10 px past the bend.
  const bent = (crossed: boolean) => {
    const a = nodeAt('A', [100, 100]);
    const z = nodeAt('Z', [360, 420]);
    const beside = nodeAt('BESIDE', [140, 215]);
    const c = nodeAt('C', [20, 346]);
    const d = nodeAt('D', [300, 346]);
    return mapOf(
      [a, z, beside, c, d],
      [
        link(a, z, (l) => {
          l.waypoints = [{ x: 100, y: 420 }];
          l.sides.A.portLabel = 'GigabitEthernet0/0/1';
          l.sides.A.portLabelOffset = 32;
        }),
        ...(crossed ? [link(c, d, (l) => (l.valueLabels = false))] : []),
      ]
    );
  };
  const ys = (corners: string) => corners.split(' ').map((c) => Number(c.split(',')[1]));
  const port = (drawing: Drawing) => drawing.labels['port "GigabitEthernet0/0/1"'];

  test('it stays on the piece of the link it is on, short of the bend', () => {
    const alone = draw(bent(false), true);
    const laidOut = draw(bent(true), false);
    // Guard: #480 slid it along the link, past the value label, and the other link's line is through it there.
    const pill = alone.labels['value "553  Mb/s"'];
    expect(Math.min(...ys(port(alone)))).toBeGreaterThan(Math.max(...ys(pill)));
    expect(port(laidOut)).toBe(port(alone));
    expect(about(laidOut.problems, /^link "C–D" × port/)).toHaveLength(1);
    const cleared = draw(bent(true), true);
    expect(Math.max(...ys(port(cleared)))).toBeLessThanOrEqual(420);
    // And no label is the worse for the step.
    expect(cleared.problems.filter((p) => !laidOut.problems.includes(p))).toEqual([]);
  });
});

describe('while a waypoint is dragged the labels are held, and cleared again when it is released', () => {
  const propsOf = (wm: Weathermap) =>
    ({
      id: 1,
      data: { state: LoadingState.Done, series: series(DATA), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      width: 800,
      height: 600,
      onOptionsChange: jest.fn(),
    }) as unknown as PanelProps<SimpleOptions>;
  // Every link label by where it is, and those of the short link at the bottom right apart.
  const spots = (container: HTMLElement) => {
    const all = labelBoxes(mapSvg(container)!)
      .filter((b) => b.kind === 'value' || b.kind === 'port')
      .map((b) => b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' '));
    const low = (corners: string) => Number(corners.split(' ')[0].split(',')[1]) > 400;
    return { all, reshaped: all.filter((c) => !low(c)), others: all.filter(low) };
  };
  const firePointer = (el: Element, type: string, opts: MouseEventInit = {}) =>
    fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));
  // The link past SITE-DFW with a waypoint on its line, where it bends
  // nothing; and a link too short for its two value labels, away from it.
  const withWaypoint = () => {
    const wm = passedNode();
    wm.links[0].waypoints = [{ x: 350, y: 300 }];
    const core = nodeAt('CORE-B', [640, 500]);
    const inet = nodeAt('INET', [644, 470]);
    wm.nodes.push(core, inet);
    wm.links.push(link(core, inet));
    return wm;
  };
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => {
    cleanup();
    step.on = true;
    editing.mockRestore();
  });
  // The map in the middle of a drag of the waypoint by (dx, dy), with the step or the stand-in.
  const held = (dx: number, dy: number, on: boolean) => {
    step.on = on;
    const props = propsOf(withWaypoint());
    const view = render(<WeathermapPanel {...props} />);
    const first = spots(view.container);
    const handle = view.container.querySelector('[data-testid="waypoint-handle"]')!;
    const line = () =>
      view.container.querySelector('g[data-testid="link"] > polyline:not([data-testid])')!.getAttribute('points');
    const straight = line();
    step.calls = 0;
    firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle, 'pointermove', { clientX: 100 + dx / 2, clientY: 100 + dy / 2 });
    firePointer(handle, 'pointermove', { clientX: 100 + dx, clientY: 100 + dy });
    // Guard: the link is drawn through the waypoint where it is now.
    expect(line()).not.toBe(straight);
    const release = () => firePointer(handle, 'pointerup', { clientX: 100 + dx, clientY: 100 + dy });
    return { ...view, props, first, during: spots(view.container), calls: step.calls, release };
  };

  test('no move of it clears the labels again, and the labels of the other links keep their spots', () => {
    const laidOut = held(40, 30, false);
    laidOut.release();
    cleanup();
    const drag = held(40, 30, true);
    // Guard: the step moved labels of both links.
    expect(drag.first.reshaped).not.toEqual(laidOut.first.reshaped);
    expect(drag.first.others).not.toEqual(laidOut.first.others);
    expect(drag.calls).toBe(0);
    expect(drag.during.others).toEqual(drag.first.others);
    drag.release();
  });

  test('the labels of the link being reshaped are drawn where they are laid out while it moves', () => {
    const laidOut = held(40, 30, false);
    laidOut.release();
    cleanup();
    const drag = held(40, 30, true);
    // Guard: the link's labels are laid out somewhere else on the new line.
    expect(laidOut.during.reshaped).not.toEqual(laidOut.first.reshaped);
    expect(drag.during.reshaped).toEqual(laidOut.during.reshaped);
    drag.release();
  });

  test('released: the labels are cleared for the new line, as a new panel draws them', () => {
    const drag = held(40, 30, true);
    drag.release();
    expect(step.calls).toBeGreaterThan(0);
    const released = spots(drag.container);
    const saved = (drag.props.onOptionsChange as jest.Mock).mock.calls.at(-1)![0].weathermap as Weathermap;
    // Guard: the waypoint was saved where it was let go.
    expect(saved.links[0].waypoints).toEqual([{ x: 390, y: 330 }]);
    cleanup();
    const fresh = render(<WeathermapPanel {...propsOf(saved)} />);
    expect(released.all).toEqual(spots(fresh.container).all);
    // Guard: the step has a label of the reshaped link to move there.
    cleanup();
    step.on = false;
    expect(spots(render(<WeathermapPanel {...propsOf(saved)} />).container).reshaped).not.toEqual(released.reshaped);
  });

  test('a drag that is called off: the labels are back where they were', () => {
    const drag = held(40, 30, true);
    firePointer(drag.container.querySelector('[data-testid="waypoint-handle"]')!, 'pointercancel');
    expect(spots(drag.container).all).toEqual(drag.first.all);
  });

  // What the legends keep clear of (legendContent in the panel, #557) was
  // kept by a key with no waypoint drag in it. Releasing the waypoint clears
  // the labels again and changes nothing else that key has, where the host
  // does not hand the saved options back in the same render (here it never
  // does): the legends were then placed for the labels as they were held
  // (#722), until the map or its data changed.
  describe('and the legends are given the labels where they are drawn (#557)', () => {
    // Every render's content, in order, as the panel gave it to its legend placement.
    const given = (): MapContent[] => useLegendSpotsMock.mock.calls.map((call) => call[6]());
    // Its boxes: the nodes, the labels, the arrowheads.
    const boxes = (content: MapContent) =>
      content.boxes.map((b) => [b.left, b.top, b.width, b.height].map((v) => v.toFixed(2)).join(' ')).sort();
    const contentOf = (wm: Weathermap) => {
      const view = render(<WeathermapPanel {...propsOf(wm)} />);
      const content = given().at(-1)!;
      view.unmount();
      return content;
    };
    beforeEach(() => useLegendSpotsMock.mockClear());

    test('released: the content is the one a new panel gives for the map as saved', () => {
      const drag = held(40, 30, true);
      const during = given().at(-1)!;
      // Guard: while it is held the content has the labels where they are held.
      expect(boxes(during)).not.toEqual(boxes(given()[0]));
      drag.release();
      const released = given().at(-1)!;
      const saved = (drag.props.onOptionsChange as jest.Mock).mock.calls.at(-1)![0].weathermap as Weathermap;
      cleanup();
      const fresh = contentOf(saved);
      expect(boxes(released)).toEqual(boxes(fresh));
      expect(released.lines).toEqual(fresh.lines);
      // Guard: the release moved a label, so the content held through the drag is not that one.
      expect(boxes(during)).not.toEqual(boxes(fresh));
      expect(during.lines).toEqual(fresh.lines);
    });

    test('released: every label drawn is a box of the content, where it is drawn', () => {
      const drag = held(40, 30, true);
      drag.release();
      const content = given().at(-1)!;
      // The panel is 800 x 600, as the map is: a map unit is a pixel.
      const drawn = labelBoxes(mapSvg(drag.container)!).filter((b) => b.kind === 'value' || b.kind === 'port');
      expect(drawn.length).toBeGreaterThan(0);
      drawn.forEach((b) => {
        const [x, y] = [Math.min(...b.corners.map((c) => c.x)), Math.min(...b.corners.map((c) => c.y))];
        const near = content.boxes.filter((c) => Math.abs(c.left - x) < 0.01 && Math.abs(c.top - y) < 0.01);
        expect([b.key, near.length]).toEqual([b.key, 1]);
      });
    });

    test('it is worked out once for the release, and not again for the renders after it', () => {
      const drag = held(40, 30, true);
      const before = new Set(given()).size;
      drag.release();
      const released = given().at(-1)!;
      // One more content than the drag had: the one for the labels as cleared.
      expect(new Set(given()).size).toBe(before + 1);
      useLegendSpotsMock.mockClear();
      step.calls = 0;
      const line = drag.container.querySelector('g[data-testid="link"] > polyline:not([data-testid])')!;
      for (let i = 0; i < 10; i++) {
        fireEvent.mouseMove(line, { clientX: 300 + i, clientY: 300 });
      }
      fireEvent.mouseLeave(line);
      // Each hover renders the panel, and each render gives the same content: the same object.
      expect(given().length).toBeGreaterThanOrEqual(10);
      expect(given().filter((content) => content !== released)).toHaveLength(0);
      expect(step.calls).toBe(0);
    });

    test('a drag that is called off: the content is the one from before the drag', () => {
      const drag = held(40, 30, true);
      const first = given()[0];
      firePointer(drag.container.querySelector('[data-testid="waypoint-handle"]')!, 'pointercancel');
      const back = given().at(-1)!;
      expect(boxes(back)).toEqual(boxes(first));
      expect(back.lines).toEqual(first.lines);
    });

    test('each move of the waypoint gives the content for the map as it is drawn then, as a dragged node does', () => {
      const drag = held(40, 30, true);
      // The first render, the two moves: three contents, each with the link's line where it was then.
      const lines = Array.from(new Set(given())).map((content) => JSON.stringify(content.lines));
      expect(new Set(lines).size).toBe(3);
      drag.release();
    });
  });
});

describe('what is kept of a layout is let go of', () => {
  const propsOf = (wm: Weathermap) =>
    ({
      id: 1,
      data: { state: LoadingState.Done, series: series(DATA), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      width: 800,
      height: 600,
      onOptionsChange: jest.fn(),
    }) as unknown as PanelProps<SimpleOptions>;
  const spots = (container: HTMLElement) =>
    labelBoxes(mapSvg(container)!)
      .filter((b) => b.kind === 'value' || b.kind === 'port')
      .map((b) => b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' '));
  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
  });

  test('a node removed from the map while it is dragged: the labels are not held for it any longer', () => {
    jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    const wm = passedNode();
    wm.nodes.push(nodeAt('SPARE', [650, 500]));
    const view = render(<WeathermapPanel {...propsOf(wm)} />);
    const spare = Array.from(view.container.querySelectorAll('text'))
      .find((t) => t.textContent === 'SPARE')!
      .closest('g')!;
    fireEvent.mouseDown(spare, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: 30, clientY: 20 });
    // The map comes back without that node, and with SITE-DFW off the link.
    const without = structuredClone(wm);
    without.nodes = without.nodes.filter((n) => n.label !== 'SPARE');
    without.nodes.find((n) => n.label === 'SITE-DFW')!.position = [500, 500];
    step.calls = 0;
    view.rerender(<WeathermapPanel {...propsOf(without)} />);
    expect(step.calls).toBeGreaterThan(0);
    const now = spots(view.container);
    cleanup();
    expect(now).toEqual(spots(render(<WeathermapPanel {...propsOf(without)} />).container));
  });

  test('a map shown with no link labels keeps no layout: shown with them again, it is worked out again', () => {
    const wm = passedNode();
    const bare = structuredClone(wm);
    bare.settings.layers = { ...bare.settings.layers, valueLabels: false, portLabels: false };
    step.calls = 0;
    const view = render(<WeathermapPanel {...propsOf(wm)} />);
    const first = spots(view.container);
    const calls = step.calls;
    expect(calls).toBeGreaterThan(0);
    view.rerender(<WeathermapPanel {...propsOf(bare)} />);
    expect(spots(view.container)).toEqual([]);
    expect(step.calls).toBe(calls);
    view.rerender(<WeathermapPanel {...propsOf(wm)} />);
    expect(step.calls).toBeGreaterThan(calls);
    expect(spots(view.container)).toEqual(first);
  });
});

describe('judging a pass: only the labels that are somewhere else, and those they have come to', () => {
  // Five upright links away from the one whose value label has to move off a
  // node. On an upright link the value label is wide across the line, and the
  // port label at each end starts on it and is lifted off it (#480): a spot
  // made anew on every pass. A port label is where it was laid out when its
  // numbers say so, whichever object holds them.
  test('port labels that did not move are not looked at again', () => {
    const wm = passedNode();
    for (let k = 0; k < 5; k++) {
      const a = nodeAt(`UP${k}`, [500 + k * 60, 300]);
      const z = nodeAt(`LOW${k}`, [500 + k * 60, 470]);
      wm.nodes.push(a, z);
      wm.links.push(
        link(a, z, (l) => {
          l.sides.A = { ...l.sides.A, portLabel: `a${k}`, portLabelOffset: 35 };
          l.sides.Z = { ...l.sides.Z, portLabel: `z${k}`, portLabelOffset: 35 };
        })
      );
    }
    const laidOut = draw(wm, false);
    step.judged = [];
    const drawn = draw(wm, true);
    // Guard: ten port labels, none with a problem, and the step moved the one value label that had to move.
    expect(Object.keys(drawn.labels).filter((k) => k.startsWith('port'))).toHaveLength(10);
    expect(about(laidOut.problems, /port/)).toEqual([]);
    expect(moved(laidOut, drawn)).toHaveLength(1);
    expect(step.judged.length).toBeGreaterThan(0);
    expect(Math.max(...step.judged)).toBeLessThan(5);
  });
});

describe('a port label the step moves is still read with its own link', () => {
  // The port labels of the map as they stand to the links, with the step or the stand-in.
  const lines = (wm: Weathermap, on: boolean): PortLabelLine[] => {
    step.on = on;
    const props = {
      id: 1,
      data: { state: LoadingState.Done, series: series(DATA), timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap: structuredClone(wm) },
      width: 900,
      height: 620,
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
    try {
      return portLabelLines(mapSvg(render(<WeathermapPanel {...props} />).container)!);
    } finally {
      step.on = true;
      cleanup();
    }
  };
  const at = (l: PortLabelLine) => l.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ');
  // EDGE1 of the BGP demo with its value labels shown: the pair to TRANSIT-A,
  // `apart` px apart, and the link to PEER-X, an AS number at EDGE1's end of
  // each. The value labels move off each other's lines, to beside their own,
  // where the AS numbers are.
  const pair = (apart: number) => {
    const edge = nodeAt('EDGE1', [240, 270]);
    const transit = nodeAt('TRANSIT-A', [90, 70]);
    const peer = nodeAt('PEER-X', [440, 70]);
    return mapOf(
      [transit, peer, edge],
      [
        ...[-apart / 2, apart / 2].map((offset) =>
          link(edge, transit, (l) => {
            l.linkOffset = offset;
            l.sides.A.portLabel = 'AS64500';
          })
        ),
        link(edge, peer, (l) => (l.sides.A.portLabel = 'AS64502')),
      ],
      (wm) => {
        wm.settings.fontSizing.link = 8;
        wm.settings.panel.panelSize = { width: 900, height: 620 };
      }
    );
  };

  test.each([10, 14, 20, 28])(
    'a pair %i px apart: every port label that moved is nearer its own line, and none is lifted over a value label',
    (apart) => {
      const wm = pair(apart);
      const laidOut = lines(wm, false);
      const cleared = lines(wm, true);
      expect(cleared).toHaveLength(3);
      cleared.forEach((label, k) => {
        if (at(label) === at(laidOut[k])) {
          return;
        }
        expect([label.key, label.own < label.other]).toEqual([label.key, true]);
        if (label.own > laidOut[k].own + 0.5) {
          expect([label.key, label.between, label.betweenOwn]).toEqual([label.key, 0, 0]);
        }
      });
      // The link to PEER-X has room along it: its AS number moves, a value
      // label having come to where it was, and is beside its line as before.
      const [was, now] = [laidOut[2], cleared[2]];
      expect(now.key).toBe('port "AS64502"');
      expect(at(now)).not.toBe(at(was));
      expect(now.own).toBeCloseTo(was.own, 1);
    }
  );
});
