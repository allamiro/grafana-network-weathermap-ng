// The Minimum Label Size growth pass (#545), on its own: shapes, the search
// along a link, and growLabels' rule that a label grows only as far as it
// adds no overlap and no clip.
import {
  boxIndex,
  boxShape,
  EVEN_SPREAD,
  growLabels,
  GrowItem,
  nearestClearAlong,
  Shape,
  shapeInside,
  shapesOverlap,
} from './labelGrowth';
import type { Box } from './utils';

const level = (cx: number, cy: number, hw: number, hh: number): Shape => ({ cx, cy, hw, hh, ux: 1, uy: 0 });

describe('shapesOverlap', () => {
  test('level rectangles overlap when their boxes do; touching is not overlapping', () => {
    expect(shapesOverlap(level(0, 0, 10, 5), level(15, 0, 10, 5))).toBe(true);
    expect(shapesOverlap(level(0, 0, 10, 5), level(20, 0, 10, 5))).toBe(false);
    expect(shapesOverlap(level(0, 0, 10, 5), level(0, 10, 10, 5))).toBe(false);
  });

  test('a gap is kept between them', () => {
    expect(shapesOverlap(level(0, 0, 10, 5), level(21, 0, 10, 5), 2)).toBe(true);
    expect(shapesOverlap(level(0, 0, 10, 5), level(22, 0, 10, 5), 2)).toBe(false);
  });

  test('a turned rectangle is tested on its own axes, not its bounding box', () => {
    const s = Math.SQRT1_2;
    // A long thin label at 45 degrees, and a box by its corner: their
    // bounding boxes meet, the shapes do not.
    const turned: Shape = { cx: 0, cy: 0, hw: 20, hh: 2, ux: s, uy: s };
    expect(shapesOverlap(turned, level(14, -14, 3, 3))).toBe(false);
    expect(shapesOverlap(turned, level(10, 10, 3, 3))).toBe(true);
  });

  test('shapeInside', () => {
    const region = { x1: 0, y1: 0, x2: 100, y2: 100 };
    expect(shapeInside(level(50, 50, 50, 50), region)).toBe(true);
    expect(shapeInside(level(50, 50, 51, 10), region)).toBe(false);
  });
});

describe('nearestClearAlong', () => {
  const path = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ];
  test('the spot itself when nothing is in the way', () => {
    expect(nearestClearAlong(path, 30, 0, 50, 5, 5, [], 0)).toBe(30);
  });
  test('the nearer end of what is in the way, either side', () => {
    // A box from 25 to 35: a label 10 wide is clear at or before 20, or at
    // or after 40; 38 is nearer 40.
    const box = [{ x1: 25, y1: -5, x2: 35, y2: 5 }];
    expect(nearestClearAlong(path, 38, 0, 50, 5, 5, box, 0)).toBeCloseTo(40, 2);
    expect(nearestClearAlong(path, 27, 0, 50, 5, 5, box, 0)).toBeCloseTo(20, 2);
    // With a gap of 2, 2 further.
    expect(nearestClearAlong(path, 38, 0, 50, 5, 5, box, 2)).toBeCloseTo(42, 2);
  });
  test('only within its range; none when the range is full', () => {
    const box = [{ x1: 25, y1: -5, x2: 35, y2: 5 }];
    expect(nearestClearAlong(path, 30, 22, 38, 5, 5, box, 0)).toBeNull();
    expect(nearestClearAlong(path, 30, 0, 38, 5, 5, box, 0)).toBeCloseTo(20, 2);
  });
  test('a box beside the path, clear of the label, is not in the way', () => {
    expect(nearestClearAlong(path, 30, 0, 50, 5, 5, [{ x1: 25, y1: 6, x2: 35, y2: 20 }], 0)).toBe(30);
  });
});

// A label item: a level box of half-width `hw * size` round (x, y), placed
// where `at` says for each size.
const item = (
  x: number,
  y: number,
  own: number,
  max: number,
  at: (size: number) => [number, number] = () => [x, y]
): GrowItem<null> => {
  const shape = (size: number) => {
    const [cx, cy] = at(size);
    return level(cx, cy, size, size / 2);
  };
  return {
    own,
    max,
    start: { shapes: [level(x, y, own, own / 2)], spot: null },
    place: (s) => ({ shapes: [shape(s)], spot: null }),
  };
};

describe('growLabels', () => {
  test('with room, every label reaches its floor', () => {
    const { sizes } = growLabels([item(0, 0, 10, 20), item(100, 0, 10, 20)], [], null, 0);
    expect(sizes).toEqual([20, 20]);
  });

  test('a label never grows into another: it takes the largest size that fits', () => {
    // 50 apart: together they may be 50 wide, less the gap of 2.
    const { sizes } = growLabels([item(0, 0, 10, 40), item(50, 0, 10, 40)], [], null, 2);
    expect(sizes[0] + sizes[1]).toBeLessThanOrEqual(48);
    // One more step of either would not fit.
    expect(sizes[0] + sizes[1] + 0.25).toBeGreaterThan(48);
  });

  test('a label with no room stays at its own size', () => {
    // Already touching: neither can grow at all.
    const { sizes } = growLabels([item(0, 0, 10, 20), item(20, 0, 10, 20)], [], null, 0);
    expect(sizes).toEqual([10, 10]);
  });

  test('nothing grows over a fixed shape (a ✕ badge)', () => {
    // A badge from 17 to 27: the label, round 0, may be 17 either side.
    const { sizes } = growLabels([item(0, 0, 10, 20)], [level(22, 0, 5, 5)], null, 0);
    expect(sizes).toEqual([17]);
  });

  test('nothing grows past the region, and a label outside it at its own size stays as it is', () => {
    const region = { x1: -15, y1: -100, x2: 1000, y2: 100 };
    const { sizes } = growLabels([item(0, 0, 10, 20), item(500, 0, 10, 20), item(990, 0, 12, 20)], [], region, 0);
    expect(sizes).toEqual([15, 20, 12]);
  });

  test('a label it carries moves out of its way, and both are drawn', () => {
    // The node at 0 grows into the label at 25; the label moves on to 60.
    const node = item(0, 0, 10, 20);
    const label = item(25, 0, 10, 10, () => [60, 0]);
    node.carries = [1];
    const { sizes } = growLabels([node, label], [], null, 0);
    expect(sizes).toEqual([20, 10]);
  });

  // The node jumps to (500, 0) when it grows: the first label there moves
  // away, to (900, 0), and pushes the second, which moves onto the node's
  // new spot. Neither label is near where the node was: only checking the
  // moved items against each other finds it.
  test('labels moved together are checked against each other too', () => {
    const node = item(0, 0, 10, 20, (s) => (s > 10 ? [500, 0] : [0, 0]));
    const first = item(500, 0, 10, 10, () => [900, 0]);
    const second = item(900, 0, 10, 10, () => [505, 0]);
    node.carries = [1, 2];
    const { sizes, spots } = growLabels([node, first, second], [], null, 0);
    expect(spots).toHaveLength(3);
    expect(sizes[0]).toBe(10);
  });

  test('the same input always gives the same sizes', () => {
    const make = () => [item(0, 0, 10, 40), item(50, 0, 10, 40), item(25, 30, 7, 30)];
    expect(growLabels(make(), [], null, 1).sizes).toEqual(growLabels(make(), [], null, 1).sizes);
  });

  test('boxShape', () => {
    expect(boxShape({ x1: 0, y1: 10, x2: 20, y2: 30 })).toEqual(level(10, 20, 10, 10));
  });
});

describe('labels of a kind are evened out (EVEN_SPREAD)', () => {
  // On a line: x, own and floor sizes, and a kind.
  const at = (x: number, own: number, max: number, kind: string): GrowItem<null> => ({
    ...item(x, 0, own, max),
    kind,
  });

  test('a label with room grows no more than 1.25 times the smallest of its kind that grew', () => {
    expect(EVEN_SPREAD).toBe(1.25);
    // The right label has a badge 12 to its right; the left one has room.
    const { sizes } = growLabels([at(0, 10, 40, 'v'), at(100, 10, 40, 'v')], [level(124, 0, 1, 1)], null, 0);
    expect(sizes).toEqual([28.75, 23]);
  });

  test('labels of another kind are not held back', () => {
    const { sizes } = growLabels([at(0, 10, 40, 'n'), at(100, 10, 40, 'v')], [level(124, 0, 1, 1)], null, 0);
    expect(sizes).toEqual([40, 23]);
  });

  test('a label with no room at all does not hold the others back', () => {
    const { sizes } = growLabels([at(0, 10, 40, 'v'), at(100, 10, 40, 'v')], [level(111, 0, 1, 1)], null, 0);
    expect(sizes).toEqual([40, 10]);
  });

  // Capped, the left label leaves the middle one (another kind) more room,
  // which then takes room from the right one, now smaller than before: the
  // cap comes down again.
  test('a cap that leaves another label smaller than before is lowered again', () => {
    const { sizes } = growLabels(
      [at(0, 10, 40, 'v'), at(24, 5, 20, 'n'), at(54, 10, 40, 'v')],
      [level(78, 0, 1, 3)],
      null,
      0
    );
    expect(Math.max(sizes[0], sizes[2]) / Math.min(sizes[0], sizes[2])).toBeLessThanOrEqual(1.25);
    expect(sizes).toEqual([17, 7, 21.25]);
  });

  test('on a map with room every label still reaches its floor', () => {
    const { sizes } = growLabels([at(0, 10, 20, 'v'), at(100, 7, 20, 'v'), at(200, 10, 20, 'n')], [], null, 0);
    expect(sizes).toEqual([20, 20, 20]);
  });
});

describe('boxIndex finds every box a query can meet, in list order (#722)', () => {
  // A row of 10 x 10 boxes, 20 apart, and a few awkward ones.
  const row = Array.from({ length: 50 }, (_, k) => ({ x1: 20 * k, y1: 0, x2: 20 * k + 10, y2: 10 }));
  const meets = (a: Box, b: Box) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
  const brute = (boxes: Box[], q: Box) => boxes.flatMap((b, k) => (meets(b, q) ? [k] : []));

  test('every box that meets or touches the query, and few that do not', () => {
    const index = boxIndex(row);
    for (const q of [
      { x1: 15, y1: 2, x2: 45, y2: 8 },
      { x1: 10, y1: 10, x2: 20, y2: 20 }, // touches boxes 0 and 1 at a corner
      { x1: -100, y1: -100, x2: -50, y2: -50 },
      { x1: 0, y1: 0, x2: 990, y2: 10 },
    ]) {
      const found = index.near(q);
      expect(found).toEqual([...found].sort((a, b) => a - b));
      expect(found).toEqual(expect.arrayContaining(brute(row, q)));
      expect(found.length).toBeLessThanOrEqual(brute(row, q).length + 4);
    }
  });

  test('a box with an edge that is not a number, or a vast one, is in every answer', () => {
    const boxes = [...row, { x1: NaN, y1: 0, x2: 10, y2: 10 }, { x1: -1e9, y1: -1e9, x2: 1e9, y2: 1e9 }];
    expect(boxIndex(boxes).near({ x1: 500, y1: 500, x2: 510, y2: 510 })).toEqual([50, 51]);
  });

  test('a query that is not a number, or vast, gets every box', () => {
    const index = boxIndex(row);
    expect(index.near({ x1: NaN, y1: 0, x2: 1, y2: 1 })).toHaveLength(50);
    expect(index.near({ x1: -1e9, y1: -1e9, x2: 1e9, y2: 1e9 })).toHaveLength(50);
  });

  test('a box in several buckets is listed once', () => {
    const boxes = [{ x1: 0, y1: 0, x2: 100, y2: 100 }, ...row];
    const found = boxIndex(boxes, 10).near({ x1: 0, y1: 0, x2: 100, y2: 100 });
    expect(found.filter((k) => k === 0)).toHaveLength(1);
  });
  // A negative icon width typed in the editor makes an inverted box. It has no
  // bucket range, so it must still be in every answer, as in the full list.
  test('an inverted box is found by every query', () => {
    const boxes = [
      { x1: 120, y1: 80, x2: 80, y2: 120 },
      { x1: 300, y1: 300, x2: 360, y2: 360 },
    ];
    expect(boxIndex(boxes).near({ x1: 70, y1: 95, x2: 130, y2: 105 })).toContain(0);
    expect(boxIndex(boxes).near({ x1: 1000, y1: 1000, x2: 1010, y2: 1010 })).toContain(0);
  });
});
