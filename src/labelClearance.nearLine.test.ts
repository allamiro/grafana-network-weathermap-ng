// A value label that has to move keeps reading as its own link's (#722):
// clearLabels with a pill's `near`, on its own. On global-backbone the FRA →
// DXB value was pushed off its node 39 px from its short link, over empty map
// beside FRA's other value: the nearest clear spot straight across won, over
// a clear spot along the link within a pill's height of its line.
import { clearLabels, clearMemo, Label, lineObstacles, Obstacle, Spot, TOUCH, withinNear } from './labelClearance';
import { Shape, shapesOverlap } from './labelGrowth';

const box = (cx: number, cy: number, hw: number, hh: number): Shape => ({ cx, cy, hw, hh, ux: 1, uy: 0 });
const node = (cx: number, cy: number, hw: number, hh: number): Obstacle => ({
  kind: 'node',
  shape: box(cx, cy, hw, hh),
});
// Another link's value label.
const label = (cx: number, cy: number, hw: number, hh: number, link = 1): Obstacle => ({
  kind: 'label',
  link,
  shape: box(cx, cy, hw, hh),
});

// A pill 60 x 18 on a short level link from (0, 100) to (200, 100), drawn 2
// px wide: its home 100 along, its own stretch 95 to 105 and beside the line
// as far as 12 across (9 + 1 + GAP 1 + 1), and as far as it may go 60 to 140
// along and 60 across, beside the node (farRanges). Read with its line within
// one pill height of it: `near` 9 + 1 + 18 = 28 across.
const NEAR = 28;
const pill = (over: Partial<Label> = {}): Label => ({
  kind: 'value',
  link: 0,
  hw: 30,
  hh: 9,
  ux: 1,
  uy: 0,
  path: [
    { x: 0, y: 100 },
    { x: 200, y: 100 },
  ],
  at: 100,
  lo: 95,
  hi: 105,
  far: [60, 140],
  across: 0,
  ranges: [[-12, 12]],
  farRanges: [[-60, 60]],
  near: NEAR,
  ...over,
});
const shapeOf = (l: Label, spot: Spot): Shape => ({
  cx: spot.centre.x,
  cy: spot.centre.y,
  hw: l.hw,
  hh: l.hh,
  ux: 1,
  uy: 0,
});
// How far a pill at `spot` is from a level line at `y`, centre to line.
const fromLine = (spot: Spot, y: number) => Math.abs(spot.centre.y - y);
const clearOf = (l: Label, spot: Spot, things: Obstacle[]) =>
  things.filter((o) => shapesOverlap(shapeOf(l, spot), o.shape, -TOUCH)).map((o) => o.kind);

// Home under another link's value label; two narrow nodes above and below the
// line at home, so nothing is clear straight across within 45 of the line
// (the nearest clear spot there, and the one 1.8.9 took), but at 20 across
// the pill is clear from 65 along.
const pushed = (): Obstacle[] => [label(100, 100, 30, 9), node(100, 75, 5, 10), node(100, 125, 5, 10)];

describe('a pill that has to move keeps within a pill height of its own line', () => {
  test('a clear spot along its link within `near` wins over a clear spot straight across further off', () => {
    const things = pushed();
    const [spot] = clearLabels([pill()], things);
    expect(spot).not.toBeNull();
    // 1.8.9: 45 across, at home along (two and a half pill heights off).
    expect(fromLine(spot!, 100)).toBeLessThanOrEqual(NEAR);
    expect(clearOf(pill(), spot!, things)).toEqual([]);
    // Guard: without `near` it is the spot straight across, 45 off.
    const [plain] = clearLabels([pill({ near: undefined })], things);
    expect(plain && Math.abs(plain.across)).toBeCloseTo(45, 2);
    expect(plain!.at).toBe(100);
  });

  test('never a spot nearer another link’s line than its own: the side away from it', () => {
    // Another link's line running beside it, 36 above: 20 above its own
    // line a pill is clear of it, and nearer it (16) than its own line.
    const other = lineObstacles(
      [
        { x: 0, y: 64 },
        { x: 200, y: 64 },
      ],
      2,
      2
    );
    const things = [...pushed(), ...other];
    const [spot] = clearLabels([pill()], things);
    expect(spot).not.toBeNull();
    expect(fromLine(spot!, 100)).toBeLessThanOrEqual(NEAR);
    expect(fromLine(spot!, 100)).toBeLessThan(fromLine(spot!, 64));
    // Below its line, away from the other.
    expect(spot!.centre.y).toBeGreaterThan(100);
    expect(clearOf(pill(), spot!, things)).toEqual([]);
  });

  test('a pill that is clear stays exactly where it is', () => {
    expect(clearLabels([pill()], [node(100, 75, 5, 10), node(100, 125, 5, 10)])).toEqual([null]);
  });

  test('a spot found within `near` and nearer its own line stands as before', () => {
    // Nodes 10 nearer the line: straight across is clear at 24, within `near`.
    const things = [label(100, 100, 30, 9), node(100, 66, 5, 3), node(100, 134, 5, 3)];
    const [spot] = clearLabels([pill()], things);
    const [plain] = clearLabels([pill({ near: undefined })], things);
    expect(spot).toEqual(plain);
    expect(Math.abs(spot!.across)).toBeLessThanOrEqual(NEAR);
  });
});

describe('with no clear spot within `near`: the spot there in its way least, if it covers no node and no label', () => {
  // Other links' lines crossing its link at 75 and 125, from 70 to 130: every
  // spot within `near` along its far stretch has one through its end.
  const crossing = () => [
    ...lineObstacles(
      [
        { x: 75, y: 70 },
        { x: 75, y: 130 },
      ],
      2,
      3
    ),
    ...lineObstacles(
      [
        { x: 125, y: 70 },
        { x: 125, y: 130 },
      ],
      2,
      4
    ),
  ];

  test('crossed by other links’ lines near its own: taken over a clear spot further off', () => {
    const things = [label(100, 100, 30, 9), ...crossing()];
    const [spot] = clearLabels([pill()], things);
    expect(spot).not.toBeNull();
    expect(fromLine(spot!, 100)).toBeLessThanOrEqual(NEAR);
    // It covers no node and no label.
    expect(clearOf(pill(), spot!, things).filter((k) => k === 'node' || k === 'label')).toEqual([]);
    // Guard: without `near` it is clear of the lines too, further off.
    const [plain] = clearLabels([pill({ near: undefined })], things);
    expect(Math.abs(plain!.across)).toBeGreaterThan(NEAR + 9);
    expect(clearOf(pill(), plain!, things)).toEqual([]);
  });

  test('one that would cover a node or a label is not taken: the clear spot further off is', () => {
    // A node and a label over each spot within `near` on either side.
    const things = [label(100, 100, 30, 9), ...crossing(), node(100, 78, 40, 4), label(100, 122, 40, 4, 5)];
    const [spot] = clearLabels([pill()], things);
    const [plain] = clearLabels([pill({ near: undefined })], things);
    expect(spot).toEqual(plain);
    expect(Math.abs(spot!.across)).toBeGreaterThan(NEAR);
  });
});

test('a pass remembers `near`: the same label with another `near` is looked for again', () => {
  const things = pushed();
  const memo = clearMemo();
  const [before] = clearLabels([pill({ near: undefined })], things, null, undefined, memo);
  expect(Math.abs(before!.across)).toBeCloseTo(45, 2);
  const [now] = clearLabels([pill()], things, null, undefined, memo);
  expect(fromLine(now!, 100)).toBeLessThanOrEqual(NEAR);
});

test('withinNear: the stretches across within `near` of the line', () => {
  expect(withinNear([[-60, 60]], 28)).toEqual([[-28, 28]]);
  expect(withinNear([[10, 40]], 28)).toEqual([[10, 28]]);
  expect(withinNear([[30, 40]], 28)).toEqual([]);
});
