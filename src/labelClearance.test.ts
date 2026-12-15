// The clearance step for link labels (labelClearance.ts, #722), on its own:
// which labels it moves, where to, in what order, and what it does with no
// room. The panel's use of it is in WeathermapPanel.labelClearance.test.tsx.
import {
  ACROSS_COST,
  ALONG_DEGREES,
  arrowObstacle,
  blockedStretch,
  clearLabels,
  clearMemo,
  COVERED_COST,
  GAP,
  Label,
  LABEL_WORK,
  labelTrouble,
  lineObstacles,
  memoFrom,
  Obstacle,
  overlapDepth,
  PlacedLabel,
  Point,
  shapeDepth,
  Spot,
  TOUCH,
  WORK_BUDGET,
  WORK_PER_LABEL,
  workBudget,
  worseOff,
} from './labelClearance';
import { Shape, shapesOverlap } from './labelGrowth';

const box = (cx: number, cy: number, hw: number, hh: number): Shape => ({ cx, cy, hw, hh, ux: 1, uy: 0 });
const node = (cx: number, cy: number, hw: number, hh: number): Obstacle => ({
  kind: 'node',
  shape: box(cx, cy, hw, hh),
});
// A pill 60 x 18 on a level link from (0, 100) to (400, 100), its point 100 along.
const pill = (over: Partial<Label> = {}): Label => ({
  kind: 'value',
  link: 0,
  hw: 30,
  hh: 9,
  ux: 1,
  uy: 0,
  path: [
    { x: 0, y: 100 },
    { x: 400, y: 100 },
  ],
  at: 100,
  lo: 0,
  hi: 200,
  across: 0,
  ranges: [[-12, 12]],
  ...over,
});
// A port label 40 x 8 lying along the same link, 10 px to its left (above it), from 40 along.
const port = (over: Partial<Label> = {}): Label => ({
  kind: 'port',
  link: 0,
  hw: 20,
  hh: 4,
  ux: 1,
  uy: 0,
  path: [
    { x: 60, y: 100 },
    { x: 200, y: 100 },
  ],
  at: 0,
  lo: 0,
  hi: 100,
  across: 10,
  ranges: [
    [10, 40],
    [-40, -10],
  ],
  staysOnItsSide: true,
  ...over,
});
const shapeOf = (label: Label, spot: Spot): Shape => ({
  cx: spot.centre.x,
  cy: spot.centre.y,
  hw: label.hw,
  hh: label.hh,
  ux: label.ux,
  uy: label.uy,
});
const cornersOf = (s: Shape): Point[] =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => ({
    x: s.cx + a * s.hw * s.ux - b * s.hh * s.uy,
    y: s.cy + a * s.hw * s.uy + b * s.hh * s.ux,
  }));

describe('a label with nothing in its way stays exactly where it is', () => {
  test('no obstacles: every label is left alone', () => {
    expect(clearLabels([pill(), pill({ at: 300, lo: 200, hi: 400 }), port({ across: 30 })], [])).toEqual([
      null,
      null,
      null,
    ]);
  });

  test('things near it, touching it, or under its own link do not move it', () => {
    const obstacles: Obstacle[] = [
      // A node beside the pill, a hair from it; one touching it within TOUCH.
      node(100, 130, 30, 20.9),
      node(160 - TOUCH + 20, 100, 20, 9),
      // Its own link's line and arrowhead, right under it.
      ...lineObstacles(
        [
          { x: 0, y: 100 },
          { x: 200, y: 100 },
        ],
        6,
        0
      ),
      arrowObstacle({ x: 110, y: 100 }, { x: 100, y: 95 }, { x: 100, y: 105 }, 0)!,
    ];
    expect(clearLabels([pill()], obstacles)).toEqual([null]);
  });

  test('a line that only crosses a pill does not move it; the same line moves a port label', () => {
    const crossing = lineObstacles(
      [
        { x: 100, y: 0 },
        { x: 100, y: 200 },
      ],
      4,
      7
    );
    expect(clearLabels([pill()], crossing)).toEqual([null]);
    const [moved] = clearLabels(
      [
        port({
          path: [
            { x: 80, y: 100 },
            { x: 300, y: 100 },
          ],
        }),
      ],
      crossing
    );
    expect(moved).not.toBeNull();
  });

  test(`a line within ${ALONG_DEGREES} degrees of the pill's link moves it; one just past that does not`, () => {
    const through = (degrees: number) => {
      const r = (degrees * Math.PI) / 180;
      const d = { x: Math.cos(r) * 300, y: Math.sin(r) * 300 };
      return lineObstacles(
        [
          { x: 100 - d.x, y: 100 - d.y },
          { x: 100 + d.x, y: 100 + d.y },
        ],
        4,
        7
      );
    };
    expect(clearLabels([pill()], through(ALONG_DEGREES - 1))[0]).not.toBeNull();
    expect(clearLabels([pill()], through(ALONG_DEGREES + 1))[0]).toBeNull();
  });

  test('something soft is no reason to move', () => {
    expect(clearLabels([pill()], [{ kind: 'label', soft: true, shape: box(100, 100, 20, 4) }])).toEqual([null]);
  });
});

describe('a label with something in its way moves the least distance to a clear spot', () => {
  test('under a node: it slides along its link, just clear of the node', () => {
    // The node covers x 90..130: the pill (half 30) clears it at 59 or 161.
    const [spot] = clearLabels([pill()], [node(110, 100, 20, 20)]);
    expect(spot).not.toBeNull();
    expect(spot!.across).toBe(0);
    expect(spot!.at).toBeCloseTo(90 - 30 - GAP, 1);
    expect(spot!.centre.y).toBeCloseTo(100, 6);
    expect(shapeDepth(shapeOf(pill(), spot!), box(110, 100, 20, 20))).toBe(0);
  });

  test('it goes the nearer way: back when that is shorter, on when that is', () => {
    const back = clearLabels([pill()], [node(115, 100, 20, 20)])[0]!;
    const on = clearLabels([pill()], [node(85, 100, 20, 20)])[0]!;
    expect(back.at).toBeLessThan(100);
    expect(on.at).toBeGreaterThan(100);
    expect(Math.abs(back.at - 100)).toBeCloseTo(Math.abs(on.at - 100), 1);
  });

  test(`a step across costs ${ACROSS_COST} steps along: a short slide wins, a long one loses to stepping beside the line`, () => {
    // A parallel neighbour's line (y 93..95) through the top of the pill (y 91..109), over a stretch of the link.
    const neighbour = (from: number, to: number) =>
      lineObstacles(
        [
          { x: from, y: 94 },
          { x: to, y: 94 },
        ],
        2,
        7
      );
    // Clear of it across: 5 px down (10 steps). Clear of it along, from 125 on: 6 px back.
    const slide = clearLabels([pill({ ranges: [[-40, 40]] })], neighbour(125, 300))[0]!;
    expect(slide.across).toBe(0);
    expect(slide.at).toBeCloseTo(125 - 30 - GAP, 1);
    // From 110 on: 21 px back, so the 5 px step wins.
    const step = clearLabels([pill({ ranges: [[-40, 40]] })], neighbour(110, 300))[0]!;
    expect(step.at).toBe(100);
    // Away from the neighbour (above, to the left of the link's direction): to the right, negative.
    expect(step.across).toBeCloseTo(-(95 + GAP - 91), 1);
    expect(step.centre.y).toBeCloseTo(100 + 95 + GAP - 91, 1);
    expect(shapeDepth(shapeOf(pill(), step), neighbour(110, 300)[0].shape)).toBe(0);
  });

  test('it never goes further across than its stretches allow', () => {
    // A wall along the whole link, 60 px deep: no spot within 12 px across.
    const wall = node(200, 100, 400, 30);
    const spot = clearLabels([pill()], [wall])[0];
    if (spot) {
      expect(Math.abs(spot.across)).toBeLessThanOrEqual(12 + 1e-9);
    }
    // Given the room, it steps out of the wall.
    const free = clearLabels([pill({ ranges: [[-60, 60]] })], [wall])[0]!;
    expect(Math.abs(free.across)).toBeCloseTo(30 + 9 + GAP, 1);
  });

  test('it stays within its own stretch of the link', () => {
    // The node covers the pill's whole stretch but for its far end.
    const spot = clearLabels([pill({ lo: 80, hi: 190 })], [node(100, 100, 50, 20)])[0]!;
    expect(spot.at).toBeGreaterThanOrEqual(80);
    expect(spot.at).toBeLessThanOrEqual(190 + 1e-9);
    expect(spot.at).toBeCloseTo(150 + 30 + GAP, 1);
  });

  test('on the arrowhead of another link: off its outline, not just off the box round it', () => {
    const arrow = arrowObstacle({ x: 100, y: 96 }, { x: 90, y: 80 }, { x: 110, y: 80 }, 7)!;
    const spot = clearLabels([pill()], [arrow])[0]!;
    expect(overlapDepth(cornersOf(shapeOf(pill(), spot)), arrow.outline!)).toBe(0);
    // A pill beside the arrowhead's point, inside the box round it but off its outline, stays.
    const beside = pill({ at: 135 });
    expect(shapeDepth(box(135, 100, 30, 9), arrow.shape)).toBeGreaterThan(TOUCH);
    expect(clearLabels([beside], [arrow])).toEqual([null]);
  });

  test('a port label slides away from its node, lifts off its line, or goes to the other side: the least of them', () => {
    // A pill over the label's start: sliding on 21 px clears it.
    const slid = clearLabels([port()], [{ kind: 'label', shape: box(50, 90, 9, 9) }])[0]!;
    expect(slid.across).toBe(10);
    expect(slid.at).toBeCloseTo(50 + 9 + 20 + GAP - 60, 1);
    // A wall above the link: only the other side is clear.
    const mirrored = clearLabels([port()], [node(150, 70, 200, 28)])[0]!;
    expect(mirrored.across).toBeLessThan(0);
    expect(mirrored.centre.y).toBeGreaterThan(100);
  });

  test('a port label does not cross another link’s line to get clear', () => {
    // A node on the label (y 84..96); above it a neighbour's line (y 79..81), and free space above that.
    const onIt = node(80, 90, 30, 6);
    const neighbour = lineObstacles(
      [
        { x: -100, y: 80 },
        { x: 500, y: 80 },
      ],
      2,
      7
    );
    const hi = 0;
    const kept = clearLabels([port({ hi, ranges: [[10, 60]] })], [onIt, ...neighbour])[0];
    // Past the line (26 px across and more) is clear, but it stays on this side of it.
    if (kept) {
      expect(kept.centre.y).toBeGreaterThan(81);
    }
    const free = clearLabels([port({ hi, ranges: [[10, 60]], staysOnItsSide: false })], [onIt, ...neighbour])[0]!;
    expect(free.across).toBeGreaterThan(24);
  });

  test('it stays inside the map: a spot outside is not taken', () => {
    // The link starts left of the map's edge; the pill is at x 40, under a node.
    const label = pill({
      path: [
        { x: -100, y: 100 },
        { x: 400, y: 100 },
      ],
      at: 140,
      lo: 0,
      hi: 400,
    });
    const under = node(50, 100, 22, 20);
    // Unbounded, the nearer way is back, to x -3: off the left edge.
    expect(clearLabels([label], [under])[0]!.centre.x).toBeLessThan(0);
    const region = { x1: 0, y1: 0, x2: 400, y2: 200 };
    const inside = clearLabels([label], [under], region)[0]!;
    expect(inside.centre.x).toBeCloseTo(72 + 30 + GAP, 1);
  });
});

describe('who moves', () => {
  test('of two labels on the same spot the first stays and the second moves', () => {
    const [a, b] = clearLabels([pill(), pill({ link: 1 })], []);
    expect(a).toBeNull();
    expect(b).not.toBeNull();
    expect(shapeDepth(box(100, 100, 30, 9), shapeOf(pill(), b!))).toBe(0);
  });

  test('a label that moves keeps clear of the labels placed before it, where they ended up', () => {
    // The first pill is pushed on by a node to 161; the second, at 170, was clear of its home.
    const labels = [pill(), pill({ link: 1, at: 195, lo: 0, hi: 400 })];
    const [a, b] = clearLabels(labels, [node(110, 100, 20, 20)]);
    expect(a).not.toBeNull();
    const first = shapeOf(labels[0], a!);
    const second = b ? shapeOf(labels[1], b) : box(195, 100, 30, 9);
    expect(shapeDepth(first, second)).toBe(0);
  });

  test('a label that moves takes a spot clear of a later label’s home when there is one', () => {
    // Back (to 59) is nearer than on (to 161.5)... both are open; a later label sits at 60.
    const later = pill({ link: 1, at: 50, lo: 0, hi: 400 });
    const [a, b] = clearLabels([pill(), later], [node(110.2, 100, 20, 20)]);
    expect(a!.at).toBeGreaterThan(100);
    expect(b).toBeNull();
    // With no other spot, it takes the later label's, and that one moves in its turn.
    const [a2, b2] = clearLabels([pill({ hi: 100 }), later], [node(110.2, 100, 20, 20)]);
    expect(a2!.at).toBeLessThan(100);
    expect(b2).not.toBeNull();
    expect(shapeDepth(shapeOf(pill(), a2!), shapeOf(later, b2!))).toBe(0);
  });

  test('a label avoids something soft when it can, and takes the spot when it cannot', () => {
    const soft: Obstacle = { kind: 'label', soft: true, shape: box(40, 100, 30, 4) };
    const under = node(110.2, 100, 20, 20);
    expect(clearLabels([pill()], [under, soft])[0]!.at).toBeGreaterThan(100);
    expect(clearLabels([pill({ hi: 100 })], [under, soft])[0]!.at).toBeLessThan(100);
  });
});

describe('with no clear spot', () => {
  // A wall over the whole reach of the pill, deepest at its home.
  const wall = node(100, 100, 300, 14);

  test('it takes the spot it overlaps least, when that beats home', () => {
    const label = pill({ ranges: [[-12, 12]] });
    const spot = clearLabels([label], [wall])[0]!;
    expect(spot).not.toBeNull();
    const at = (s: Shape) => shapeDepth(s, wall.shape);
    expect(at(shapeOf(label, spot))).toBeLessThan(at(box(100, 100, 30, 9)));
    expect(Math.abs(spot.across)).toBeLessThanOrEqual(12);
  });

  test('it stays home when nowhere is better: never worse than before', () => {
    // Nothing to gain along the link, and no room across it.
    const label = pill({ ranges: [[0, 0]] });
    expect(clearLabels([label], [node(100, 100, 600, 40)])).toEqual([null]);
  });

  test(`being covered counts ${COVERED_COST} times being crossed: a port label takes the line, not the node`, () => {
    // Home: under a node. The only other spots: under the node still, or across a neighbour's line.
    const label = port({ hi: 0, ranges: [[10, 22]], staysOnItsSide: false });
    const under = node(80, 92, 40, 5);
    const neighbour = lineObstacles(
      [
        { x: -100, y: 78 },
        { x: 500, y: 78 },
      ],
      3,
      7
    );
    const spot = clearLabels([label], [under, ...neighbour])[0]!;
    expect(shapeDepth(shapeOf(label, spot), under.shape)).toBeLessThan(TOUCH);
    expect(shapeDepth(shapeOf(label, spot), neighbour[0].shape)).toBeGreaterThan(0);
  });

  test('it never takes a spot that covers more of an earlier label than its home does', () => {
    // Home (y 86..94): under a node (y 87..97). Further from the line it
    // leaves the node and meets a pill (y 70..80). 2 px into the pill and off
    // the node is the least overlap in all, but the pill was there first.
    const label = port({ hi: 0, ranges: [[10, 22]], staysOnItsSide: false });
    const under = node(60, 92, 30, 5);
    const pillAbove: Obstacle = { kind: 'label', shape: box(60, 75, 30, 5) };
    const spot = clearLabels([label], [under, pillAbove])[0]!;
    expect(spot).not.toBeNull();
    expect(shapeDepth(shapeOf(label, spot), pillAbove.shape)).toBe(0);
    expect(shapeDepth(shapeOf(label, spot), under.shape)).toBeLessThan(shapeDepth(box(60, 90, 20, 4), under.shape));
    // The same with a node in the pill's place: there the least overlap in all is taken.
    const nodeAbove = node(60, 75, 30, 5);
    const between = clearLabels([label], [under, nodeAbove])[0]!;
    expect(shapeDepth(shapeOf(label, between), nodeAbove.shape)).toBeGreaterThan(0);
  });

  test('it never takes a spot further under a node than its home is', () => {
    // Home: on a pill placed before it, with nowhere to slide. 12 px to
    // either side it is 6 px into that pill and 3 px under the corner of a
    // node: the least overlap in all, but a node is drawn over it. It stops
    // short of the nodes.
    const label = pill({ lo: 100, hi: 100 });
    const first: Obstacle = { kind: 'label', shape: box(100, 100, 30, 9) };
    const corners = [node(60, 78, 13, 5), node(60, 122, 13, 5)];
    const spot = clearLabels([label], [first, ...corners])[0]!;
    expect(spot).not.toBeNull();
    corners.forEach((c) => expect(shapeDepth(shapeOf(label, spot), c.shape)).toBe(0));
    expect(shapeDepth(shapeOf(label, spot), first.shape)).toBeLessThan(shapeDepth(box(100, 100, 30, 9), first.shape));
    // Control: the same things as lines of other links, which are drawn under it: there the least overlap is taken.
    const lines = corners.map((c): Obstacle => ({ kind: 'line', link: 5, shape: c.shape }));
    const crossed = clearLabels([label], [first, ...lines])[0]!;
    expect(lines.some((l) => shapeDepth(shapeOf(label, crossed), l.shape) > 0)).toBe(true);
  });

  test('a pill with no spot short of its own arrowhead may go on to the end of its half', () => {
    // Its stretch (0..110) is under a node; from 141 on it is clear.
    const under = node(60, 100, 50, 20);
    const stuck = clearLabels([pill({ hi: 110 })], [under])[0];
    expect(stuck === null || shapeDepth(shapeOf(pill(), stuck), under.shape) > TOUCH).toBe(true);
    const spot = clearLabels([pill({ hi: 110, far: [0, 160] })], [under])[0]!;
    expect(spot.at).toBeCloseTo(110 + 30 + GAP, 1);
    expect(shapeDepth(shapeOf(pill(), spot), under.shape)).toBe(0);
  });

  test('the wider reach is only used when the nearer one has no clear spot', () => {
    const under = node(110, 100, 20, 20);
    const near = clearLabels([pill()], [under])[0]!;
    const withFar = clearLabels([pill({ far: [0, 400], farRanges: [[-80, 80]] })], [under])[0]!;
    expect(withFar).toEqual(near);
  });

  test('a pill on a link too short to hold it may sit beside the node the link ends under', () => {
    // A 40 px link under two nodes, 8 px of it showing; beside them, 45 px across, there is room.
    const label = pill({
      path: [
        { x: 0, y: 100 },
        { x: 0, y: 60 },
      ],
      at: 20,
      lo: 0,
      hi: 20,
      ranges: [[-33, 33]],
    });
    const nodes = [node(0, 100, 14, 16), node(0, 60, 14, 16)];
    const stuck = clearLabels([label], nodes)[0];
    expect(stuck === null || nodes.some((n) => shapeDepth(shapeOf(label, stuck), n.shape) > TOUCH)).toBe(true);
    const spot = clearLabels([{ ...label, farRanges: [[-60, 60]] }], nodes)[0]!;
    nodes.forEach((n) => expect(shapeDepth(shapeOf(label, spot), n.shape)).toBe(0));
    expect(Math.abs(spot.across)).toBeCloseTo(14 + 30 + GAP, 1);
  });
});

describe('a point on a straight line is no bend', () => {
  // On the line everywhere there is a thin node; beside it, over the pill's
  // home, two more. The nearest clear spot is beside the line, 46 px on.
  const things = [node(200, 100, 300, 2), node(90, 80, 25, 8), node(90, 120, 25, 8)];
  const straight = clearLabels([pill()], things)[0]!;
  const withPoint = (x: number) =>
    clearLabels(
      [
        pill({
          path: [
            { x: 0, y: 100 },
            { x, y: 100 },
            { x: 400, y: 100 },
          ],
        }),
      ],
      things
    )[0];

  test('the pill goes beside its line, past where a waypoint will be', () => {
    expect(Math.abs(straight.across)).toBe(12);
    expect(straight.at).toBeGreaterThan(140);
  });

  test.each([110, 30, 300])('a waypoint on the line at x = %i changes nothing', (x) => {
    expect(withPoint(x)).toEqual(straight);
  });
});

describe('a label that is to stay', () => {
  test('a fixed label stays where it is, whatever is in its way', () => {
    expect(clearLabels([pill({ fixed: true })], [node(100, 100, 20, 20)])).toEqual([null]);
  });

  test('a label placed before a fixed one makes way for it', () => {
    const [first, second] = clearLabels([pill(), pill({ link: 1, fixed: true })], []);
    expect(second).toBeNull();
    expect(first).not.toBeNull();
    expect(shapeDepth(shapeOf(pill(), first!), box(100, 100, 30, 9))).toBe(0);
    // Control: not fixed, the second is the one that moves.
    const [a, b] = clearLabels([pill(), pill({ link: 1 })], []);
    expect([a === null, b === null]).toEqual([true, false]);
  });
});

describe('the problem a label has where it is', () => {
  const placed = (kind: 'value' | 'port', shape: Shape, link = 0): PlacedLabel => ({
    kind,
    link,
    shape,
    along: { x: 1, y: 0 },
  });
  const level = (y: number, link: number) =>
    lineObstacles(
      [
        { x: 0, y },
        { x: 400, y },
      ],
      4,
      link
    );
  const upright = (x: number, link: number) =>
    lineObstacles(
      [
        { x, y: 0 },
        { x, y: 200 },
      ],
      4,
      link
    );

  test('under a node or on another label it is covered; a line of another link crosses it', () => {
    const [a, b, c] = labelTrouble(
      [
        placed('value', box(100, 100, 30, 9)),
        placed('value', box(150, 100, 30, 9), 1),
        placed('port', box(300, 60, 20, 4), 2),
      ],
      [node(100, 112, 10, 6), ...level(60, 7)]
    );
    // a: 3 px under the node, 10 px on b. b: 10 px on a. c: the line through it.
    expect(a).toEqual({ covered: 13, crossed: 0 });
    expect(b).toEqual({ covered: 10, crossed: 0 });
    expect(c.covered).toBe(0);
    expect(c.crossed).toBeGreaterThan(TOUCH);
  });

  test('asked about some labels only: those have what they have with every label asked about, the rest none', () => {
    const labels = [
      placed('value', box(100, 100, 30, 9)),
      placed('value', box(150, 100, 30, 9), 1),
      placed('port', box(300, 60, 20, 4), 2),
    ];
    const things = [node(100, 112, 10, 6), ...level(60, 7)];
    const all = labelTrouble(labels, things);
    const some = labelTrouble(labels, things, [0, 2]);
    expect(some[0]).toEqual(all[0]);
    expect(some[2]).toEqual(all[2]);
    // Guard: the one left out has a problem.
    expect(all[1].covered).toBeGreaterThan(0);
    expect(some[1]).toEqual({ covered: 0, crossed: 0 });
    expect(labelTrouble(labels, things, [])).toEqual(labels.map(() => ({ covered: 0, crossed: 0 })));
  });

  test('a list of things given again with another thing in it is looked through again', () => {
    const label = [placed('value', box(100, 100, 30, 9))];
    const things: Obstacle[] = [node(300, 300, 10, 6)];
    expect(labelTrouble(label, things)).toEqual([{ covered: 0, crossed: 0 }]);
    expect(clearLabels([pill()], things)).toEqual([null]);
    // The same list, a node now on the label: in its place, and one more.
    things[0] = node(100, 112, 10, 6);
    expect(labelTrouble(label, things)).toEqual([{ covered: 3, crossed: 0 }]);
    expect(clearLabels([pill()], things)[0]).not.toBeNull();
    things.push(node(160, 100, 40, 6));
    expect(labelTrouble(label, things)[0].covered).toBeGreaterThan(3);
  });

  test('what does not count for clearLabels does not count here', () => {
    const things: Obstacle[] = [
      // its own link's line, a line that only crosses a pill, something soft, and a node it only touches
      ...level(100, 0),
      ...upright(100, 7),
      { kind: 'label', soft: true, shape: box(100, 100, 30, 9) },
      node(100, 100 + 9 + 5 + TOUCH / 2, 10, 5),
    ];
    expect(labelTrouble([placed('value', box(100, 100, 30, 9))], things)).toEqual([{ covered: 0, crossed: 0 }]);
    // Control: the crossing line does count for a port label.
    expect(labelTrouble([placed('port', box(100, 100, 30, 9))], upright(100, 7))[0].crossed).toBeGreaterThan(TOUCH);
  });

  test('worse off: a problem it did not have, more of it covered, or a greater problem in all', () => {
    const clear = { covered: 0, crossed: 0 };
    expect(worseOff({ covered: 0, crossed: 2 }, clear)).toBe(true);
    expect(worseOff({ covered: 2, crossed: 0 }, clear)).toBe(true);
    // Crossed by a line before, under a node now: worse, though less deep.
    expect(worseOff({ covered: 2, crossed: 0 }, { covered: 0, crossed: 9 })).toBe(true);
    expect(worseOff({ covered: 0, crossed: 9 }, { covered: 0, crossed: 6 })).toBe(true);
    // Not worse: the same, less, or covered for crossed no more than it is worth.
    expect(worseOff(clear, clear)).toBe(false);
    expect(worseOff({ covered: 3, crossed: 2 }, { covered: 3, crossed: 2 })).toBe(false);
    expect(worseOff({ covered: 1, crossed: 0 }, { covered: 3, crossed: 2 })).toBe(false);
    expect(worseOff({ covered: 0, crossed: COVERED_COST * 3 }, { covered: 3, crossed: 0 })).toBe(false);
    expect(worseOff({ covered: 3 + TOUCH / 2, crossed: 0 }, { covered: 3, crossed: 2 })).toBe(false);
  });
});

describe('the work it does is bounded', () => {
  // A pill that only the wider looking clears. A long thin node lies along
  // its link, so nowhere along the line is clear; a tall thin one stands
  // across it where the pill is, so nowhere straight across is clear. Beside
  // the line and 36 px along, it is. Around it, `clutter` small nodes it
  // never meets: each is one more thing to test at every spot tried.
  const hemmed = (k: number, clutter = 0): { label: Label; things: Obstacle[] } => {
    const y = 100 + k * 100;
    return {
      label: pill({
        link: k,
        path: [
          { x: 0, y },
          { x: 400, y },
        ],
      }),
      things: [
        node(100, y, 170, 2),
        node(100, y, 5, 40),
        ...Array.from({ length: clutter }, (_, n) => node(n * 10, y + (n % 2 ? 45 : -45), 2, 2)),
      ],
    };
  };
  const many = (count: number, clutter: number) => {
    const all = Array.from({ length: count }, (_, k) => hemmed(k, clutter));
    return { labels: all.map((h) => h.label), things: all.flatMap((h) => h.things) };
  };
  const spent = (labels: Label[], things: Obstacle[], budget?: number) => {
    const memo = clearMemo();
    const spots = clearLabels(labels, things, null, budget, memo);
    return { spots, work: memo.work, each: memo.found.map((f) => f?.spent ?? 0) };
  };

  test('with nothing left to spend a label is still tried along its link and straight across it, and no further', () => {
    const under = [node(110, 100, 20, 20)];
    const slid = clearLabels([pill()], under, null, 0);
    expect(slid[0]).not.toBeNull();
    expect(slid).toEqual(clearLabels([pill()], under));
    const { label, things } = hemmed(0);
    expect(clearLabels([label], things, null, 0)).toEqual([null]);
    // Control: with something to spend it is cleared, beside its line and along.
    const cleared = clearLabels([label], things)[0]!;
    expect(Math.abs(cleared.across)).toBe(12);
    expect(Math.abs(cleared.at - 100)).toBeCloseTo(36, 1);
  });

  test('what a pass may do grows with the number of labels, and is never less than WORK_BUDGET', () => {
    expect(workBudget(0)).toBe(WORK_BUDGET);
    expect(workBudget(1)).toBe(WORK_BUDGET);
    expect(workBudget(5000)).toBe(5000 * WORK_PER_LABEL);
    expect(workBudget(5001)).toBeGreaterThan(workBudget(5000));
    expect(WORK_BUDGET).toBeGreaterThanOrEqual(10000);
  });

  test('a pass over many labels reaches the last as it does the first: the same as with no bound', () => {
    // 400 pills on 400 links, each needing the wider looking, about 400 tests each.
    const { labels, things } = many(400, 40);
    const bounded = spent(labels, things);
    const full = spent(labels, things, Infinity);
    // Guard: all of it is far more than the least a pass may do.
    expect(full.work).toBeGreaterThan(4 * WORK_BUDGET);
    expect(bounded.spots).toEqual(full.spots);
    expect(bounded.spots.filter((s) => s !== null)).toHaveLength(400);
    // The last is where the first is, on its own link.
    const [first, last] = [bounded.spots[0]!, bounded.spots[399]!];
    expect(last.at).toBeCloseTo(first.at, 6);
    expect(last.across).toBeCloseTo(first.across, 6);
    expect(last.centre.y - first.centre.y).toBeCloseTo(399 * 100, 6);
  });

  test('the links of a map can come in any order: each label has the spot it has with its link first', () => {
    const { labels, things } = many(300, 40);
    const inOrder = clearLabels(labels, things);
    const reversed = clearLabels([...labels].reverse(), [...things].reverse()).reverse();
    expect(inOrder.filter((s) => s !== null)).toHaveLength(300);
    inOrder.forEach((spot, k) => {
      expect(reversed[k]).not.toBeNull();
      expect(reversed[k]!.at).toBeCloseTo(spot!.at, 6);
      expect(reversed[k]!.across).toBeCloseTo(spot!.across, 6);
      expect(reversed[k]!.centre.x).toBeCloseTo(spot!.centre.x, 6);
      expect(reversed[k]!.centre.y).toBeCloseTo(spot!.centre.y, 6);
    });
  });

  test('no label looks for longer than LABEL_WORK: one with nowhere to go leaves the rest of the pass to the others', () => {
    // A pill in a field of small nodes 12 px apart: nowhere it may go is clear.
    const field: Obstacle[] = [];
    for (let x = -60; x <= 260; x += 12) {
      for (let y = 40; y <= 160; y += 12) {
        field.push(node(x, y, 4, 4));
      }
    }
    const lost = pill({ link: 999 });
    const { labels, things } = many(60, 40);
    const others = labels.map((l) => ({ ...l, path: l.path.map((q) => ({ x: q.x, y: q.y + 1000 })) }));
    const theirs = things.map((o) => ({ ...o, shape: { ...o.shape, cy: o.shape.cy + 1000 } }));
    // Control: left to itself it looks for longer than that.
    expect(spent([lost], field, Infinity).each[0]).toBeGreaterThan(LABEL_WORK);
    const pass = spent([lost, ...others], [...field, ...theirs]);
    expect(pass.each[0]).toBeLessThanOrEqual(LABEL_WORK + field.length);
    expect(pass.spots.slice(1).filter((s) => s !== null)).toHaveLength(60);
    expect(pass.spots.slice(1)).toEqual(clearLabels(others, theirs, null, Infinity));
  });

  test('past the bound of a pass, the labels left are tried along their links and straight across, in any order', () => {
    // 300 pills each under a node of its own, on its own link: a slide clears each.
    const labels = Array.from({ length: 300 }, (_, i) =>
      pill({
        link: i,
        path: [
          { x: 0, y: i * 40 },
          { x: 400, y: i * 40 },
        ],
      })
    );
    const nodes = labels.map((_, i) => node(110, i * 40, 20, 12));
    expect(clearLabels(labels, nodes, null, 50)).toEqual(clearLabels(labels, nodes));
    expect(clearLabels(labels, nodes).filter((s) => s !== null)).toHaveLength(300);
    // And of pills that need the wider looking, a small bound clears the first few only.
    const wide = many(40, 40);
    const some = clearLabels(wide.labels, wide.things, null, 2000).filter((s) => s !== null).length;
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(40);
  });
});

describe('what a pass found is kept for the next (ClearMemo)', () => {
  const labels = () => [pill(), pill({ link: 1, at: 120 }), port(), port({ link: 1, across: -10 })];
  const things = (): Obstacle[] => [
    node(110, 100, 20, 20),
    node(330, 60, 10, 10),
    ...lineObstacles(
      [
        { x: 0, y: 86 },
        { x: 400, y: 90 },
      ],
      3,
      7
    ),
  ];

  test('a pass with it gives what a pass without it gives, and looks at nothing twice', () => {
    const memo = clearMemo();
    const first = clearLabels(labels(), things(), null, undefined, memo);
    expect(first).toEqual(clearLabels(labels(), things()));
    expect(first.some((s) => s !== null)).toBe(true);
    const work = memo.work;
    expect(work).toBeGreaterThan(0);
    expect(memo.pass).toBeCloseTo(work, 6);
    // The same again, as other objects with the same numbers: nothing is looked for.
    expect(clearLabels(labels(), things(), null, undefined, memo)).toEqual(first);
    expect(memo.work).toBe(work);
    // What the pass came to is counted as a pass with nothing kept counts it.
    expect(memo.pass).toBeCloseTo(work, 6);
  });

  test('a thing that moves: the labels that meet it are looked at again, and only those', () => {
    const memo = clearMemo();
    clearLabels(labels(), things(), null, undefined, memo);
    const work = memo.work;
    // The node far from every label moves: no label meets anything new.
    const far = things();
    far[1] = node(700, 600, 10, 10);
    expect(clearLabels(labels(), far, null, undefined, memo)).toEqual(clearLabels(labels(), far));
    expect(memo.work).toBe(work);
    // The node on the pills moves on a little: they are placed again.
    const near = things();
    near[0] = node(118, 100, 20, 20);
    const again = clearLabels(labels(), near, null, undefined, memo);
    expect(again).toEqual(clearLabels(labels(), near));
    expect(memo.work).toBeGreaterThan(work);
  });

  test('a label that changes, another part of the map, another map: always what a pass without it gives', () => {
    const memo = clearMemo();
    clearLabels(labels(), things(), null, undefined, memo);
    const grown = labels();
    grown[0] = pill({ hw: 36 });
    expect(clearLabels(grown, things(), null, undefined, memo)).toEqual(clearLabels(grown, things()));
    const region = { x1: 0, y1: 0, x2: 150, y2: 200 };
    expect(clearLabels(labels(), things(), region, undefined, memo)).toEqual(clearLabels(labels(), things(), region));
    const other = [pill({ at: 40 }), port({ link: 3 })];
    expect(clearLabels(other, [node(50, 100, 22, 20)], null, undefined, memo)).toEqual(
      clearLabels(other, [node(50, 100, 22, 20)])
    );
    // With less to spend than a label was found with, it is looked for again.
    expect(clearLabels(labels(), things(), null, 0, memo)).toEqual(clearLabels(labels(), things(), null, 0));
  });

  test('a copy goes on from a pass and leaves what that pass found as it is', () => {
    const first = clearMemo();
    const spots = clearLabels(labels(), things(), null, undefined, first);
    const work = first.work;
    const copy = memoFrom(first);
    expect(copy.work).toBe(0);
    const held = labels().map((l, k) => (k === 1 ? { ...l, fixed: true } : l));
    expect(clearLabels(held, things(), null, undefined, copy)).toEqual(clearLabels(held, things()));
    // The first pass is still known, whole.
    expect(clearLabels(labels(), things(), null, undefined, first)).toEqual(spots);
    expect(first.work).toBe(work);
  });
});

// A layout may be worked out a second time with a few labels placed another
// way (the panel weighs its rule for the port labels of links side by side
// so, #722). Each pass of the second then looks in what that pass of the
// first found, and looks for a spot only for the labels the two differ
// about. What it finds there it counts as looked for, since a layout stops
// by how much it has looked: the count is the one it has alone.
describe('a pass may look in what a pass of another layout found (`also`)', () => {
  const labels = () => [pill(), pill({ link: 1, at: 120 }), port(), port({ link: 1, across: -10 })];
  const things = (): Obstacle[] => [
    node(110, 100, 20, 20),
    node(330, 60, 10, 10),
    ...lineObstacles(
      [
        { x: 0, y: 86 },
        { x: 400, y: 90 },
      ],
      3,
      7
    ),
  ];
  // What a pass over the labels and things found.
  const passOver = (some: ReturnType<typeof labels>, among: Obstacle[], region: Parameters<typeof clearLabels>[2]) => {
    const memo = clearMemo();
    const spots = clearLabels(some, among, region, undefined, memo);
    return { memo, spots };
  };

  test('the same labels and things: the spots and the count of a pass alone, with nothing looked for', () => {
    const other = passOver(labels(), things(), null);
    const was = JSON.stringify(other.memo);
    const alone = passOver(labels(), things(), null);
    const memo = clearMemo();
    expect(clearLabels(labels(), things(), null, undefined, memo, other.memo)).toEqual(alone.spots);
    // Guard: there is something to find, and looking for it is work.
    expect(alone.spots.some((s) => s !== null)).toBe(true);
    expect(alone.memo.work).toBeGreaterThan(0);
    expect(memo.work).toBe(alone.memo.work);
    expect(memo.pass).toBe(alone.memo.pass);
    expect(memo.spared).toBe(memo.work);
    expect(alone.memo.spared).toBe(0);
    // It has what it found for itself now: the same again needs neither.
    expect(clearLabels(labels(), things(), null, undefined, memo)).toEqual(alone.spots);
    expect(memo.work).toBe(alone.memo.work);
    // Nothing was written to the one looked in.
    expect(JSON.stringify(other.memo)).toBe(was);
  });

  test('a thing in another place than there: the labels that meet it are looked for, and only those', () => {
    // One more pill, under a node of its own far from the rest.
    const far = (): Label =>
      pill({
        link: 7,
        path: [
          { x: 2000, y: 100 },
          { x: 2400, y: 100 },
        ],
      });
    const all = () => [...labels(), far()];
    const there = [...things(), node(2100, 100, 20, 20)];
    const other = passOver(all(), there, null);
    // The node on the first labels is a little further on here.
    const here = there.slice();
    here[0] = node(118, 100, 20, 20);
    const alone = passOver(all(), here, null);
    const memo = clearMemo();
    expect(clearLabels(all(), here, null, undefined, memo, other.memo)).toEqual(alone.spots);
    expect(memo.work).toBe(alone.memo.work);
    expect(memo.pass).toBe(alone.memo.pass);
    // The far pill is found there, with what looking for it took; the labels that meet the node are looked for.
    expect(alone.spots[4]).not.toBeNull();
    expect(memo.spared).toBe(alone.memo.found[4]!.spent);
    expect(memo.spared).toBeGreaterThan(0);
    expect(memo.spared).toBeLessThan(memo.work);
  });

  test('a label held here and not there, less to spend, another part of the map, another map: what a pass alone gives', () => {
    const other = passOver(labels(), things(), null);
    const held = labels().map((l, k) => (k === 1 ? { ...l, fixed: true } : l));
    const memo = clearMemo();
    expect(clearLabels(held, things(), null, undefined, memo, other.memo)).toEqual(clearLabels(held, things()));
    expect(memo.work).toBe(passOver(held, things(), null).memo.work);
    // With less to spend than a label was found with there, it is looked for.
    expect(clearLabels(labels(), things(), null, 0, clearMemo(), other.memo)).toEqual(
      clearLabels(labels(), things(), null, 0)
    );
    // Another part of the map shown: nothing there is known here.
    const region = { x1: 0, y1: 0, x2: 150, y2: 200 };
    const shown = clearMemo();
    expect(clearLabels(labels(), things(), region, undefined, shown, other.memo)).toEqual(
      clearLabels(labels(), things(), region)
    );
    expect(shown.spared).toBe(0);
    const map = [pill({ at: 40 }), port({ link: 3 })];
    expect(clearLabels(map, [node(50, 100, 22, 20)], null, undefined, clearMemo(), other.memo)).toEqual(
      clearLabels(map, [node(50, 100, 22, 20)])
    );
  });

  // Two pills on two links, the second's home on the first's, and two small
  // nodes: one by the second pill, one that is on the first pill or far off.
  // In the other layout's first pass the first pill stays, and the second
  // moves off it, up: the node by it is below. In its last pass the first
  // pill is under its node and moves away, so the second is not looked at,
  // and the node by it is above by then. Here the first pill stays again:
  // the second meets what it met in that first pass, by the look of it, and
  // the spot it had then is on the node now.
  test('what the other found in an earlier pass and not in its last is not taken', () => {
    const some = () => [pill({ lo: 100, hi: 100, ranges: [[-40, 40]] }), pill({ link: 1, at: 150, lo: 150, hi: 150 })];
    const [below, above] = [node(170, 118, 4, 4), node(170, 82, 4, 4)];
    const [away, onFirst] = [node(75, 300, 6, 12), node(75, 100, 6, 12)];
    const other = clearMemo();
    const first = clearLabels(some(), [below, away], null, undefined, other);
    expect(first[0]).toBeNull();
    expect(first[1]!.centre.y).toBeLessThan(100);
    const last = clearLabels(some(), [above, onFirst], null, undefined, other);
    expect(last[0]).not.toBeNull();
    expect(last[1]).toBeNull();
    const here = [above, away];
    const alone = clearLabels(some(), here);
    expect(alone[0]).toBeNull();
    expect(alone[1]!.centre.y).toBeGreaterThan(100);
    expect(clearLabels(some(), here, null, undefined, clearMemo(), other)).toEqual(alone);
  });

  // What a label meets is noted by which thing or label it is, and for a
  // label that moved by where it is: not by its size. So each of these looks
  // the same here as there, and is not.
  test('a label that is another size here than there is looked for', () => {
    const under = node(110, 100, 20, 20);
    const other = passOver([pill()], [under], null);
    const wider = () => [pill({ hw: 38 })];
    const alone = passOver(wider(), [under], null);
    const memo = clearMemo();
    expect(clearLabels(wider(), [under], null, undefined, memo, other.memo)).toEqual(alone.spots);
    expect(memo.spared).toBe(0);
    // Guard: wider, it has to go further.
    expect(alone.spots[0]!.at).not.toBe(other.spots[0]!.at);
  });

  test('a label by one that is held where it is, and is another size here than there, is looked for', () => {
    const some = (hw: number) => [pill(), pill({ link: 1, at: 120, hw, fixed: true })];
    const other = passOver(some(30), [], null);
    const alone = passOver(some(38), [], null);
    const memo = clearMemo();
    expect(clearLabels(some(38), [], null, undefined, memo, other.memo)).toEqual(alone.spots);
    expect(memo.spared).toBe(0);
    // Guard: the first makes way for the second, further for the wider one.
    expect(other.spots[0]).not.toBeNull();
    expect(alone.spots[0]!.at).not.toBe(other.spots[0]!.at);
  });

  // The first pill slides along its link from under a node to above the
  // second, which is far from where the first started and has a small node
  // on its lower edge. At the height the first has there, the second has
  // room between the two, 5 px up; at the height it has here, it has not.
  test('a label by one that moved there, the same way and another size here than there, is looked for', () => {
    const things = [node(110, 100, 90, 20), node(250, 135, 10, 5)];
    const some = (hh: number): Label[] => [
      pill({ at: 60, hi: 300, hh, ranges: [[0, 0]] }),
      pill({
        link: 1,
        path: [
          { x: 0, y: 125 },
          { x: 400, y: 125 },
        ],
        at: 250,
        lo: 250,
        hi: 250,
      }),
    ];
    const other = passOver(some(9), things, null);
    const alone = passOver(some(13), things, null);
    // Guard: the first pill moves to the same spot both times, and the second to that room only there.
    expect(alone.spots[0]!.centre).toEqual(other.spots[0]!.centre);
    expect(other.spots[1]!.centre.y).toBeCloseTo(120, 1);
    expect(alone.spots[1]).not.toEqual(other.spots[1]);
    expect(clearLabels(some(13), things, null, undefined, clearMemo(), other.memo)).toEqual(alone.spots);
  });

  // The same three passes on one memo: in the third the second pill meets
  // what it met in the first, by the look of it, and the pass between did
  // not look at it. What the first found is not taken for it, nor by a pass
  // that looks in this memo afterwards; and the looking is counted, also
  // from a copy made after the second pass (memoFrom), as the panel goes on.
  test('what the pass itself found two passes ago is not taken either, nor handed on', () => {
    const some = () => [pill({ lo: 100, hi: 100, ranges: [[-40, 40]] }), pill({ link: 1, at: 150, lo: 150, hi: 150 })];
    const [below, above] = [node(170, 118, 4, 4), node(170, 82, 4, 4)];
    const [away, onFirst] = [node(75, 300, 6, 12), node(75, 100, 6, 12)];
    const here = [above, away];
    const alone = passOver(some(), here, null);
    expect(alone.spots[1]!.centre.y).toBeGreaterThan(100);
    expect(alone.memo.work).toBeGreaterThan(0);
    const memo = clearMemo();
    expect(clearLabels(some(), [below, away], null, undefined, memo)[1]!.centre.y).toBeLessThan(100);
    expect(clearLabels(some(), [above, onFirst], null, undefined, memo)[1]).toBeNull();
    const copy = memoFrom(memo);
    expect(clearLabels(some(), here, null, undefined, copy)).toEqual(alone.spots);
    expect(copy.work).toBe(alone.memo.work);
    const work = memo.work;
    expect(clearLabels(some(), here, null, undefined, memo)).toEqual(alone.spots);
    expect(memo.work - work).toBe(alone.memo.work);
    expect(memo.pass).toBe(alone.memo.pass);
    expect(clearLabels(some(), here, null, undefined, clearMemo(), memo)).toEqual(alone.spots);
  });

  // The own memo of a pass, as the second one above: the first pill moves
  // to the same spot at another height, and the second has room beside it
  // at the one height only.
  test('a label by one that moved the same way and is another size than in the pass before is looked for', () => {
    const things = [node(110, 100, 90, 20), node(250, 135, 10, 5)];
    const some = (hh: number): Label[] => [
      pill({ at: 60, hi: 300, hh, ranges: [[0, 0]] }),
      pill({
        link: 1,
        path: [
          { x: 0, y: 125 },
          { x: 400, y: 125 },
        ],
        at: 250,
        lo: 250,
        hi: 250,
      }),
    ];
    const memo = clearMemo();
    const before = clearLabels(some(9), things, null, undefined, memo);
    const alone = clearLabels(some(13), things);
    // Guard: the first pill moves to the same spot both times, the second to another.
    expect(alone[0]!.centre).toEqual(before[0]!.centre);
    expect(alone[1]).not.toEqual(before[1]);
    expect(clearLabels(some(13), things, null, undefined, memo)).toEqual(alone);
  });

  test('what the pass knows itself comes first, and is not counted again', () => {
    const other = passOver(labels(), things(), null);
    const mine = passOver(labels(), things(), null);
    const work = mine.memo.work;
    expect(clearLabels(labels(), things(), null, undefined, mine.memo, other.memo)).toEqual(mine.spots);
    expect(mine.memo.work).toBe(work);
    expect(mine.memo.spared).toBe(0);
  });
});

describe('a port label is read with its own line', () => {
  // The port label of the helper: its point at x 60 on a level link at y 100,
  // its text above the line (y 86..94), x 40..80. It may slide 100 px along,
  // sit as far below the line, or lift up to 30 px further off it.
  const lineOf = (y: number, link = 5) =>
    lineObstacles(
      [
        { x: -100, y },
        { x: 500, y },
      ],
      2,
      link
    );

  test('it keeps beside its line, sliding along it, before it is lifted off it', () => {
    // A node over its first 15 px: a lift of 6 px clears it, and so does a slide of 16.
    const onIt = node(45, 92, 10, 3);
    const slid = clearLabels([port()], [onIt])[0]!;
    expect(slid.across).toBe(10);
    expect(slid.at).toBeCloseTo(16, 1);
    // Control: a label that is not a port label takes the lift, the lesser move.
    const lifted = clearLabels([port({ staysOnItsSide: false })], [onIt])[0]!;
    expect(lifted.at).toBe(0);
    expect(lifted.across).toBeCloseTo(16, 1);
  });

  test('with no room along its side it goes beside the line on the other side, not off the line', () => {
    const onIt = node(45, 92, 10, 3);
    const mirrored = clearLabels([port({ hi: 10 })], [onIt])[0]!;
    expect(mirrored.across).toBe(-10);
    expect(mirrored.at).toBe(0);
  });

  test('with no room beside the line on either side it is lifted, the least that clears it', () => {
    const onIt = node(45, 92, 10, 3);
    const below = node(60, 110, 30, 3);
    const lifted = clearLabels([port({ hi: 10 })], [onIt, below])[0]!;
    expect(lifted.at).toBe(0);
    expect(lifted.across).toBeCloseTo(16, 1);
  });

  test('beside the line is where it starts from the line, also for a label laid out further off', () => {
    // Laid out 12 px further off its line than it starts, with a node on it there.
    const off = port({ across: 22 });
    const onIt = node(60, 78, 30, 3);
    const back = clearLabels([off], [onIt])[0]!;
    expect(back.across).toBe(10);
    expect(back.at).toBe(0);
  });

  test('it takes no spot as near another link’s line as its own', () => {
    // A wall along its own side of the line; the other side is clear.
    const wall = node(150, 60, 200, 34.5);
    // Another link 18 px below its own: beside its line there, it is 8 px from that one.
    const near = clearLabels([port()], [wall, ...lineOf(118)])[0];
    expect(near).toBeNull();
    // Control: with that link 30 px away the spot is its own line's, and it takes it.
    const far = clearLabels([port()], [wall, ...lineOf(130)])[0]!;
    expect(far.across).toBe(-10);
    // An arrowhead of the other link counts as its line does.
    const head = arrowObstacle({ x: 90, y: 118 }, { x: 30, y: 114 }, { x: 30, y: 122 }, 5)!;
    expect(clearLabels([port({ hi: 0 })], [wall, head])[0]).toBeNull();
    // Along its line, past the arrowhead, it is nearer its own line again.
    const past = clearLabels([port()], [wall, head])[0]!;
    expect(past.across).toBe(-10);
    expect(Math.hypot(past.centre.x - 90, past.centre.y - 118)).toBeGreaterThan(10);
    // Its own link's line there is nothing to it.
    expect(clearLabels([port()], [wall, ...lineOf(118, 0)])[0]!.across).toBe(-10);
  });

  test('lifted off its line, it has no other label between it and the line', () => {
    // A value label beside the line, over the port label; below the line, a node.
    const over = (kind: 'label' | 'node'): Obstacle => ({ kind, shape: box(150, 88, 200, 8) });
    const below = node(150, 127, 200, 23);
    // Above the value label there is room, 15 px further off the line: not taken.
    expect(clearLabels([port()], [over('label'), below])[0]).toBeNull();
    // Control: over a node of the same size it is lifted there.
    const lifted = clearLabels([port()], [over('node'), below])[0]!;
    expect(lifted.across).toBeCloseTo(25, 1);
    // And a label placed before it counts as one given.
    const pillBeside = (link: number) =>
      pill({ link, at: 150, hw: 200, hh: 8, across: 12, ranges: [[12, 12]], lo: 150, hi: 150 });
    expect(clearLabels([pillBeside(1), port()], [below])).toEqual([null, null]);
    // Its own link's value label too: it is not lifted over it.
    expect(clearLabels([pillBeside(0), port()], [below])).toEqual([null, null]);
    expect(clearLabels([port()], [{ ...over('label'), link: 0 }, below])[0]).toBeNull();
  });

  test("laid out over the value label of its own link, it moves no further off the line; never over another link's", () => {
    // The value label beside the line all along, the port label laid out just over it, a node on its start.
    const below = node(150, 127, 200, 23);
    const onIt = node(50, 75, 12, 4);
    const pillBeside = (link: number) =>
      pill({ link, at: 150, hw: 200, hh: 8, across: 12, ranges: [[12, 12]], lo: 150, hi: 150 });
    const over = port({ across: 25 });
    const moved = clearLabels([pillBeside(0), over], [below, onIt])[1]!;
    expect(moved.across).toBeCloseTo(25, 1);
    expect(moved.at).toBeGreaterThan(20);
    expect(moved.at).toBeLessThan(26);
    // Over another link's value label it has no spot: it stays.
    expect(clearLabels([pillBeside(1), over], [below, onIt])).toEqual([null, null]);
  });
});

describe('the same map gives the same spots', () => {
  const labels = () => [pill(), pill({ link: 1, at: 120 }), port(), port({ link: 1, across: -10 })];
  const obstacles = () => [
    node(110, 100, 20, 20),
    ...lineObstacles(
      [
        { x: 0, y: 86 },
        { x: 400, y: 90 },
      ],
      3,
      7
    ),
    arrowObstacle({ x: 200, y: 88 }, { x: 190, y: 83 }, { x: 190, y: 93 }, 7)!,
  ];

  test('twice over, and the labels and obstacles given are left as they were', () => {
    const [l, o] = [labels(), obstacles()];
    const first = clearLabels(l, o);
    expect(clearLabels(l, o)).toEqual(first);
    expect(l).toEqual(labels());
    expect(o).toEqual(obstacles());
    expect(first.some((s) => s !== null)).toBe(true);
  });

  test('a pill that grows a little moves on a little: it does not jump', () => {
    const under = node(110, 100, 20, 20);
    let last = clearLabels([pill()], [under])[0]!.at;
    for (let hw = 30.5; hw <= 40; hw += 0.5) {
      const at = clearLabels([pill({ hw })], [under])[0]!.at;
      expect(Math.abs(at - last)).toBeLessThanOrEqual(0.5 + 1e-6);
      last = at;
    }
  });
});

// A small seeded generator (mulberry32): the same layouts every run.
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('the geometry agrees with shapesOverlap', () => {
  const random = seeded(7);
  const anyShape = (): Shape => {
    const turn = random() * Math.PI * 2;
    return {
      cx: random() * 200,
      cy: random() * 200,
      hw: 2 + random() * 40,
      hh: 2 + random() * 20,
      ux: Math.cos(turn),
      uy: Math.sin(turn),
    };
  };

  test('shapeDepth is above zero exactly where shapesOverlap and where overlapDepth of the outlines is, and never less than it', () => {
    let overlapping = 0;
    for (let i = 0; i < 2000; i++) {
      const [a, b] = [anyShape(), anyShape()];
      const depth = shapeDepth(a, b);
      const outlines = overlapDepth(cornersOf(a), cornersOf(b));
      expect(depth > 1e-6).toBe(outlines > 1e-6);
      expect(depth).toBeGreaterThanOrEqual(outlines - 1e-6);
      if (depth > 1e-6) {
        overlapping++;
        expect(shapesOverlap(a, b)).toBe(true);
      } else {
        expect(shapesOverlap({ ...a, hw: a.hw - 1e-6, hh: a.hh - 1e-6 }, b)).toBe(false);
      }
    }
    expect(overlapping).toBeGreaterThan(200);
  });

  test('blockedStretch: inside the stretch the shape is within the gap of the other, outside it is clear of it', () => {
    let blocked = 0;
    for (let i = 0; i < 1500; i++) {
      const [a, other] = [anyShape(), anyShape()];
      const turn = random() * Math.PI * 2;
      const dir = { x: Math.cos(turn), y: Math.sin(turn) };
      const origin = { x: a.cx, y: a.cy };
      const b = blockedStretch(origin, dir, a.hw, a.hh, a.ux, a.uy, other, GAP);
      const at = (t: number, grow: number): Shape => ({
        ...a,
        cx: origin.x + dir.x * t,
        cy: origin.y + dir.y * t,
        hw: a.hw + grow,
        hh: a.hh + grow,
      });
      if (!b) {
        [-300, -50, 0, 50, 300].forEach((t) => expect(shapesOverlap(at(t, GAP - 1e-3), other)).toBe(false));
        continue;
      }
      blocked++;
      expect(b[0]).toBeLessThan(b[1]);
      expect(shapesOverlap(at((b[0] + b[1]) / 2, GAP), other)).toBe(true);
      // Just outside either end the shape itself, and its gap, are clear of the other.
      [b[0] - 0.01, b[1] + 0.01].forEach((t) => expect(shapesOverlap(at(t, GAP / 2), other)).toBe(false));
    }
    expect(blocked).toBeGreaterThan(300);
  });
});

// Seeded random maps: nodes, links between them with lines and arrowheads,
// a pill on each half of each link and a port label at each end. After the
// step: a label it moved to a clear spot is clear; a label that still has a
// problem had no clear spot anywhere it may go (checked by trying every spot
// on a fine grid, with a margin, since the step looks along its link, across
// it, and along it at every few px across); and nothing clear moved.
describe('seeded random layouts: no problem remains wherever a clear spot existed', () => {
  interface Layout {
    labels: Label[];
    obstacles: Obstacle[];
  }
  const layout = (seed: number, nodes: number, links: number): Layout => {
    const random = seeded(seed);
    const at = Array.from({ length: nodes }, () => ({ x: 40 + random() * 720, y: 40 + random() * 420 }));
    const obstacles: Obstacle[] = at.map((p) => node(p.x, p.y, 22, 11));
    const labels: Label[] = [];
    const ports: Label[] = [];
    for (let i = 0; i < links; i++) {
      const a = Math.floor(random() * nodes);
      const z = (a + 1 + Math.floor(random() * (nodes - 1))) % nodes;
      const [p, q] = [at[a], at[z]];
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 30) {
        continue;
      }
      const dir = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      obstacles.push(...lineObstacles([p, mid], 4, i), ...lineObstacles([q, mid], 4, i));
      const head = (tip: Point, s: number) => {
        const base = { x: tip.x - dir.x * 10 * s, y: tip.y - dir.y * 10 * s };
        return arrowObstacle(
          tip,
          { x: base.x + dir.y * 5, y: base.y - dir.x * 5 },
          { x: base.x - dir.y * 5, y: base.y + dir.x * 5 },
          i
        )!;
      };
      obstacles.push(head(mid, 1), head(mid, -1));
      const hw = 16 + random() * 14;
      const along = hw * Math.abs(dir.x) + 9 * Math.abs(dir.y);
      const beside = Math.ceil(hw * Math.abs(dir.y) + 9 * Math.abs(dir.x) + 2 + GAP);
      const reach = Math.max(0, length / 2 - 10 - along);
      [0, 1].forEach((side) => {
        const t = side === 0 ? length * 0.3 : length * 0.7;
        labels.push({
          kind: 'value',
          link: i,
          hw,
          hh: 9,
          ux: 1,
          uy: 0,
          path: [p, q],
          at: t,
          lo: side === 0 ? 0 : length - reach,
          hi: side === 0 ? reach : length,
          across: 0,
          ranges: [[-beside, beside]],
        });
        const from = side === 0 ? p : q;
        const s = side === 0 ? 1 : -1;
        const start = { x: from.x + dir.x * s * 30, y: from.y + dir.y * s * 30 };
        const room = Math.max(0, length / 2 - 30 - 20);
        ports.push({
          kind: 'port',
          link: i,
          hw: 18,
          hh: 4,
          ux: dir.x,
          uy: dir.y,
          path: [start, { x: start.x + dir.x * s * (room + 1), y: start.y + dir.y * s * (room + 1) }],
          at: 0,
          lo: 0,
          hi: room,
          across: 9,
          ranges: [
            [9, 40],
            [-40, -9],
          ],
          staysOnItsSide: true,
        });
      });
    }
    return { labels: [...labels, ...ports], obstacles };
  };

  // What is in a label's way at a spot, as the step has it.
  const cos = Math.cos((ALONG_DEGREES * Math.PI) / 180);
  const hardFor = (label: Label, o: Obstacle): boolean => {
    if ((o.kind === 'line' || o.kind === 'arrow') && o.link === label.link) {
      return false;
    }
    if (o.kind === 'line' && label.kind === 'value') {
      const d = { x: label.path[1].x - label.path[0].x, y: label.path[1].y - label.path[0].y };
      const len = Math.hypot(d.x, d.y);
      return Math.abs((o.shape.ux * d.x + o.shape.uy * d.y) / len) >= cos - 1e-9;
    }
    return true;
  };
  const depthAt = (label: Label, shape: Shape, obstacles: Obstacle[], others: Shape[]): number =>
    Math.max(
      0,
      ...obstacles
        .filter((o) => hardFor(label, o))
        .map((o) =>
          o.outline && shapeDepth(shape, o.shape) > 0
            ? overlapDepth(cornersOf(shape), o.outline)
            : shapeDepth(shape, o.shape)
        ),
      ...others.map((s) => shapeDepth(shape, s))
    );
  // How much a label is in trouble at a spot, as the step counts it with no clear spot.
  const troubleAt = (label: Label, shape: Shape, obstacles: Obstacle[], others: Shape[]): number =>
    obstacles
      .filter((o) => hardFor(label, o))
      .reduce(
        (sum, o) =>
          sum +
          (o.kind === 'line' || o.kind === 'arrow' ? 1 : COVERED_COST) *
            overlapDepth(cornersOf(shape), o.outline ?? cornersOf(o.shape)),
        0
      ) + others.reduce((sum, s) => sum + COVERED_COST * overlapDepth(cornersOf(shape), cornersOf(s)), 0);
  const centreAt = (label: Label, at: number, across: number): Point => {
    const [p, q] = label.path;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const d = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    return { x: p.x + d.x * at + d.y * across, y: p.y + d.y * at - d.x * across };
  };
  const shapeAtSpot = (label: Label, at: number, across: number): Shape => {
    const c = centreAt(label, at, across);
    return { cx: c.x, cy: c.y, hw: label.hw, hh: label.hh, ux: label.ux, uy: label.uy };
  };
  // How far a point is from the nearest line or arrowhead of another link.
  const toOtherLinks = (label: Label, c: { cx: number; cy: number }): number =>
    Math.min(
      Infinity,
      ...obstaclesOfOthers(label).map((o) => {
        const l = o.shape;
        const along = Math.max(-l.hw, Math.min(l.hw, (c.cx - l.cx) * l.ux + (c.cy - l.cy) * l.uy));
        return Math.hypot(c.cx - l.cx - l.ux * along, c.cy - l.cy - l.uy * along);
      })
    );
  let inLayout: Obstacle[] = [];
  const obstaclesOfOthers = (label: Label) =>
    inLayout.filter((o) => (o.kind === 'line' || o.kind === 'arrow') && o.link !== label.link);
  // A spot the step is bound to find: clear by a margin of everything in the
  // label's way, and, for a port label, reached without crossing a line,
  // nearer its own line than another link's, with no label in between.
  const MARGIN = 6;
  const roomyAt = (label: Label, at: number, across: number, obstacles: Obstacle[], others: Shape[]): boolean => {
    const s = shapeAtSpot(label, at, across);
    const grown = { ...s, hw: s.hw + MARGIN, hh: s.hh + MARGIN };
    if (
      obstacles.some((o) => hardFor(label, o) && shapesOverlap(grown, o.shape)) ||
      others.some((o) => shapesOverlap(grown, o))
    ) {
      return false;
    }
    if (label.staysOnItsSide) {
      const on = centreAt(label, at, 0);
      const len = Math.hypot(s.cx - on.x, s.cy - on.y);
      const leash: Shape = {
        cx: (s.cx + on.x) / 2,
        cy: (s.cy + on.y) / 2,
        hw: len / 2 + MARGIN,
        hh: MARGIN,
        ux: (s.cx - on.x) / len,
        uy: (s.cy - on.y) / len,
      };
      if (obstacles.some((o) => o.kind === 'line' && o.link !== label.link && shapesOverlap(leash, o.shape))) {
        return false;
      }
      // Nearer its own line than any other link's, and no label between it and its line.
      if (toOtherLinks(label, s) < len + MARGIN) {
        return false;
      }
      const between: Shape = {
        cx: (s.cx + on.x) / 2,
        cy: (s.cy + on.y) / 2,
        hw: len / 2,
        hh: label.hw + MARGIN,
        ux: (s.cx - on.x) / len,
        uy: (s.cy - on.y) / len,
      };
      return len <= 9 || !others.some((o) => shapesOverlap(between, o));
    }
    return true;
  };

  test.each([
    [11, 8, 9],
    [12, 12, 16],
    [13, 16, 20],
    [14, 20, 30],
    [15, 26, 40],
    [16, 10, 30],
  ])('seed %i: %i nodes, %i links', (seed, nodes, links) => {
    const { labels, obstacles } = layout(seed, nodes, links);
    inLayout = obstacles;
    const spots = clearLabels(labels, obstacles, null, Infinity);
    const drawn = labels.map((l, i) => (spots[i] ? shapeOf(l, spots[i]!) : shapeAtSpot(l, l.at, l.across)));
    const homes = labels.map((l) => shapeAtSpot(l, l.at, l.across));
    let moved = 0;
    let clearedByMoving = 0;
    let stuck = 0;
    labels.forEach((label, i) => {
      const before = drawn.slice(0, i);
      const atHome = depthAt(label, homes[i], obstacles, before);
      const now = depthAt(label, drawn[i], obstacles, before);
      if (spots[i]) {
        moved++;
        // Only a label with something in its way moves, and never to a worse spot.
        expect(atHome).toBeGreaterThan(TOUCH);
        expect(
          now <= TOUCH || troubleAt(label, drawn[i], obstacles, before) < troubleAt(label, homes[i], obstacles, before)
        ).toBe(true);
        // It stays within what it is allowed.
        expect(spots[i]!.at).toBeGreaterThanOrEqual(Math.min(label.lo, label.at) - 1e-6);
        expect(spots[i]!.at).toBeLessThanOrEqual(Math.max(label.hi, label.at) + 1e-6);
        expect(
          label.ranges.some(([a, b]) => spots[i]!.across >= a - 1e-6 && spots[i]!.across <= b + 1e-6) ||
            spots[i]!.across === label.across
        ).toBe(true);
        if (now <= TOUCH) {
          clearedByMoving++;
        }
        // A port label that moved is nearer its own link's line than any other link's.
        if (label.kind === 'port') {
          expect(toOtherLinks(label, drawn[i])).toBeGreaterThan(Math.abs(spots[i]!.across));
        }
      } else if (atHome <= TOUCH) {
        return;
      }
      if (now > TOUCH) {
        stuck++;
        // Still in trouble: then nowhere it may go was clear. Every spot on a 2 px grid.
        const roomy: string[] = [];
        const lo = Math.min(label.lo, label.at);
        const hi = Math.max(label.hi, label.at);
        for (let at = lo; at <= hi && roomy.length === 0; at += 2) {
          for (const [from, to] of [[label.across, label.across], ...label.ranges]) {
            for (let across = from; across <= to && roomy.length === 0; across += 2) {
              if (roomyAt(label, at, across, obstacles, before)) {
                roomy.push(
                  `label ${i} (${label.kind}) had room at ${at.toFixed(0)} along, ${across.toFixed(0)} across`
                );
              }
            }
          }
        }
        expect(roomy).toEqual([]);
      }
    });
    // The layouts are crowded enough to test something.
    expect(moved).toBeGreaterThan(2);
    expect(clearedByMoving).toBeGreaterThan(1);
    // The same again: nothing depends on what ran before.
    expect(clearLabels(labels, obstacles, null, Infinity)).toEqual(spots);
    expect(stuck).toBeGreaterThanOrEqual(0);
  });
});
