// A value label on a link drawn through a VIA point, or bent through
// waypoints, is not laid out on that link's own arrowhead or on the point
// between its arrowheads, where its two colours meet, when its piece of the
// link has room for it behind them (#722).
//
// A value label is laid out a set way along its link: between its node and
// its arrowhead, on a link between two nodes. On a piece that leaves a VIA
// point, or runs on from a bend, that spot can be on the arrowhead. The pill
// is opaque: it hid which way the traffic runs, and where each side's colour
// ends (EDGE-2 to SITE-NYC on the WAN demos). Such a label is now laid out
// back along its piece, toward its own end of the link, at the nearest spot
// clear of them. It never goes round the bend or past the VIA point for
// that, never under a node, and a label with no such spot stays where it is.
// So does every label of a straight link between two nodes.
//
// Each case is drawn with the rule and without it (the panel asks
// labelClearance's overlapDepth whether a label is on an arrowhead: a
// stand-in that says no leaves every label where it was laid out before), and
// read back from the svg by the detector (test/labelBoxes).
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import {
  clippedBy,
  LabelBox,
  labelBoxes,
  labelProblems,
  LinkInk,
  linkInks,
  mapSvg,
  measureTextLikeABrowser,
  OwnArrowheads,
  ownArrowheads,
  Point,
} from './test/labelBoxes';

// The rule, or a stand-in that finds no label on an arrowhead; and the
// clearance step (#722), or one that leaves every label where it is laid out.
const rule = { on: true, asked: 0, step: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    overlapDepth: (...args: unknown[]) => {
      rule.asked++;
      return rule.on ? actual.overlapDepth(...args) : 0;
    },
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      rule.step ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
  };
});
jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
measureTextLikeABrowser();

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [553.2e6, 553.2e6] },
      { name: 'out', type: FieldType.number, values: [259e6, 259e6] },
    ],
  }),
];

const nodeAt = (label: string, position: [number, number]): Node => generateBasicNode(label, position, theme);
const viaAt = (position: [number, number]): Node => ({ ...nodeAt('', position), isConnection: true });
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

type Build = () => { nodes: Node[]; links: Link[] };
interface Drawing {
  svg: SVGSVGElement;
  boxes: LabelBox[];
  inks: LinkInk[];
  // every value label, in drawing order
  values: OwnArrowheads[];
  // where each value and port label is drawn: its transform, as the panel wrote it
  spots: string[];
  problems: string[];
  // how often the panel asked whether a label is on an arrowhead
  asked: number;
}
// An 800 x 600 map in a panel of that size: a map unit is a pixel.
const draw = (build: Build, on = true, edit: (wm: Weathermap) => void = () => {}, step = true): Drawing => {
  const { nodes, links } = build();
  const wm: Weathermap = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 800, height: 600 };
  edit(wm);
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 800,
    height: 600,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  rule.on = on;
  rule.step = step;
  rule.asked = 0;
  try {
    const { container } = render(<WeathermapPanel {...props} />);
    const svg = mapSvg(container)!.cloneNode(true) as SVGSVGElement;
    const boxes = labelBoxes(svg);
    return {
      svg,
      boxes,
      inks: linkInks(svg, boxes),
      values: ownArrowheads(svg),
      spots: [
        ...Array.from(svg.querySelectorAll('g[data-testid="link-value-label"]')),
        ...Array.from(svg.querySelectorAll('text[dominant-baseline="auto"]')).map((t) => t.parentElement!),
      ].map((g) => g.getAttribute('transform') ?? ''),
      problems: labelProblems(svg).map((p) => p.key),
      asked: rule.asked,
    };
  } finally {
    rule.on = true;
    rule.step = true;
    cleanup();
  }
};
const both = (build: Build, edit?: (wm: Weathermap) => void) => ({
  off: draw(build, false, edit),
  on: draw(build, true, edit),
});
// The same, each label where it is laid out: before the clearance step.
const laidOut = (build: Build) => ({
  off: draw(build, false, undefined, false),
  on: draw(build, true, undefined, false),
});
// Which labels are drawn somewhere else, by their place in the drawing.
const movedOf = (off: Drawing, on: Drawing) => {
  expect(on.spots).toHaveLength(off.spots.length);
  return on.spots.flatMap((s, k) => (s === off.spots[k] ? [] : [k]));
};
const boundsOf = (corners: Point[]) => ({
  x1: Math.min(...corners.map((c) => c.x)),
  y1: Math.min(...corners.map((c) => c.y)),
  x2: Math.max(...corners.map((c) => c.x)),
  y2: Math.max(...corners.map((c) => c.y)),
});
// How far apart two boxes are: 0 when they meet.
const gapBetween = (a: Point[], b: Point[]) => {
  const [p, q] = [boundsOf(a), boundsOf(b)];
  return Math.hypot(Math.max(0, p.x1 - q.x2, q.x1 - p.x2), Math.max(0, p.y1 - q.y2, q.y1 - p.y2));
};
// A label is laid out this far off what it is moved clear of (clearOfBoxes, #476).
const CLEAR = 2;

describe('a link through a VIA point: the piece from the VIA to a node (#722)', () => {
  // A - VIA, level, then on from the VIA to Z, level too, `long` map units:
  // the arrowheads of the chain are in the middle of that piece. Its A label
  // is laid out 27.5 % along it from the VIA, its Z label as far from Z.
  const chain =
    (long: number, edit: (last: Link) => void = () => {}): Build =>
    () => {
      const a = nodeAt('A', [100, 300]);
      const v = viaAt([400, 300]);
      const z = nodeAt('Z', [400 + long, 300]);
      return { nodes: [a, v, z], links: [link(a, v), link(v, z, edit)] };
    };
  // The labels of the piece from the VIA: its A label, then its Z label.
  const afterVia = (d: Drawing) => d.values.filter((v) => v.at.x > 400).sort((p, q) => p.at.x - q.at.x);
  const lastPiece = (d: Drawing) => d.inks.find((l) => l.arrows.length === 2)!;

  test('laid out on its arrowhead, the label is laid out back along the piece, clear of it', () => {
    const { off, on } = both(chain(140));
    const [was] = afterVia(off);
    const [is] = afterVia(on);
    // Guard: without the rule it is on its own arrowhead, where 27.5 % of the piece puts it.
    expect(was.routed).toBe(true);
    expect(was.depth).toBeGreaterThan(3);
    expect(was.at.x).toBeCloseTo(400 + 0.275 * 140, 6);
    // With it: on its line, on its piece, nearer the VIA, and clear of the arrowhead.
    expect(is.depth).toBe(0);
    expect(is.at.y).toBeCloseTo(300, 6);
    expect(is.at.x).toBeGreaterThan(400);
    expect(is.at.x).toBeLessThan(was.at.x - 3);
    // No further than it takes: as far off the arrowhead as a label is moved off its node.
    const [arrowA] = lastPiece(on).arrows;
    expect(gapBetween(is.corners, arrowA)).toBeCloseTo(CLEAR, 6);
    // Nothing else is drawn anywhere else.
    expect(movedOf(off, on)).toEqual([on.values.indexOf(is)]);
    expect(on.problems).toEqual([]);
  });

  test('the label at the node end keeps off its node first: with no room between node and arrowhead it stays', () => {
    const { off, on } = both(chain(140));
    const [, was] = afterVia(off);
    const [, is] = afterVia(on);
    // Moved off its node (#476) onto its arrowhead, with and without the rule.
    expect(is.depth).toBeGreaterThan(3);
    expect(is.corners).toEqual(was.corners);
    const node = on.boxes.find((b) => b.kind === 'node' && b.text === 'Z')!;
    expect(gapBetween(is.corners, node.corners)).toBeGreaterThanOrEqual(CLEAR - 1e-6);
  });

  test('with room where it is laid out, every label stays exactly there', () => {
    const { off, on } = both(chain(300));
    expect(afterVia(off).map((v) => v.depth)).toEqual([0, 0]);
    expect(afterVia(on)[0].at.x).toBeCloseTo(400 + 0.275 * 300, 6);
    expect(on.spots).toEqual(off.spots);
  });

  test('a label laid out past the arrowheads, on the other one, comes back to its own side of both', () => {
    // Arrow Meet Point 40 puts the arrowheads 40 % along the piece, and Label
    // Offset 100 the A label halfway: past them, on the Z arrowhead only. The
    // Z label is out of the way, by its node.
    const far = chain(300, (l) => {
      l.arrowMeetPercent = 40;
      l.sides.A.labelOffset = 100;
      l.sides.Z.labelOffset = 20;
    });
    const { off, on } = both(far);
    const was = off.values.find((v) => Math.abs(v.at.x - (400 + 0.5 * 300)) < 0.01)!;
    expect(was).toBeDefined();
    const [arrowA, arrowZ] = lastPiece(on).arrows;
    // Guard: on the Z arrowhead, and clear of the A arrowhead.
    expect(was.depth).toBeGreaterThan(3);
    expect(gapBetween(was.corners, arrowA)).toBeGreaterThan(0);
    expect(gapBetween(was.corners, arrowZ)).toBe(0);
    const is = on.values[off.values.indexOf(was)];
    expect(is.depth).toBe(0);
    expect(is.at.x).toBeGreaterThan(400);
    expect(gapBetween(is.corners, arrowA)).toBeCloseTo(CLEAR, 6);
    expect(boundsOf(is.corners).x2).toBeLessThan(boundsOf(arrowA).x1);
  });

  test('arrowheads drawn apart: a label between them, on the point where the colours meet, comes back too', () => {
    // Arrow Offset 30: the tips are 60 apart. Label Offset 100 puts the A label midway between them.
    const apart = chain(300, (l) => {
      l.arrows.offset = 30;
      l.sides.A.labelOffset = 100;
      l.sides.Z.labelOffset = 20;
    });
    const { off, on } = both(apart);
    const was = off.values.find((v) => Math.abs(v.at.x - 550) < 0.01)!;
    expect(was).toBeDefined();
    const [arrowA, arrowZ] = lastPiece(on).arrows;
    // Guard: clear of both arrowheads, and right over the line between their tips (2 units, as it is read).
    expect(gapBetween(was.corners, arrowA)).toBeGreaterThan(0);
    expect(gapBetween(was.corners, arrowZ)).toBeGreaterThan(0);
    expect(was.depth).toBeCloseTo(2, 6);
    const is = on.values[off.values.indexOf(was)];
    expect(is.depth).toBe(0);
    expect(gapBetween(is.corners, arrowA)).toBeCloseTo(CLEAR, 6);
    expect(boundsOf(is.corners).x2).toBeLessThan(boundsOf(arrowA).x1);
    expect(is.at.x).toBeGreaterThan(400);
  });

  test('the piece into the VIA has no arrowheads: its label stays', () => {
    const { off, on } = both(chain(140));
    const first = (d: Drawing) => d.values.filter((v) => v.at.x < 400);
    expect(first(on)).toHaveLength(1);
    expect(first(on)[0].corners).toEqual(first(off)[0].corners);
  });

  test('never under a node: with a node where it would go, it stays', () => {
    // A node just above the start of the piece: clear of the label where it
    // is laid out, and over the spot behind the arrowhead.
    const crowded: Build = () => {
      const { nodes, links } = chain(140)();
      return { nodes: [...nodes, nodeAt('N', [400, 284])], links };
    };
    const clear = afterVia(draw(chain(140)))[0];
    const { off, on } = both(crowded);
    const n = on.boxes.find((b) => b.kind === 'node' && b.text === 'N')!;
    // Guard: the node is clear of the label as laid out, and on the spot it takes with no node there.
    expect(gapBetween(afterVia(off)[0].corners, n.corners)).toBeGreaterThan(0);
    expect(gapBetween(clear.corners, n.corners)).toBe(0);
    expect(on.spots).toEqual(off.spots);
    expect(afterVia(on)[0].depth).toBeGreaterThan(3);
  });

  // Another link beside the chain: one-way, straight down from P to Q at
  // `x`, its one value label 27.5 % down it, `up` above the chain's line.
  const beside =
    (x: number, up: number): Build =>
    () => {
      const { nodes, links } = chain(140)();
      const p = nodeAt('P', [x, 300 - up - 0.275 * 200]);
      const q = nodeAt('Q', [x, 300 - up + 0.725 * 200]);
      return { nodes: [...nodes, p, q], links: [...links, link(p, q, (l) => (l.singleDirection = true))] };
    };
  const besideLabel = (d: Drawing) => d.values.find((v) => Math.abs(v.at.y - 300) > 1 && v.at.y < 300)!;
  // The chain's A label on the piece from the VIA, whatever else is drawn past the VIA.
  const onPiece = (d: Drawing) => afterVia(d).filter((v) => Math.abs(v.at.y - 300) < 0.01)[0];
  // The label of the piece from the VIA, where it is laid out and where the rule lays it out.
  const twoSpots = () => {
    const { off, on } = laidOut(chain(140));
    const [from, to] = [boundsOf(afterVia(off)[0].corners), boundsOf(afterVia(on)[0].corners)];
    return { from, to, wide: from.x2 - from.x1, up: from.y2 - from.y1 - 4 };
  };

  test("never onto another value label: with another link's label where it would go, it stays", () => {
    const { from, to, wide, up } = twoSpots();
    // The other label's right edge midway between the left edges of the two spots, 4 units into them from above.
    const other = beside((from.x1 + to.x1) / 2 - wide / 2, up);
    const { off, on } = laidOut(other);
    const label = onPiece(off);
    // Guard: the other label is clear of the label as laid out, and on the spot it takes without it.
    expect(gapBetween(label.corners, besideLabel(off).corners)).toBeGreaterThan(0);
    const spot = [
      { x: to.x1, y: to.y1 },
      { x: to.x2, y: to.y2 },
    ];
    expect(gapBetween(spot, besideLabel(off).corners)).toBe(0);
    expect(boundsOf(besideLabel(off).corners).x2 - to.x1).toBeGreaterThan(1);
    expect(boundsOf(besideLabel(off).corners).y2 - to.y1).toBeGreaterThan(1);
    // It stays on its arrowhead, where it always was: laid out, and drawn.
    expect(label.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
    const drawn = both(other);
    expect(drawn.on.spots).toEqual(drawn.off.spots);
    expect(drawn.on.problems).toEqual(drawn.off.problems);
  });

  test('on another value label where it is laid out, it is the clearance step that moves one of them: it stays', () => {
    const { from, to, wide, up } = twoSpots();
    // The other label's left edge a unit and a half inside the right edge of
    // the label as laid out: clear of the spot behind the arrowhead.
    const other = beside(from.x2 - 1.5 + wide / 2, up);
    const { off, on } = laidOut(other);
    const label = onPiece(off);
    expect(gapBetween(label.corners, besideLabel(off).corners)).toBe(0);
    expect(from.x2 - boundsOf(besideLabel(off).corners).x1).toBeGreaterThan(1);
    expect(boundsOf(besideLabel(off).corners).x1 - to.x2).toBeGreaterThan(2);
    expect(label.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
    const drawn = both(other);
    expect(drawn.on.spots).toEqual(drawn.off.spots);
  });

  test.each([
    ['its line from A (a one-way link)', true],
    ['its line from Z (past the middle of a two-way link)', false],
  ])("never onto another link's line: with %s crossing where it would go, it stays", (_name, oneWay) => {
    const { from, to } = twoSpots();
    // A link straight up across the chain, its line a unit and a half inside
    // the spot's left edge. One-way, it is drawn from A all the way; two-way,
    // its arrowheads are 30 below the chain and its line from Z crosses it.
    const x = to.x1 + 1.5;
    const crossed: Build = () => {
      const { nodes, links } = chain(140)();
      const [p, q] = [nodeAt('P', [x, 560]), nodeAt('Q', [x, 100])];
      return { nodes: [...nodes, p, q], links: [...links, link(p, q, (l) => (l.singleDirection = oneWay))] };
    };
    const { off, on } = laidOut(crossed);
    const label = onPiece(off);
    // Guard: the line is clear of the label as laid out (no problem to begin with), and runs through the spot.
    expect(off.problems).toEqual([]);
    expect(from.x1 - x).toBeGreaterThan(2);
    expect(off.inks.filter((l) => l.arrows.length === 2)).toHaveLength(oneWay ? 1 : 2);
    expect(label.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
    expect(on.problems).toEqual([]);
    const drawn = both(crossed);
    expect(drawn.on.spots).toEqual(drawn.off.spots);
  });

  test("never onto another link's arrowhead: with one's tip where it would go, it stays", () => {
    const { from, to } = twoSpots();
    // A link straight down across the chain, its arrowheads drawn 40 apart
    // (Arrow Offset 20): the one from Q, above, ends 3 units inside the top
    // of the spot, 2 from its left edge; the one from P is well below.
    const x = to.x1 + 2;
    const tip = to.y1 + 3;
    const crossed: Build = () => {
      const { nodes, links } = chain(140)();
      const [p, q] = [nodeAt('P', [x, 2 * (tip + 20) - 100]), nodeAt('Q', [x, 100])];
      return { nodes: [...nodes, p, q], links: [...links, link(p, q, (l) => (l.arrows.offset = 20))] };
    };
    const { off, on } = laidOut(crossed);
    const label = onPiece(off);
    // Guard: only the tip of the arrowhead from Q is in the spot, its line
    // ends above it, and nothing of that link is on the label as laid out.
    const [fromP, fromQ] = off.inks.find((l) => Math.abs(l.path[0].x - x) < 0.01)!.arrows.map(boundsOf);
    expect(fromQ.y2).toBeCloseTo(tip, 6);
    expect(to.y1 - fromQ.y1).toBeGreaterThan(3);
    expect(fromP.y1).toBeGreaterThan(to.y2 + 5);
    expect(from.x1 - x).toBeGreaterThan(3);
    expect(off.problems).toEqual([]);
    expect(label.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
    expect(on.problems).toEqual([]);
  });

  test('a label a one-way link does not draw is not in its way: it moves', () => {
    const { from, to, wide, up } = twoSpots();
    // As the label it would not move onto, above: but the link runs the
    // other way, one-way, and has no label at that end.
    const x = (from.x1 + to.x1) / 2 - wide / 2;
    const noLabelThere: Build = () => {
      const { nodes, links } = chain(140)();
      const p = nodeAt('P', [x, 300 - up + 0.725 * 200]);
      const q = nodeAt('Q', [x, 300 - up - 0.275 * 200]);
      return { nodes: [...nodes, p, q], links: [...links, link(p, q, (l) => (l.singleDirection = true))] };
    };
    const { off, on } = laidOut(noLabelThere);
    // Guard: one label on that link, well below the chain.
    expect(off.values.filter((v) => Math.abs(v.at.x - x) < 0.01).map((v) => v.at.y > 320)).toEqual([true]);
    expect(onPiece(off).depth).toBeGreaterThan(3);
    expect(onPiece(on).depth).toBe(0);
    expect(boundsOf(onPiece(on).corners)).toEqual(to);
  });

  test('labels that only touch, by under half a unit as the clearance step reads them, are not on each other: it moves', () => {
    const { from, to, wide, up } = twoSpots();
    // The other label's left edge a quarter unit inside the right edge of the label as laid out.
    const other = beside(from.x2 - 0.25 + wide / 2, up);
    const { off, on } = laidOut(other);
    expect(from.x2 - boundsOf(besideLabel(off).corners).x1).toBeCloseTo(0.25, 6);
    expect(onPiece(off).depth).toBeGreaterThan(3);
    expect(onPiece(on).depth).toBe(0);
    expect(boundsOf(onPiece(on).corners)).toEqual(to);
  });

  test('with the piece before the VIA running through where it goes: that is its own link, and it moves', () => {
    // The piece into the VIA comes in from the right, at a low angle over
    // the piece that leaves it: its line runs through the label where it is
    // laid out, and where it goes.
    const folded: Build = () => {
      const a = nodeAt('A', [600, 257]);
      const v = viaAt([400, 300]);
      const z = nodeAt('Z', [540, 300]);
      return { nodes: [a, v, z], links: [link(a, v), link(v, z)] };
    };
    const { to } = twoSpots();
    const { off, on } = laidOut(folded);
    const onLine = (d: Drawing) =>
      d.values.filter((l) => Math.abs(l.at.y - 300) < 0.01).sort((p, q) => p.at.x - q.at.x);
    const [was] = onLine(off);
    const [is] = onLine(on);
    // Guard: the line into the VIA is inside the spot's box, 3 units and more.
    const into = off.inks.find((l) => l.arrows.length === 0)!.path;
    const yAt = (x: number) => into[0].y + ((into[1].y - into[0].y) * (x - into[0].x)) / (into[1].x - into[0].x);
    expect(yAt(to.x1 + 3)).toBeGreaterThan(to.y1 + 3);
    expect(yAt(to.x1 + 3)).toBeLessThan(to.y2);
    expect(was.depth).toBeGreaterThan(3);
    expect(is.depth).toBe(0);
    expect(boundsOf(is.corners)).toEqual(to);
  });

  test('two labels that would move onto each other: the first moves, and the second stays clear of where it went', () => {
    const { from, to, wide, up } = twoSpots();
    const back = from.x1 - to.x1;
    // A second chain above, mirrored: down to its VIA, then level to the
    // left. Its label is laid out on its own arrowhead too, one and a half
    // moves left of the first chain's, and would come back to the right:
    // each has its spot clear of where the other is laid out, and the two
    // spots are on each other.
    const via = from.x1 - 1.5 * back - wide / 2 + 0.275 * 140;
    const pair: Build = () => {
      const a = nodeAt('A', [400, 540]);
      const v = viaAt([400, 300]);
      const z = nodeAt('Z', [540, 300]);
      const b = nodeAt('B', [via, 60]);
      const w = viaAt([via, 300 - up]);
      const y = nodeAt('Y', [via - 140, 300 - up]);
      return { nodes: [a, v, z, b, w, y], links: [link(a, v), link(v, z), link(b, w), link(w, y)] };
    };
    const { off, on } = laidOut(pair);
    const first = (d: Drawing) => d.values.find((l) => Math.abs(l.at.y - 300) < 0.01 && l.at.x > 400 && l.at.x < 470)!;
    const second = (d: Drawing) =>
      d.values.find((l) => Math.abs(l.at.y - (300 - up)) < 0.01 && l.at.x > via - 70 && l.at.x < via)!;
    // Guard: both on their own arrowheads, and the second, moved as far as the first, would be on it.
    expect(first(off).depth).toBeGreaterThan(3);
    expect(second(off).depth).toBeGreaterThan(3);
    expect(boundsOf(first(off).corners).x1 - boundsOf(second(off).corners).x2).toBeCloseTo(1.5 * back, 6);
    expect(back).toBeGreaterThan(4);
    // The first moves; the second stays where it was, and they are clear of each other.
    expect(boundsOf(first(on).corners)).toEqual(to);
    expect(second(on).corners).toEqual(second(off).corners);
    expect(on.problems).toEqual(off.problems);
  });

  test('worked out once for a drawing, not each time a label is asked for', () => {
    // The piece with the arrowheads has two labels; each is looked at against
    // two arrowheads and the line between their tips, and that is all.
    const { on } = both(chain(140));
    expect(afterVia(on)[0].depth).toBe(0);
    expect(on.asked).toBeGreaterThan(0);
    expect(on.asked).toBeLessThanOrEqual(6);
  });

  test('with Label Collision Avoidance on, the label starts from the same spot', () => {
    const plain = draw(chain(140));
    const { off, on } = both(chain(140), (wm) => (wm.settings.link.labelCollision = true));
    expect(afterVia(off)[0].depth).toBeGreaterThan(3);
    expect(afterVia(on)[0].depth).toBe(0);
    expect(afterVia(on)[0].corners).toEqual(afterVia(plain)[0].corners);
  });

  test('a one-way chain has one arrowhead, at its node: its label is clear of it and stays', () => {
    const oneWay: Build = () => {
      const { nodes, links } = chain(140)();
      links.forEach((l) => (l.singleDirection = true));
      return { nodes, links };
    };
    const { off, on } = both(oneWay);
    expect(on.values.length).toBeGreaterThan(0);
    expect(on.spots).toEqual(off.spots);
  });
});

// The editor's Label Offset slider stops at 100. Dashboard JSON can hold any
// number, and one over 100 lays a label out in the other label's half of its
// link, or, on a straight piece, past the piece's end. There the clearance
// step moves labels a long way, and it gave a label the room this rule had
// just taken: on maps drawn from a seed a label ended on a node, or on its
// own arrowheads, that was clear of both before. And the rule took such a
// label to be at the end of its piece, not past it where it is drawn, and
// moved another label onto it. A link with such a Label Offset, every piece
// of it, is therefore drawn as it always was; and a label past the end of
// its piece is in the way where it is drawn.
describe('a link with a Label Offset that is not from 0 to 100 is drawn as before (#722)', () => {
  // A - VIA - Z, level: the last piece `long` map units, its arrowheads in the middle of it.
  const chain =
    (long: number, edit: (first: Link, last: Link) => void): Build =>
    () => {
      const a = nodeAt('A', [100, 300]);
      const v = viaAt([400, 300]);
      const z = nodeAt('Z', [400 + long, 300]);
      const links = [link(a, v), link(v, z)];
      edit(links[0], links[1]);
      return { nodes: [a, v, z], links };
    };
  // Arrow Meet Point 40 puts the arrowheads 40 % along the last piece, and
  // Label Offset 100 its A label halfway: on the Z arrowhead, with room
  // behind both. Its Z label is by its node.
  const onItsArrowhead = (first: Link, last: Link) => {
    last.arrowMeetPercent = 40;
    last.sides.A.labelOffset = 100;
    last.sides.Z.labelOffset = 20;
  };
  const theLabel = (d: Drawing) => d.values.find((v) => Math.abs(v.at.x - 550) < 0.01 && Math.abs(v.at.y - 300) < 0.01);
  const at = (d: Drawing, x: number) =>
    d.values.some((v) => Math.abs(v.at.x - x) < 0.01 && Math.abs(v.at.y - 300) < 0.01);

  test('control: with every Label Offset from 0 to 100, the label on its arrowhead moves', () => {
    const { off, on } = laidOut(chain(300, onItsArrowhead));
    expect(theLabel(off)!.depth).toBeGreaterThan(3);
    expect(movedOf(off, on)).toEqual([off.values.indexOf(theLabel(off)!)]);
    expect(theLabel(on)).toBeUndefined();
  });

  test('a label laid out on its arrowheads by a Label Offset over 100 stays where that puts it', () => {
    // Label Offset 120: 60 % along the piece, on the Z arrowhead, with room behind both arrowheads.
    const far = chain(300, (_, last) => {
      last.sides.A.labelOffset = 120;
      last.sides.Z.labelOffset = 20;
    });
    const { off, on } = laidOut(far);
    const label = on.values.find((v) => Math.abs(v.at.x - (400 + 0.6 * 300)) < 0.01)!;
    expect(label.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
    const drawn = both(far);
    expect(drawn.on.spots).toEqual(drawn.off.spots);
  });

  test('so does the label at the other end of that link', () => {
    // Label Offset 250 at Z: its label is laid out 125 % of the piece from Z, 75 units before the VIA.
    const other = chain(300, (first, last) => {
      onItsArrowhead(first, last);
      last.sides.Z.labelOffset = 250;
    });
    const { off, on } = laidOut(other);
    expect(at(on, 700 - 1.25 * 300)).toBe(true);
    expect(theLabel(on)!.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
  });

  test.each([
    ['over 100', 250, 100 + 2.5 * 300],
    ['under 0', -20, 100 - 0.2 * 300],
  ])('and the labels of its other pieces through a VIA point: %s on the piece before it', (_, offset, x) => {
    // The label of the piece into the VIA is laid out past an end of that piece, well away from the other labels.
    const before = chain(300, (first, last) => {
      onItsArrowhead(first, last);
      first.sides.A.labelOffset = offset;
    });
    const { off, on } = laidOut(before);
    expect(at(on, x)).toBe(true);
    expect(theLabel(on)!.depth).toBeGreaterThan(3);
    expect(on.spots).toEqual(off.spots);
  });

  test("a label past the end of another link's line is in the way where it is drawn: nothing moves onto it", () => {
    // Where the chain's label is laid out, and where the rule lays it out.
    const { off: alone, on: moved } = laidOut(chain(140, () => {}));
    const k = movedOf(alone, moved)[0];
    const [from, to] = [boundsOf(alone.values[k].corners), boundsOf(moved.values[k].corners)];
    // Another link, straight and one-way, down from P to Q, 200 long, above
    // the chain. Label Offset 280 lays its label out 140 % of the way down
    // it, 80 past Q: its right edge midway between the left edges of those
    // two spots, and 4 units into them from above.
    const x = (from.x1 + to.x1) / 2 - (from.x2 - from.x1) / 2;
    const y = 300 - (from.y2 - from.y1 - 4);
    const past: Build = () => {
      const { nodes, links } = chain(140, () => {})();
      const p = nodeAt('P', [x, y - 280]);
      const q = nodeAt('Q', [x, y - 80]);
      const down = link(p, q, (l) => {
        l.singleDirection = true;
        l.sides.A.labelOffset = 280;
      });
      return { nodes: [...nodes, p, q], links: [...links, down] };
    };
    const { off, on } = laidOut(past);
    // Guard: it is drawn past Q, clear of the chain's label as laid out, and on the spot behind the arrowhead.
    const there = off.values.find((v) => Math.abs(v.at.x - x) < 0.01 && Math.abs(v.at.y - y) < 0.01)!;
    expect(there).toBeDefined();
    const label = off.values.find((v) => Math.abs(v.at.x - (400 + 0.275 * 140)) < 0.01)!;
    expect(label.depth).toBeGreaterThan(3);
    expect(gapBetween(label.corners, there.corners)).toBeGreaterThan(0);
    const spot = [
      { x: to.x1, y: to.y1 },
      { x: to.x2, y: to.y2 },
    ];
    expect(gapBetween(spot, there.corners)).toBe(0);
    expect(boundsOf(there.corners).x2 - to.x1).toBeGreaterThan(1);
    expect(boundsOf(there.corners).y2 - to.y1).toBeGreaterThan(1);
    expect(on.spots).toEqual(off.spots);
    expect(on.problems).toEqual(off.problems);
  });
});

describe('a link bent through a waypoint (#722)', () => {
  // From A up to the waypoint, then level to Z, `long` map units from the
  // bend. Label Offset sets how far along the whole path the A label is.
  const bent =
    (long: number, offset: number): Build =>
    () => {
      const a = nodeAt('A', [150, 450]);
      const z = nodeAt('Z', [150 + long, 300]);
      return {
        nodes: [a, z],
        links: [
          link(a, z, (l) => {
            l.waypoints = [{ x: 150, y: 300 }];
            l.sides.A.labelOffset = offset;
          }),
        ],
      };
    };

  test('after the bend, on its arrowhead: back along its piece, clear of it, not round the bend', () => {
    // 45 % of 450: 52.5 past the bend, with the arrowheads 75 past it.
    const { off, on } = both(bent(300, 90));
    const [was] = off.values;
    const [is] = on.values;
    expect(was.routed).toBe(true);
    expect(was.depth).toBeGreaterThan(3);
    expect(was.at.y).toBeCloseTo(300, 6);
    expect(is.depth).toBe(0);
    expect(is.at.y).toBeCloseTo(300, 6);
    expect(is.at.x).toBeGreaterThan(150);
    expect(is.at.x).toBeLessThan(was.at.x - 3);
    const [arrowA] = on.inks[0].arrows;
    expect(gapBetween(is.corners, arrowA)).toBeCloseTo(CLEAR, 6);
    expect(movedOf(off, on)).toEqual([0]);
  });

  test('with the bend right behind it, its piece has no room: it stays', () => {
    // 50 % of 330: 15 past the bend, on the arrowheads; clear of them it would be before the bend.
    const { off, on } = both(bent(180, 100));
    expect(on.values[0].depth).toBeGreaterThan(3);
    expect(on.values[0].at.y).toBeCloseTo(300, 6);
    expect(on.spots).toEqual(off.spots);
  });
});

describe('by the edge of what the panel shows, a label is not laid out further out of view (#722)', () => {
  // A - VIA - Z in a line, the last piece 140 long from the VIA at (400, 300)
  // and running `to` the right, the left, down or up: its A label is laid
  // out on the arrowheads, 38.5 from the VIA on a level piece, and moves
  // back toward the VIA, to 23 from it. A saved pan (`shown`) sets what part of
  // the map the panel shows: an 800 x 600 view of it from (x, y).
  type Way = 'right' | 'left' | 'down' | 'up';
  const WAYS: Record<Way, Point> = {
    right: { x: 1, y: 0 },
    left: { x: -1, y: 0 },
    down: { x: 0, y: 1 },
    up: { x: 0, y: -1 },
  };
  const chain =
    (to: Way): Build =>
    () => {
      const d = WAYS[to];
      const a = nodeAt('A', [400 - 250 * d.x, 300 - 200 * d.y]);
      const v = viaAt([400, 300]);
      const z = nodeAt('Z', [400 + 140 * d.x, 300 + 140 * d.y]);
      // Down or up the pill is across its line, and reaches the arrowheads from 43 % along: Label Offset 86.
      return { nodes: [a, v, z], links: [link(a, v), link(v, z, (l) => d.y !== 0 && (l.sides.A.labelOffset = 86))] };
    };
  const shown = (x: number, y: number) => (wm: Weathermap) => {
    wm.settings.panel.offset = { x: -x, y: -y };
  };
  const VIEW = { width: 800, height: 600 };
  // The label that the rule moves with the whole map in view: which one it
  // is, and its box where it is laid out (`from`) and where it goes (`to`).
  const whole = (to: Way) => {
    const { off, on } = both(chain(to));
    const moved = movedOf(off, on);
    expect(moved).toHaveLength(1);
    return { k: moved[0], from: boundsOf(off.values[moved[0]].corners), to: boundsOf(on.values[moved[0]].corners) };
  };
  // The view with its edge on the side the label moves toward at `edge`,
  // a coordinate across that side, and the rest of the map as it was.
  const viewTo = (to: Way, edge: number) =>
    to === 'right'
      ? shown(edge, 0)
      : to === 'left'
        ? shown(edge - VIEW.width, 0)
        : to === 'down'
          ? shown(0, edge)
          : shown(0, edge - VIEW.height);
  // The edge of a box on the side a label of a chain running `to` moves toward.
  const leading = (to: Way, b: ReturnType<typeof boundsOf>) =>
    to === 'right' ? b.x1 : to === 'left' ? b.x2 : to === 'down' ? b.y1 : b.y2;
  const ways: Way[] = ['right', 'left', 'down', 'up'];

  test.each(ways)(
    'a chain running %s: the view ends between where the label is laid out and where it would go, and it stays whole',
    (to) => {
      const { k, from, to: there } = whole(to);
      // Guard: it would go 5 units or more toward that side.
      expect(Math.abs(leading(to, there) - leading(to, from))).toBeGreaterThan(5);
      const edge = (leading(to, from) + leading(to, there)) / 2;
      const { off, on } = both(chain(to), viewTo(to, edge));
      // Guard: laid out, all of it is shown; where it would go, it is cut off by half the way there.
      expect(clippedBy(off.values[k].corners, VIEW)).toBe(0);
      expect(Math.abs(edge - leading(to, there))).toBeGreaterThan(2.5);
      // It stays where it is laid out, on its arrowhead, all of it shown.
      expect(on.values[k].corners).toEqual(off.values[k].corners);
      expect(clippedBy(on.values[k].corners, VIEW)).toBe(0);
      expect(on.values[k].depth).toBeGreaterThan(3);
      expect(on.spots).toEqual(off.spots);
    }
  );

  test('a level piece from x = 400 with the view from x = 410: the label keeps its left edge at 414.9, in view', () => {
    const { k, from, to: there } = whole('right');
    // Guard: laid out 38.5 from the VIA, the pill starts 4.9 inside that view; where it would go, 1.2 outside it.
    expect((from.x1 + from.x2) / 2).toBeCloseTo(438.5, 6);
    expect(from.x1).toBeCloseTo(414.925, 6);
    expect(there.x1).toBeCloseTo(408.85, 2);
    const { on } = both(chain('right'), shown(410, 0));
    // In the view, x = 0 is the map's x = 410.
    expect(boundsOf(on.values[k].corners).x1).toBeCloseTo(414.925 - 410, 6);
  });

  test.each(ways)('a chain running %s: cut off already where it is laid out, it is not moved further out', (to) => {
    const { k, from } = whole(to);
    // The view ends 5 units into the label where it is laid out.
    const into = to === 'right' || to === 'down' ? 5 : -5;
    const { off, on } = both(chain(to), viewTo(to, leading(to, from) + into));
    expect(clippedBy(off.values[k].corners, VIEW)).toBeCloseTo(5, 6);
    expect(on.values[k].corners).toEqual(off.values[k].corners);
    expect(on.spots).toEqual(off.spots);
  });

  test.each(ways)('a chain running %s: with the view ending just past where it goes, it moves as before', (to) => {
    const { k, from, to: there } = whole(to);
    const past = to === 'right' || to === 'down' ? -0.5 : 0.5;
    const edge = leading(to, there) + past;
    const { off, on } = both(chain(to), viewTo(to, edge));
    // As far as with the whole map in view, clear of its arrowhead, all of it shown.
    const [was, is] = [boundsOf(off.values[k].corners), boundsOf(on.values[k].corners)];
    expect(leading(to, is) - leading(to, was)).toBeCloseTo(leading(to, there) - leading(to, from), 6);
    expect(on.values[k].depth).toBe(0);
    expect(clippedBy(on.values[k].corners, VIEW)).toBe(0);
  });

  test('cut off as much where it goes as where it is laid out, it moves: the view’s top edge through a level piece’s label', () => {
    const { k, from, to: there } = whole('right');
    // The view from 4 units below the top of the pill, which moves level.
    const { off, on } = both(chain('right'), shown(0, from.y1 + 4));
    expect(clippedBy(off.values[k].corners, VIEW)).toBeCloseTo(4, 6);
    expect(clippedBy(on.values[k].corners, VIEW)).toBeCloseTo(4, 6);
    expect(boundsOf(on.values[k].corners).x1 - boundsOf(off.values[k].corners).x1).toBeCloseTo(there.x1 - from.x1, 6);
    expect(on.values[k].depth).toBe(0);
  });

  test('a link bent through a waypoint, the view ending behind its label after the bend: it stays whole', () => {
    // From A up to the waypoint, then level to Z: 45 % of 450, 52.5 past the bend at x = 150.
    const bent: Build = () => {
      const a = nodeAt('A', [150, 450]);
      const z = nodeAt('Z', [450, 300]);
      return {
        nodes: [a, z],
        links: [
          link(a, z, (l) => {
            l.waypoints = [{ x: 150, y: 300 }];
            l.sides.A.labelOffset = 90;
          }),
        ],
      };
    };
    const seen = both(bent);
    const [from, there] = [boundsOf(seen.off.values[0].corners), boundsOf(seen.on.values[0].corners)];
    expect(from.x1 - there.x1).toBeGreaterThan(5);
    const { off, on } = both(bent, shown((from.x1 + there.x1) / 2, 0));
    expect(clippedBy(off.values[0].corners, VIEW)).toBe(0);
    expect(on.values[0].corners).toEqual(off.values[0].corners);
    expect(clippedBy(on.values[0].corners, VIEW)).toBe(0);
  });
});

describe('a straight link between two nodes is drawn as before (#722)', () => {
  // Both labels on their own arrowheads: by Label Offset, with room behind
  // them, or moved off their nodes onto them.
  const straight =
    (long: number, offset: number): Build =>
    () => {
      const a = nodeAt('A', [150, 300]);
      const z = nodeAt('Z', [150 + long, 300]);
      return {
        nodes: [a, z],
        links: [
          link(a, z, (l) => {
            l.sides.A.labelOffset = offset;
            l.sides.Z.labelOffset = offset;
          }),
        ],
      };
    };

  test.each([
    ['long, its labels by its arrowheads', straight(400, 85)],
    ['short, its labels pushed off its nodes', straight(150, 55)],
  ])('%s: on its arrowheads, and where it was', (_, build) => {
    const { off, on } = both(build);
    expect(on.values).toHaveLength(2);
    on.values.forEach((v) => {
      expect(v.routed).toBe(false);
      expect(v.depth).toBeGreaterThan(0.5);
    });
    expect(on.spots).toEqual(off.spots);
    // The rule does not even look: it is for links through VIA points and waypoints.
    expect(on.asked).toBe(0);
  });
});
