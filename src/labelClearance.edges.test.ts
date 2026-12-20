// Edge cases of the measures labelClearance.ts judges a label's spot by
// (labelTrouble, worseOff), of the obstacles the panel makes for it
// (lineObstacles, arrowObstacle), and of clearLabels itself: what counts at
// exactly TOUCH, where an arrowhead is, what a degenerate piece of a line or
// arrowhead gives, a label on a bent line, and what tells a pass that
// something changed since the last (ClearMemo). Each test here catches a
// change to the code that the tests of labelClearance.test.ts let through
// (npm run test:mutation).
import {
  arrowObstacle,
  clearLabels,
  clearMemo,
  Label,
  labelTrouble,
  lineObstacles,
  memoFrom,
  Obstacle,
  overlapDepth,
  PlacedLabel,
  Point,
  shapeDepth,
  TOUCH,
  worseOff,
} from './labelClearance';
import { Shape } from './labelGrowth';

const box = (cx: number, cy: number, hw: number, hh: number): Shape => ({ cx, cy, hw, hh, ux: 1, uy: 0 });
const node = (cx: number, cy: number, hw: number, hh: number): Obstacle => ({
  kind: 'node',
  shape: box(cx, cy, hw, hh),
});
const placed = (kind: 'value' | 'port', shape: Shape, link = 0): PlacedLabel => ({
  kind,
  link,
  shape,
  along: { x: 1, y: 0 },
});
const cornersOf = (s: Shape): Point[] => [
  { x: s.cx - s.hw, y: s.cy - s.hh },
  { x: s.cx + s.hw, y: s.cy - s.hh },
  { x: s.cx + s.hw, y: s.cy + s.hh },
  { x: s.cx - s.hw, y: s.cy + s.hh },
];
const expectShape = (got: Shape, want: Shape) => {
  for (const key of ['cx', 'cy', 'hw', 'hh', 'ux', 'uy'] as const) {
    expect(got[key]).toBeCloseTo(want[key], 9);
  }
};

describe('only what is deeper than TOUCH counts', () => {
  // A pill 60 x 18 at (100, 100): its bottom edge is at y = 109.
  const pill = placed('value', box(100, 100, 30, 9));

  test('a node in it by TOUCH or less is no problem; a little more is', () => {
    // A node 20 x 10 whose top edge is 0.25, 0.5 and 1 above the pill's bottom.
    expect(labelTrouble([pill], [node(100, 113.75, 10, 5)])).toEqual([{ covered: 0, crossed: 0 }]);
    expect(labelTrouble([pill], [node(100, 109 + 5 - TOUCH, 10, 5)])).toEqual([{ covered: 0, crossed: 0 }]);
    expect(labelTrouble([pill], [node(100, 113, 10, 5)])).toEqual([{ covered: 1, crossed: 0 }]);
  });

  test('another label in it by TOUCH or less is no problem for either; a little more is', () => {
    const below = (overlap: number) => placed('value', box(100, 118 - overlap, 30, 9), 1);
    expect(labelTrouble([pill, below(0.25)], [])).toEqual([
      { covered: 0, crossed: 0 },
      { covered: 0, crossed: 0 },
    ]);
    expect(labelTrouble([pill, below(TOUCH)], [])).toEqual([
      { covered: 0, crossed: 0 },
      { covered: 0, crossed: 0 },
    ]);
    expect(labelTrouble([pill, below(1)], [])).toEqual([
      { covered: 1, crossed: 0 },
      { covered: 1, crossed: 0 },
    ]);
  });
});

describe('an arrowhead is where its triangle is', () => {
  // Another link's arrowhead pointing right, its tip at (120, 100): the box
  // round it is x 100..120, y 90..110, the triangle half of that.
  const tip = { x: 120, y: 100 };
  const arrow = arrowObstacle(tip, { x: 100, y: 90 }, { x: 100, y: 110 }, 5)!;

  test('a label in a corner of the box round it, off the triangle, has no problem', () => {
    // x 114..120, y 90..94: the triangle's edge is below it (y 97 to 100 there).
    const label = box(117, 92, 3, 2);
    // Guard: the boxes overlap well past TOUCH.
    expect(shapeDepth(label, arrow.shape)).toBeGreaterThan(3);
    expect(labelTrouble([placed('port', label)], [arrow])).toEqual([{ covered: 0, crossed: 0 }]);
  });

  test('an arrowhead on a label crosses it, as deep as its triangle reaches', () => {
    // x 112..118, y 94..98: its lower left corner is in the triangle.
    const label = box(115, 96, 3, 2);
    const deep = overlapDepth(cornersOf(label), arrow.outline!);
    // Guard: the triangle reaches into it, less far than the box round it.
    expect(deep).toBeGreaterThan(TOUCH);
    expect(deep).toBeLessThan(shapeDepth(label, arrow.shape));
    const [trouble] = labelTrouble([placed('value', label)], [arrow]);
    expect(trouble.covered).toBe(0);
    expect(trouble.crossed).toBeCloseTo(deep, 9);
  });
});

test('a label asked about that is not there is passed over', () => {
  const labels = [placed('value', box(100, 100, 30, 9))];
  const things = [node(100, 112, 10, 6)];
  expect(labelTrouble(labels, things, [0, 3])).toEqual([{ covered: 3, crossed: 0 }]);
});

describe('worse off by TOUCH or less is not worse off', () => {
  test('covered by exactly TOUCH more, with less crossing it', () => {
    expect(worseOff({ covered: 3 + TOUCH, crossed: 0 }, { covered: 3, crossed: 2 })).toBe(false);
    // Control: a little more is.
    expect(worseOff({ covered: 3 + 2 * TOUCH, crossed: 0 }, { covered: 3, crossed: 2 })).toBe(true);
  });

  test('crossed by exactly TOUCH more', () => {
    expect(worseOff({ covered: 0, crossed: 9 + TOUCH }, { covered: 0, crossed: 9 })).toBe(false);
    expect(worseOff({ covered: 0, crossed: 9 + 2 * TOUCH }, { covered: 0, crossed: 9 })).toBe(true);
  });

  test('crossed as much as it was, and no longer covered', () => {
    expect(worseOff({ covered: 0, crossed: 2 }, { covered: 2, crossed: 2 })).toBe(false);
  });
});

describe('the obstacles of a line and an arrowhead', () => {
  test('a line gives one box for each piece of it with a length, as wide as its stroke', () => {
    const at = { x: 0, y: 0 };
    const out = lineObstacles([at, { ...at }, { x: 30, y: 40 }], 4, 3);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe('line');
    expect(out[0].link).toBe(3);
    expectShape(out[0].shape, { cx: 15, cy: 20, hw: 25, hh: 2, ux: 0.6, uy: 0.8 });
  });

  test('a line with no width, or a width that is not a number, gives none', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 30, y: 40 },
    ];
    expect(lineObstacles(points, 0, 3)).toEqual([]);
    expect(lineObstacles(points, NaN, 3)).toEqual([]);
  });

  test('an arrowhead is the box round it, along it from its base to its tip', () => {
    // Base centre (100, 100), tip 50 along (0.6, 0.8), 20 wide.
    const [tip, p1, p2] = [
      { x: 130, y: 140 },
      { x: 92, y: 106 },
      { x: 108, y: 94 },
    ];
    const o = arrowObstacle(tip, p1, p2, 5)!;
    expect(o.kind).toBe('arrow');
    expect(o.link).toBe(5);
    expect(o.outline).toEqual([tip, p1, p2]);
    expectShape(o.shape, { cx: 115, cy: 120, hw: 25, hh: 10, ux: 0.6, uy: 0.8 });
  });

  test('an arrowhead with no length or no width is none', () => {
    const [p1, p2] = [
      { x: 100, y: 90 },
      { x: 100, y: 110 },
    ];
    expect(arrowObstacle({ x: 100, y: 100 }, p1, p2, 5)).toBeNull();
    expect(arrowObstacle({ x: 120, y: 100 }, p1, { ...p1 }, 5)).toBeNull();
    expect(arrowObstacle({ x: NaN, y: 100 }, p1, p2, 5)).toBeNull();
  });
});

test('an outline with a point given twice overlaps as the outline does', () => {
  const triangle = [
    { x: 120, y: 100 },
    { x: 100, y: 90 },
    { x: 100, y: 110 },
  ];
  const label = cornersOf(box(115, 96, 3, 2));
  const depth = overlapDepth(label, triangle);
  expect(depth).toBeGreaterThan(TOUCH);
  expect(overlapDepth(label, [triangle[0], triangle[0], triangle[1], triangle[2]])).toBeCloseTo(depth, 9);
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
const level = (y: number, link: number) =>
  lineObstacles(
    [
      { x: 0, y },
      { x: 400, y },
    ],
    4,
    link
  );

describe('a label on a bent line', () => {
  // Level for 200 px, then straight down for 300: the pill's point is 100 down the second piece.
  const bent = (over: Partial<Label> = {}) =>
    pill({
      path: [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
        { x: 200, y: 400 },
      ],
      at: 300,
      lo: 220,
      hi: 480,
      ...over,
    });

  test('moves along the piece it is on', () => {
    const [spot] = clearLabels([bent()], [node(200, 200, 20, 20)]);
    expect(spot).not.toBeNull();
    expect(spot!.at).toBeGreaterThan(200);
    // On the piece going down: across is to the right of it, along is down it.
    expect(spot!.centre.x).toBeCloseTo(200 + spot!.across, 6);
    expect(spot!.centre.y).toBeCloseTo(100 + (spot!.at - 200), 6);
  });

  test('a point a hair past the end of its line is on the last piece', () => {
    const [spot] = clearLabels([bent({ at: 500 + 1e-6, hi: 500 + 1e-6 })], [node(200, 400, 20, 20)]);
    expect(spot).not.toBeNull();
    expect(spot!.centre.x).toBeCloseTo(200 + spot!.across, 6);
  });
});

describe('what a pass found is looked for again when anything it depends on changes (ClearMemo)', () => {
  // Each case: a layout, then the same layout with one thing changed. The
  // label has a problem where it is laid out in both, so a pass looks for a
  // spot for it, and the change changes what it finds. A pass that goes on
  // from the first pass gives what a pass of the second layout alone gives.
  const onPill = [node(100, 100, 10, 6)];
  // Held where it is along, the pill is clear of this node 16 or more across.
  const held = { lo: 100, hi: 100, ranges: [[-30, 30]] as Array<[number, number]> };
  const covering = [node(100, 100, 40, 6)];
  // A line of another link straight across the pill, where it is held: in
  // the way of a port label wherever it goes; a value label only keeps off
  // it when it can.
  const across = [
    ...covering,
    ...lineObstacles(
      [
        { x: 100, y: 0 },
        { x: 100, y: 200 },
      ],
      4,
      7
    ),
  ];
  const lowered = [
    { x: 0, y: 102 },
    { x: 400, y: 102 },
  ];
  const cases: Array<[string, [Label[], Obstacle[]], [Label[], Obstacle[]]]> = [
    ['the kind of label', [[pill(held)], across], [[pill({ ...held, kind: 'port' })], across]],
    ['the line it is on', [[pill()], onPill], [[pill({ path: lowered })], onPill]],
    ['how far across it may go', [[pill({ ...held, ranges: [[-12, 12]] })], covering], [[pill(held)], covering]],
    // Its own link's line along it is never in its way; another link's is.
    [
      'the link of a line',
      [[pill({ link: 3 })], [...onPill, ...level(100, 3)]],
      [[pill({ link: 3 })], [...onPill, ...level(100, 5)]],
    ],
  ];

  test.each(cases)('%s', (_, [firstLabels, firstThings], [labels, things]) => {
    const alone = clearLabels(labels, things);
    // Guard: the change changes where the label goes.
    expect(alone).not.toEqual(clearLabels(firstLabels, firstThings));
    const memo = clearMemo();
    clearLabels(firstLabels, firstThings, null, undefined, memo);
    expect(clearLabels(labels, things, null, undefined, memo)).toEqual(alone);
  });

  test('a copy that meets a thing that moved leaves the first as it was', () => {
    const labels = [pill(), pill({ link: 1, at: 160 })];
    const things = [node(100, 100, 10, 6), node(330, 60, 10, 10)];
    const first = clearMemo();
    const spots = clearLabels(labels, things, null, undefined, first);
    const work = first.work;
    const copy = memoFrom(first);
    const moved = [node(170, 100, 10, 6), things[1]];
    expect(clearLabels(labels, moved, null, undefined, copy)).toEqual(clearLabels(labels, moved));
    // The first still knows its things as they were: nothing is looked for again.
    expect(clearLabels(labels, things, null, undefined, first)).toEqual(spots);
    expect(first.work).toBe(work);
  });
});
