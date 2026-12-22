// The Minimum Label Size growth pass (#545), on its own: shapes, the search
// along a link, and growLabels' rule that a label grows only as far as it
// adds no overlap and no clip.
import {
  boxIndex,
  boxShape,
  EVEN_SPREAD,
  FIRST_LEVELS,
  growLabels,
  GrowItem,
  LEVELS,
  nearestClearAlong,
  Shape,
  shapeBounds,
  shapeBoxes,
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

  test('a turned rectangle and a level one are apart when any one of their four edge directions parts them', () => {
    // 40 long and 10 across, along (0.6, 0.8). Each box is parted from it
    // on one direction only, by 2 or more: past its end, beside it, right
    // of it and below it.
    const turned: Shape = { cx: 0, cy: 0, hw: 20, hh: 5, ux: 0.6, uy: 0.8 };
    expect(shapesOverlap(turned, level(24, 22, 10, 5))).toBe(false);
    expect(shapesOverlap(turned, level(22, -7, 10, 10))).toBe(false);
    expect(shapesOverlap(turned, level(38, 13, 20, 10))).toBe(false);
    expect(shapesOverlap(turned, level(11, 26, 10, 5))).toBe(false);
    // And 4 nearer on that direction, each overlaps it.
    expect(shapesOverlap(turned, level(24 - 2.4, 22 - 3.2, 10, 5))).toBe(true);
    expect(shapesOverlap(turned, level(22 - 3.2, -7 + 2.4, 10, 10))).toBe(true);
    expect(shapesOverlap(turned, level(38 - 4, 13, 20, 10))).toBe(true);
    expect(shapesOverlap(turned, level(11, 26 - 4, 10, 5))).toBe(true);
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
  test('a spot outside its range is not taken, in the way or not: the nearest end of the range is', () => {
    expect(nearestClearAlong(path, 60, 0, 50, 5, 5, [], 0)).toBe(50);
    expect(nearestClearAlong(path, 10, 20, 50, 5, 5, [], 0)).toBe(20);
    expect(nearestClearAlong(path, 60, 0, 50, 5, 5, [{ x1: 25, y1: -5, x2: 35, y2: 5 }], 0)).toBe(50);
  });
  test('a box beside the path, clear of the label, is not in the way', () => {
    expect(nearestClearAlong(path, 30, 0, 50, 5, 5, [{ x1: 25, y1: 6, x2: 35, y2: 20 }], 0)).toBe(30);
  });
  test('on a link that runs straight down, a box beside it is not in the way, and one over it is', () => {
    const down = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
    ];
    expect(nearestClearAlong(down, 30, 0, 50, 5, 5, [{ x1: 6, y1: 25, x2: 20, y2: 35 }], 0)).toBe(30);
    expect(nearestClearAlong(down, 38, 0, 50, 5, 5, [{ x1: -5, y1: 25, x2: 5, y2: 35 }], 0)).toBeCloseTo(40, 2);
  });
  // A node's box over the start of its link, from -20 to 8: a label 10 wide
  // is clear of it from 13 on. The start of the path, at 0, is under the box:
  // it used to be taken as the end of the stretch in the way, and so as free.
  test('a box over an end of the path is in the way of that end (#722)', () => {
    const atStart = [{ x1: -20, y1: -5, x2: 8, y2: 5 }];
    expect(nearestClearAlong(path, 3, 0, 50, 5, 5, atStart, 0)).toBeCloseTo(13, 2);
    expect(nearestClearAlong(path, 0, 0, 50, 5, 5, atStart, 0)).toBeCloseTo(13, 2);
    expect(nearestClearAlong(path, 3, 0, 10, 5, 5, atStart, 0)).toBeNull();
    const atEnd = [{ x1: 92, y1: -5, x2: 120, y2: 5 }];
    expect(nearestClearAlong(path, 97, 50, 100, 5, 5, atEnd, 0)).toBeCloseTo(87, 2);
    expect(nearestClearAlong(path, 100, 50, 100, 5, 5, atEnd, 0)).toBeCloseTo(87, 2);
    expect(nearestClearAlong(path, 97, 90, 100, 5, 5, atEnd, 0)).toBeNull();
  });
  test('a box that only reaches an end of the path leaves the rest of it free', () => {
    // From 0 to 8 exactly: the label is clear from 13 on, as above.
    expect(nearestClearAlong(path, 30, 0, 50, 5, 5, [{ x1: 0, y1: -5, x2: 8, y2: 5 }], 0)).toBe(30);
    expect(nearestClearAlong(path, 3, 0, 50, 5, 5, [{ x1: 0, y1: -5, x2: 8, y2: 5 }], 0)).toBeCloseTo(13, 2);
  });
  test('a box over a corner of the path is in the way either side of the corner, and no further', () => {
    const bent = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
    ];
    const box = [{ x1: 45, y1: -5, x2: 55, y2: 5 }];
    expect(nearestClearAlong(bent, 48, 0, 100, 5, 5, box, 0)).toBeCloseTo(40, 2);
    expect(nearestClearAlong(bent, 52, 0, 100, 5, 5, box, 0)).toBeCloseTo(60, 2);
    // A path that starts with a piece of no length: its first real piece is its start.
    const doubled = [{ x: 0, y: 0 }, ...path];
    expect(nearestClearAlong(doubled, 3, 0, 50, 5, 5, [{ x1: -20, y1: -5, x2: 8, y2: 5 }], 0)).toBeCloseTo(13, 2);
  });
  test('a box over an end of a path with a corner is in the way of that end', () => {
    const bent = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ];
    // Over its start, as above; and over its end at (50, 50), from 42 down:
    // a label 10 high is clear of it up to 37 down, 87 along the path.
    expect(nearestClearAlong(bent, 0, 0, 100, 5, 5, [{ x1: -20, y1: -5, x2: 8, y2: 5 }], 0)).toBeCloseTo(13, 2);
    expect(nearestClearAlong(bent, 100, 0, 100, 5, 5, [{ x1: 45, y1: 42, x2: 55, y2: 70 }], 0)).toBeCloseTo(87, 2);
  });
  test('where one thing in the way ends and the next starts, nothing is free', () => {
    // A label 10 wide is kept out of 15 to 35 by one box and out of 35 to
    // 65 by the next: 35 itself is free of neither.
    const boxes = [
      { x1: 20, y1: -5, x2: 30, y2: 5 },
      { x1: 40, y1: -5, x2: 60, y2: 5 },
    ];
    expect(nearestClearAlong(path, 35, 0, 100, 5, 5, boxes, 0)).toBeCloseTo(15, 2);
  });
  test('what is in the way runs together whatever order it is given in', () => {
    // Out of 47 to 65, of 15 to 41 and of 35 to 55: one stretch, 15 to 65.
    const boxes = [
      { x1: 52, y1: -5, x2: 60, y2: 5 },
      { x1: 20, y1: -5, x2: 36, y2: 5 },
      { x1: 40, y1: -5, x2: 50, y2: 5 },
    ];
    expect(nearestClearAlong(path, 50, 0, 100, 5, 5, boxes, 0)).toBeCloseTo(65, 2);
    expect(nearestClearAlong(path, 30, 0, 100, 5, 5, boxes, 0)).toBeCloseTo(15, 2);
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

// Each check looks at what is near, in a grid. A shape over more of the map
// than the grid lists cell by cell (a bad saved size), or far off it, is
// listed once, as everywhere: it is still in the way of what it meets.
describe('a shape over a vast area, or far off the map, is still in the way (#722)', () => {
  test('nothing grows over a fixed shape twenty million units wide', () => {
    // From 17 on: the label, round 0, may be 17 either side.
    const { sizes } = growLabels([item(0, 0, 10, 20)], [level(1e7 + 17, 0, 1e7, 5)], null, 0);
    expect(sizes).toEqual([17]);
  });

  test('nor over a mark that wide, or an item', () => {
    const marked = { ...item(0, 0, 10, 20), clearOfMarks: true };
    expect(growLabels([marked], [], null, 0, [level(1e7 + 17, 0, 1e7, 5)]).sizes).toEqual([17]);
    const vast: GrowItem<null> = {
      own: 10,
      max: 10,
      start: { shapes: [level(1e7 + 17, 0, 1e7, 5)], spot: null },
      place: () => ({ shapes: [level(1e7 + 17, 0, 1e7, 5)], spot: null }),
    };
    expect(growLabels([item(0, 0, 10, 20), vast], [], null, 0).sizes).toEqual([17, 10]);
  });

  test('two labels a billion units off the map do not grow into each other', () => {
    // 50 apart: together they may be 50 wide.
    const { sizes } = growLabels([item(1e9, 0, 10, 40), item(1e9 + 50, 0, 10, 40)], [], null, 0);
    expect(sizes[0] + sizes[1]).toBeLessThanOrEqual(50);
    expect(sizes[0] + sizes[1] + 0.25).toBeGreaterThan(50);
  });
});

describe('shapeBoxes covers a turned shape closely (#722)', () => {
  test('a level shape, and one turned a quarter, is its own box', () => {
    expect(shapeBoxes(level(10, 20, 30, 5))).toEqual([{ x1: -20, y1: 15, x2: 40, y2: 25 }]);
    const upright: Shape = { cx: 10, cy: 20, hw: 30, hh: 5, ux: 0, uy: 1 };
    expect(shapeBoxes(upright)).toEqual([shapeBounds(upright)]);
  });

  test('a long turned shape is covered by boxes along it, not by the one box around it', () => {
    const s = Math.SQRT1_2;
    const turned: Shape = { cx: 0, cy: 0, hw: 40, hh: 4, ux: s, uy: s };
    const boxes = shapeBoxes(turned);
    expect(boxes).toHaveLength(10);
    // Every corner of the shape is in one of them, and so is its centre line.
    const inABox = (x: number, y: number) =>
      boxes.some((b) => x >= b.x1 - 1e-9 && x <= b.x2 + 1e-9 && y >= b.y1 - 1e-9 && y <= b.y2 + 1e-9);
    for (const along of [-40, -20, -3, 0, 7, 25, 40]) {
      for (const across of [-4, 0, 4]) {
        expect(inABox(along * s - across * s, along * s + across * s)).toBe(true);
      }
    }
    // A point by its corner, inside the box around it and well off the
    // shape, is in none.
    expect(inABox(20, -20)).toBe(false);
    expect(inABox(-10, 10)).toBe(false);
    // Together they stay within the box around the shape.
    const all = shapeBounds(turned);
    for (const b of boxes) {
      expect(b.x1).toBeGreaterThanOrEqual(all.x1 - 1e-9);
      expect(b.x2).toBeLessThanOrEqual(all.x2 + 1e-9);
      expect(b.y1).toBeGreaterThanOrEqual(all.y1 - 1e-9);
      expect(b.y2).toBeLessThanOrEqual(all.y2 + 1e-9);
    }
  });

  // A line with no width: a colour split, or another link's line, which a
  // label keeps from by less than it is wide on a map drawn small (#722).
  // In one box it took in all the map round it: a parallel line 100 units
  // off, and the label on it, were inside.
  test('a turned line with no width is covered along it, as one a unit wide', () => {
    const s = Math.SQRT1_2;
    const line: Shape = { cx: 0, cy: 0, hw: 100, hh: 0, ux: s, uy: s };
    const boxes = shapeBoxes(line);
    expect(boxes).toHaveLength(64);
    const inABox = (x: number, y: number) =>
      boxes.some((b) => x >= b.x1 - 1e-9 && x <= b.x2 + 1e-9 && y >= b.y1 - 1e-9 && y <= b.y2 + 1e-9);
    for (const along of [-100, -37, 0, 52, 100]) {
      expect(inABox(along * s, along * s)).toBe(true);
    }
    // 100 units off it, within the box around it: in none.
    expect(inABox(50 * s + 100 * s, 50 * s - 100 * s)).toBe(false);
    expect(inABox(-20 * s - 100 * s, -20 * s + 100 * s)).toBe(false);
    // A short one in pieces a unit long, and a point, one box.
    expect(shapeBoxes({ ...line, hw: 5 })).toHaveLength(5);
    expect(shapeBoxes({ ...line, hw: 0 })).toEqual([shapeBounds({ ...line, hw: 0 })]);
  });
});

describe('marks: arrowheads and colour splits (#722)', () => {
  // A mark from 17 to 27, as the ✕ badge above.
  const mark = level(22, 0, 5, 5);

  test('an item that keeps clear of marks grows as far as the mark, less the gap', () => {
    const label = { ...item(0, 0, 10, 20), clearOfMarks: true };
    expect(growLabels([label], [], null, 0, [mark]).sizes).toEqual([17]);
    expect(growLabels([label], [], null, 1, [mark]).sizes).toEqual([16]);
  });

  test('an item that does not (a node) grows over it', () => {
    expect(growLabels([item(0, 0, 10, 20)], [], null, 0, [mark]).sizes).toEqual([20]);
  });

  test('a fixed shape and a mark together: each is told from the other', () => {
    // The badge is in every item's way, the mark only in the label's.
    const badge = level(-24, 0, 5, 5);
    const node = item(0, 0, 10, 20);
    const label = { ...item(0, 100, 10, 20), clearOfMarks: true };
    const { sizes } = growLabels([node, label], [badge], null, 0, [level(22, 100, 5, 5)]);
    expect(sizes).toEqual([19, 17]);
  });

  test('an item over a mark at its own size stays as it is', () => {
    const label = { ...item(0, 0, 10, 20), clearOfMarks: true };
    expect(growLabels([label], [], null, 0, [level(8, 0, 5, 5)]).sizes).toEqual([10]);
  });

  test('place is told of the marks only when the item keeps clear of them', () => {
    const seen: number[] = [];
    const looking = (clearOfMarks: boolean): GrowItem<null> => ({
      ...item(0, 0, 10, 12),
      clearOfMarks,
      place: (s, around) => {
        seen.push(around({ x1: -100, y1: -100, x2: 100, y2: 100 }).length);
        return { shapes: [level(0, 0, s, s / 2)], spot: null };
      },
    });
    growLabels([looking(true)], [], null, 0, [level(60, 0, 5, 5)]);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([1]));
    seen.length = 0;
    growLabels([looking(false)], [], null, 0, [level(60, 0, 5, 5)]);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([0]));
  });
});

describe("around: what is in an item's way as it is placed (#722)", () => {
  test('with a filter, only the shapes of the items it accepts; fixed shapes and marks are item -1', () => {
    const seen: Array<{ all: number; items: number; rest: number; second: number }> = [];
    const everywhere = { x1: -1000, y1: -1000, x2: 1000, y2: 1000 };
    const looking: GrowItem<null> = {
      ...item(0, 0, 10, 10.25),
      clearOfMarks: true,
      place: (s, around) => {
        seen.push({
          all: around(everywhere).length,
          items: around(everywhere, (i) => i >= 0).length,
          rest: around(everywhere, (i) => i === -1).length,
          second: around(everywhere, (i) => i === 2).length,
        });
        return { shapes: [level(0, 0, s, s / 2)], spot: null };
      },
    };
    growLabels([looking, item(200, 0, 10, 10), item(400, 0, 10, 10)], [level(0, 200, 5, 5)], null, 0, [
      level(0, 400, 5, 5),
      level(0, 600, 5, 5),
    ]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toEqual({ all: 5, items: 2, rest: 3, second: 1 });
  });
});

describe('around: what has moved in the same step, and a box of any size (#722)', () => {
  // A node between two labels it carries. As it grows the first moves far
  // off, to where nothing was; the second would move there too, and asks
  // what is there now.
  test('an item placed again is told of the ones placed before it in the step, where they now are', () => {
    const far = level(500, 0, 5, 2.5);
    const first: GrowItem<null> = { ...item(15, 0, 5, 5), place: () => ({ shapes: [far], spot: null }) };
    const second: GrowItem<null> = {
      ...item(-15, 0, 5, 5),
      place: (_size, around) => ({
        shapes: [around({ x1: 480, y1: -10, x2: 520, y2: 10 }).length > 0 ? level(-200, 0, 5, 2.5) : far],
        spot: null,
      }),
    };
    const node = { ...item(0, 0, 10, 20), carries: [1, 2] };
    expect(growLabels([node, first, second], [], null, 0).sizes).toEqual([20, 5, 5]);
  });

  test('asked about a box with no end, it gives everything in the way', () => {
    const seen: number[] = [];
    const all = { x1: -Infinity, y1: -Infinity, x2: Infinity, y2: Infinity };
    const looking: GrowItem<null> = {
      ...item(0, 0, 10, 12),
      clearOfMarks: true,
      place: (s, around) => {
        seen.push(around(all).length);
        return { shapes: [level(0, 0, s, s / 2)], spot: null };
      },
    };
    growLabels([looking, item(300, 0, 10, 10), item(-4000, 900, 10, 10)], [level(0, 700, 5, 5)], null, 0, [
      level(90, -60, 5, 5),
    ]);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([4]));
  });
});

describe('an item says which marks it keeps clear of (#722)', () => {
  // Two marks: one from 17 to 27 on the right, one from -24 to -14 on the left.
  const marks = [level(22, 0, 5, 5), level(-19, 0, 5, 5)];

  test('of the marks it names, by their place in the list, and of no other', () => {
    const asked: number[] = [];
    const only = (mark: number): GrowItem<null> => ({
      ...item(0, 0, 10, 20),
      clearOfMarks: (m, moving) => {
        asked.push(m);
        expect(moving).toBe(false);
        return m === mark;
      },
    });
    // The right one alone: 17 either side. The left one alone: 14.
    expect(growLabels([only(0)], [], null, 0, marks).sizes).toEqual([17]);
    expect(growLabels([only(1)], [], null, 0, marks).sizes).toEqual([14]);
    expect(growLabels([only(7)], [], null, 0, marks).sizes).toEqual([20]);
    expect(new Set(asked)).toEqual(new Set([0, 1]));
  });

  test('a fixed shape is in its way whatever it says of the marks', () => {
    const none: GrowItem<null> = { ...item(0, 0, 10, 20), clearOfMarks: () => false };
    expect(growLabels([none], [level(22, 0, 5, 5)], null, 0, marks).sizes).toEqual([17]);
  });

  test('place is told of the marks it keeps clear of, and with a filter which of the rest are in its way', () => {
    const everywhere = { x1: -1000, y1: -1000, x2: 1000, y2: 1000 };
    const seen: Array<{ inWay: number; all: number; marked: boolean[] }> = [];
    const looking: GrowItem<null> = {
      ...item(0, 0, 10, 10.25),
      clearOfMarks: (m) => m === 1,
      place: (s, around) => {
        const marked: boolean[] = [];
        seen.push({
          inWay: around(everywhere).length,
          all: around(everywhere, (i, inWay) => {
            if (i === -1) {
              marked.push(inWay());
            }
            return true;
          }).length,
          marked,
        });
        return { shapes: [level(0, 0, s, s / 2)], spot: null };
      },
    };
    growLabels([looking, item(200, 0, 10, 10)], [], null, 0, [level(0, 400, 5, 5), level(0, 600, 5, 5)]);
    expect(seen.length).toBeGreaterThan(0);
    // The other item and the second mark are in its way; the first mark is not.
    expect(seen[0].inWay).toBe(2);
    expect(seen[0].all).toBe(3);
    expect(seen[0].marked.sort()).toEqual([false, true]);
  });

  test('a long mark turned off the level is in the way all along it, and nowhere beside it', () => {
    // A line from (0, 0) to (3000, 3000), 4 wide: longer than the grid is
    // looked through cell by cell.
    const s = Math.SQRT1_2;
    const line: Shape = { cx: 1500, cy: 1500, hw: 1500 * Math.SQRT2, hh: 2, ux: s, uy: s };
    const clear = (x: number, y: number): GrowItem<null> => ({ ...item(x, y, 10, 40), clearOfMarks: true });
    // By its far end, 30 below the line: no room for 40.
    const [near] = growLabels([clear(2800, 2800 + 30 * Math.SQRT2)], [], null, 0, [line]).sizes;
    expect(near).toBeGreaterThan(10);
    expect(near).toBeLessThan(40);
    // In the corner of the box around it, far from the line itself: all of it.
    expect(growLabels([clear(2800, 200)], [], null, 0, [line]).sizes).toEqual([40]);
    // And an item that does not keep clear of it grows over it.
    expect(growLabels([item(2800, 2800, 10, 40)], [], null, 0, [line]).sizes).toEqual([40]);
  });

  test('a long mark turned off the level is looked up piece by piece, not as the one box around it', () => {
    // The same line. An item in the corner of the box around it is shown
    // none of it; one by the line is shown the pieces by it, not all of it.
    const s = Math.SQRT1_2;
    const line: Shape = { cx: 1500, cy: 1500, hw: 1500 * Math.SQRT2, hh: 2, ux: s, uy: s };
    const shown = (x: number, y: number) => {
      const seen: number[] = [];
      const it = item(x, y, 10, 20);
      const looking: GrowItem<null> = {
        ...it,
        clearOfMarks: true,
        place: (size, around) => {
          seen.push(around({ x1: x - 100, y1: y - 100, x2: x + 100, y2: y + 100 }).length);
          return it.place(size, around, false);
        },
      };
      growLabels([looking], [], null, 0, [line]);
      expect(seen.length).toBeGreaterThan(0);
      return Math.max(...seen);
    };
    expect(shown(2800, 200)).toBe(0);
    const by = shown(2800, 2800 + 60);
    expect(by).toBeGreaterThan(0);
    // The whole line is 4,243 long; the pieces within 100 of the item are a few.
    expect(by).toBeLessThan(40);
  });
});

describe('an item is told the size it is tried at, and nodes grow first (#722)', () => {
  // A node at 0 that carries a label at 25. Pushed by the node, the label
  // moves on to 55 at its own size; grown, it is drawn at 25, or at 55 too
  // where `grownMoves`.
  const pair = (
    first: boolean,
    grownMoves: boolean,
    clearOfMarks?: GrowItem<null>['clearOfMarks']
  ): Array<GrowItem<null>> => [
    { ...item(0, 0, 10, 25), carries: [1], first },
    {
      ...item(25, 0, 10, 20),
      clearOfMarks,
      place: (s, around) => {
        for (const x of s > 10 && !grownMoves ? [25] : [25, 55]) {
          const shape = level(x, 0, s, s / 2);
          if (around(shapeBounds(shape)).length === 0) {
            return { shapes: [shape], spot: null };
          }
        }
        return null;
      },
    },
  ];

  // A mark from 50 to 60, where the node moves the label: in its way only
  // when it is grown. Moved there at its own size, it does not grow on.
  test('a mark in its way only when grown: it is moved over it, and does not grow there', () => {
    const asked = new Set<number>();
    const grown = (_mark: number, _moving: boolean, size: number) => {
      asked.add(size);
      return size > 10;
    };
    const mark = [level(55, 0, 5, 5)];
    expect(growLabels(pair(true, true, grown), [], null, 0, mark).sizes).toEqual([25, 10]);
    expect(asked.has(10)).toBe(true);
    expect(Math.max(...asked)).toBeGreaterThan(10);
    // The guard: with the mark out of its way, it grows there.
    const free = pair(true, true, () => false);
    expect(growLabels(free, [], null, 0, mark).sizes).toEqual([25, 20]);
  });

  // Grown, the label cannot move. Growing with the rest, it grows first by
  // the node and holds it back; a node that grows first takes FIRST_LEVELS
  // of its steps while the label is at its own size, and moves it.
  test('a node that grows first is not held back by a label that grew where it cannot move', () => {
    expect(growLabels(pair(false, false), [], null, 0).sizes).toEqual([13.75, 11.25]);
    expect(growLabels(pair(true, false), [], null, 0).sizes).toEqual([25, 10]);
    expect(FIRST_LEVELS).toBe(LEVELS / 2);
  });
});

describe('an item with nowhere it may be drawn at a size (#722)', () => {
  // It may be drawn up to 14, whatever room there is.
  const upTo14 = (x: number): GrowItem<null> => {
    const it = item(x, 0, 10, 20);
    return { ...it, place: (s, around, alone) => (s > 14 ? null : it.place(s, around, alone)) };
  };

  test('it grows as far as it may be drawn', () => {
    expect(growLabels([upTo14(0)], [], null, 0).sizes).toEqual([14]);
  });

  test('an item that carries it does not grow into it where it cannot make way', () => {
    // The node at 0 grows into the label from 15 to 35, which has nowhere to go.
    const node = { ...item(0, 0, 10, 20), carries: [1] };
    const stuck: GrowItem<null> = { ...item(25, 0, 10, 10), place: () => null };
    expect(growLabels([node, stuck], [], null, 0).sizes).toEqual([15, 10]);
    // With somewhere to go, the node grows.
    const moves = item(25, 0, 10, 10, () => [60, 0]);
    expect(growLabels([{ ...item(0, 0, 10, 20), carries: [1] }, moves], [], null, 0).sizes).toEqual([20, 10]);
  });

  test('one of a group: the group grows to there as one, and the other on alone, until that is 0.85 of it', () => {
    const { sizes } = growLabels(
      [
        { ...upTo14(0), group: 'a' },
        { ...item(200, 0, 10, 20), group: 'a' },
      ],
      [],
      null,
      0
    );
    expect(sizes).toEqual([14, 16.25]);
  });
});

describe("a mark that moves: a one-way link's arrowhead, carried by its node (#722)", () => {
  // A node round 0 and the arrowhead it carries, 4 wide, drawn at the left
  // edge of the node's box: it reads the node's box as it is placed.
  const everywhere = { x1: -1000, y1: -1000, x2: 1000, y2: 1000 };
  const arrowBy = (node: number, moves = true): GrowItem<null> => ({
    own: 0,
    max: 0,
    mark: true,
    start: { shapes: [level(-12, 0, 2, 2)], spot: null },
    place: (_size, around) => {
      const [box] = around(everywhere, (i) => i === node);
      return { shapes: [moves ? level(box.cx - box.hw - 2, 0, 2, 2) : level(-12, 0, 2, 2)], spot: null };
    },
  });
  const nodeWith = (...carries: number[]) => ({ ...item(0, 0, 10, 30), carries });

  test('its node grows only as far as it stays clear of a label that keeps clear of marks', () => {
    // A label from -50 to -30. The node alone has room for 30; at 26 its
    // arrowhead, from -30 to -26, has moved up to the label.
    const label = { ...item(-40, 0, 10, 10), clearOfMarks: true };
    expect(growLabels([nodeWith(1), arrowBy(0), label], [], null, 0).sizes).toEqual([26, 0, 10]);
    expect(growLabels([nodeWith(1), arrowBy(0), label], [], null, 1).sizes).toEqual([25, 0, 10]);
    expect(growLabels([nodeWith(), label], [], null, 0).sizes).toEqual([30, 10]);
  });

  test('a label that does not keep clear of marks is not in its way, nor it in the label’s', () => {
    const label = item(-40, 0, 10, 10);
    expect(growLabels([nodeWith(1), arrowBy(0), label], [], null, 0).sizes).toEqual([30, 0, 10]);
    // And a label grows over it, as far as the node at -10.
    const grows = item(-25, 0, 5, 30);
    expect(growLabels([item(0, 0, 10, 10), arrowBy(0, false), grows], [], null, 0).sizes).toEqual([10, 0, 15]);
  });

  test('a label that keeps clear of marks grows as far as it', () => {
    // The arrowhead is from -14 to -10: a label round -25 has room for 11.
    const label = { ...item(-25, 0, 5, 30), clearOfMarks: true };
    expect(growLabels([item(0, 0, 10, 10), arrowBy(0, false), label], [], null, 0).sizes).toEqual([10, 0, 11]);
  });

  test('a label that says which marks it keeps clear of is asked about it by its place in the list', () => {
    // The arrowhead is item 1. A label that keeps clear of it grows to 11, as above; one that does not, to 15.
    const asked: Array<[number, boolean]> = [];
    const says = (clear: boolean): GrowItem<null> => ({
      ...item(-25, 0, 5, 30),
      clearOfMarks: (m, moving) => {
        asked.push([m, moving]);
        return clear;
      },
    });
    expect(growLabels([item(0, 0, 10, 10), arrowBy(0, false), says(true)], [], null, 0).sizes).toEqual([10, 0, 11]);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every(([m, moving]) => m === 1 && moving)).toBe(true);
    expect(growLabels([item(0, 0, 10, 10), arrowBy(0, false), says(false)], [], null, 0).sizes).toEqual([10, 0, 15]);
    // And the node that carries it grows as far as it stays clear of that label only.
    const by = (clear: boolean): GrowItem<null> => ({ ...item(-40, 0, 10, 10), clearOfMarks: () => clear });
    expect(growLabels([nodeWith(1), arrowBy(0), by(true)], [], null, 0).sizes).toEqual([26, 0, 10]);
    expect(growLabels([nodeWith(1), arrowBy(0), by(false)], [], null, 0).sizes).toEqual([30, 0, 10]);
  });

  test('its node is not in its way: the node grows over it where it stays', () => {
    expect(growLabels([nodeWith(1), arrowBy(0, false)], [], null, 0).sizes).toEqual([30, 0]);
  });

  test('carried and placed where it is, it has not moved: a label it is by as laid out does not stop its node', () => {
    // The arrowhead, from -14 to -10, touches a label from -30 to -14 at
    // its own size, and stays there as the node grows up to the label.
    const label = { ...item(-22, 0, 8, 8), clearOfMarks: true };
    expect(growLabels([nodeWith(1), arrowBy(0, false), label], [], null, 1).sizes).toEqual([13, 0, 8]);
  });

  test('it is not held to the region', () => {
    const region = { x1: -31, y1: -100, x2: 100, y2: 100 };
    // The node may be 30; its arrowhead is then from -34 to -30, outside.
    expect(growLabels([nodeWith(1), arrowBy(0)], [], region, 0).sizes).toEqual([30, 0]);
  });
});

describe('a group grows together, to one size while all of it has room (#722)', () => {
  const grouped = (x: number, max: number, group = 'a'): GrowItem<null> => ({ ...item(x, 0, 10, max), group });

  test('with room, all of it reaches the floor', () => {
    const { sizes } = growLabels([grouped(0, 20), grouped(100, 20)], [], null, 0);
    expect(sizes).toEqual([20, 20]);
  });

  // A badge from 14 to 24 holds the first at 14; the second has room for 20.
  // They used to be drawn at 14 both: the one with room was held to the size
  // of the one without, and on a map where one end of most links is tight,
  // next to nothing grew.
  // On alone, each is held to GROUP_SPREAD times the smallest of the others,
  // to a whole step: the smallest is no less than 0.85 of the largest.
  test('where one has less room, the others grow on alone, until it is 0.85 of them', () => {
    const badge = [level(19, 0, 5, 5)];
    expect(growLabels([grouped(0, 20), grouped(100, 20)], badge, null, 0).sizes).toEqual([14, 16.25]);
    // Whichever comes first in the list.
    expect(growLabels([grouped(100, 20), grouped(0, 20)], badge, null, 0).sizes).toEqual([16.25, 14]);
    // With a floor within that, the one with room reaches it.
    expect(growLabels([grouped(0, 16), grouped(100, 16)], badge, null, 0).sizes).toEqual([14, 16]);
    // On their own, the second reaches 20.
    const alone = growLabels([item(0, 0, 10, 20), item(100, 0, 10, 20)], badge, null, 0);
    expect(alone.sizes).toEqual([14, 20]);
  });

  test('where one has no room at all, the others still grow, until it is 0.85 of them', () => {
    const { sizes } = growLabels([grouped(0, 20), grouped(100, 20)], [level(15, 0, 5, 5)], null, 0);
    expect(sizes).toEqual([10, 11.75]);
  });

  // Steps of 3.75, over GROUP_SPREAD times the size: the one with room is
  // never a whole step ahead of the one that stops.
  test('none is ever drawn under 0.85 of another, however large the steps', () => {
    const badge = [level(18, 0, 5, 5)];
    expect(growLabels([grouped(100, 40), grouped(0, 40)], badge, null, 0).sizes).toEqual([15.25, 13]);
    expect(growLabels([grouped(0, 40), grouped(100, 40)], badge, null, 0).sizes).toEqual([13, 15.25]);
    // Three of them, the first held at 13: the other two both reach 15.25.
    expect(growLabels([grouped(0, 40), grouped(100, 40), grouped(300, 40)], badge, null, 0).sizes).toEqual([
      13, 15.25, 15.25,
    ]);
  });

  // The second of the group and a label of its own, 34 apart, the first of
  // the group held at 14. Everything grows together first: the group to 14,
  // the label to the 20 that leaves it. Growing on alone as soon as its
  // group stopped, the second took the label's room.
  test('they grow on alone when everything else has grown, into the room that is left', () => {
    const badge = [level(19, 0, 5, 5)];
    expect(growLabels([grouped(0, 20), grouped(100, 20), item(134, 0, 10, 20)], badge, null, 0).sizes).toEqual([
      14, 14, 20,
    ]);
    // Two further apart, there is room left for it.
    expect(growLabels([grouped(0, 20), grouped(100, 20), item(136, 0, 10, 20)], badge, null, 0).sizes).toEqual([
      14, 16, 20,
    ]);
  });

  // The first of a group is placed with the others out of its way, as they
  // are about to move: here where the second, which cannot move, has no
  // room. A step that fails so is tried again with each placed in turn,
  // clear of the others where they are (#722): the first moves to its other
  // spot, out of the second's way, and the group grows on together. Stopped
  // at 12.5 together, it held all three, the third with all the room it
  // needs, to 1.25 times that (EVEN_SPREAD): 15.5.
  test('a step its group has no room for one way is tried with each placed in turn', () => {
    const at = (x: number, size: number) => level(x, 0, size, size / 2);
    const moves: GrowItem<null> = {
      ...grouped(0, 20),
      kind: 'value',
      place: (size, around) => {
        const here = at(0, size);
        return { shapes: [around(shapeBounds(here)).length > 0 ? at(-100, size) : here], spot: null };
      },
    };
    const items = [moves, { ...grouped(25, 20), kind: 'value' }, { ...item(300, 0, 10, 20), kind: 'value' }];
    expect(growLabels(items, [], null, 0).sizes).toEqual([20, 20, 20]);
  });

  test('an item is told when it is placed growing on alone', () => {
    const second = grouped(100, 20);
    const placed: Array<[number, boolean]> = [];
    const told: GrowItem<null> = {
      ...second,
      place: (size, around, alone) => {
        placed.push([size, alone]);
        return second.place(size, around, alone);
      },
    };
    expect(growLabels([grouped(0, 20), told], [level(19, 0, 5, 5)], null, 0).sizes).toEqual([14, 16.25]);
    // With its group up to 14, and at the step to 15 its group has no room for; alone from there.
    // A step the group has no room for is tried once more, each of it
    // placed in turn clear of the others as they are.
    const together = placed.filter(([, alone]) => !alone).map(([size]) => size);
    expect(together.slice(0, 5)).toEqual([11.25, 12.5, 13.75, 15, 15]);
    expect(together.slice(5).every((size) => size >= 14 && size < 15)).toBe(true);
    expect(together).toContain(14);
    expect(placed.filter(([, alone]) => alone).map(([size]) => size)).toEqual([15, 16.25]);
  });

  // The second grows on alone from 14 to 16.25, and what is under it from
  // the 17.5 it may be beside a 14 to the 20.25 it may be beside a 16.25;
  // then, when nothing else grows, on to the 40 it has room for (#722).
  test('what is under one of them grows on with it', () => {
    const under = { ...item(100, 100, 10, 40), under: 1 };
    const tried: number[] = [];
    const told: GrowItem<null> = {
      ...under,
      place: (size, around, alone) => {
        tried.push(size);
        return under.place(size, around, alone);
      },
    };
    const { sizes } = growLabels([grouped(0, 20), grouped(100, 20), told], [level(19, 0, 5, 5)], null, 0);
    expect(sizes).toEqual([14, 16.25, 40]);
    const past = tried.findIndex((size) => size > 20.25);
    expect(Math.max(...tried.slice(0, past))).toBe(20.25);
  });

  // Labels of a kind are evened out by the sizes they grew to together.
  test('what one grew on alone holds no other label of its kind back', () => {
    const kind = (it: GrowItem<null>): GrowItem<null> => ({ ...it, kind: 'v' });
    // The first has no room at all: the second grows on to 11.75, and the
    // third, on a link of its own, to its floor, not to 1.25 times 11.75.
    const none = [level(15, 0, 5, 5)];
    expect(
      growLabels([kind(grouped(0, 40)), kind(grouped(100, 40)), kind(item(300, 0, 10, 40))], none, null, 0).sizes
    ).toEqual([10, 11.75, 40]);
    // The first held at 14: the third grows to 1.25 times that (EVEN_SPREAD),
    // and the second, of its group, until 14 is 0.85 of it (GROUP_SPREAD).
    const some = [level(19, 0, 5, 5)];
    expect(
      growLabels([kind(grouped(0, 40)), kind(grouped(100, 40)), kind(item(300, 0, 10, 40))], some, null, 0).sizes
    ).toEqual([14, 16.25, 17.5]);
  });

  // 24 apart, the two have room for 12 each. Growing on alone, neither
  // grows into the other.
  test('one that grows on alone keeps clear of the others of its group', () => {
    expect(growLabels([grouped(0, 80), grouped(24, 80)], [], null, 0).sizes).toEqual([12, 12]);
  });

  test('the items of a group are checked against each other as they grow', () => {
    // 50 apart: together they may be 50 wide, so 25 each, not the 40 either
    // has room for with the other at its own size.
    const { sizes } = growLabels([grouped(0, 40), grouped(50, 40)], [], null, 0);
    expect(sizes).toEqual([25, 25]);
  });

  test('it grows as far as the least floor among them', () => {
    const { sizes } = growLabels([grouped(0, 20), grouped(100, 16)], [], null, 0);
    expect(sizes).toEqual([16, 16]);
  });

  test('items of other groups, and items between them in the list, grow on their own', () => {
    const { sizes } = growLabels(
      [grouped(0, 20), item(0, 100, 10, 20), grouped(100, 20), grouped(300, 20, 'b'), grouped(400, 20, 'b')],
      [level(19, 0, 5, 5)],
      null,
      0
    );
    expect(sizes).toEqual([14, 20, 16.25, 20, 20]);
  });

  test('a group whose items have different sizes of their own is left as it is', () => {
    const { sizes } = growLabels([grouped(0, 20), { ...item(100, 0, 12, 20), group: 'a' }], [], null, 0);
    expect(sizes).toEqual([10, 12]);
  });

  test('an item of a group that carries another of it does not put it back at its old size', () => {
    // 30 apart, the two may be 15 each. The first step is to 17.5, where
    // they meet: put back at 10 as a carried label, the second would clear
    // the first, and the step would be taken with the two at 17.5 and 10.
    const first = grouped(0, 70);
    first.carries = [1];
    expect(growLabels([first, grouped(30, 70)], [], null, 0).sizes).toEqual([15, 15]);
  });

  test('an item of a group carries its own labels, not the others of the group', () => {
    // The first carries a label at 25, which moves on to 60 out of its way;
    // the second, also carried by the first, is not placed again.
    const first = grouped(0, 20);
    const second = grouped(200, 20);
    const carried = item(25, 0, 10, 10, () => [60, 0]);
    first.carries = [1, 2];
    const places = jest.spyOn(second, 'place');
    const { sizes } = growLabels([first, second, carried], [], null, 0);
    expect(sizes).toEqual([20, 20, 10]);
    // Placed once a step it grows: never again as a carried label.
    expect(places.mock.calls.every(([size]) => size > 10)).toBe(true);
  });
});

// A port label is under the value label at its end. It was held to that
// label's size, and on a map where a pill has no room between its node and
// the arrowheads, which is most short links, the port label beside it, with
// room all round, stayed as small. Held within EVEN_SPREAD of it for good,
// it stayed nearly as small, and the others of its kind were evened out to
// it: in Grafana, the layer visibility demo's port labels were drawn at 6.8
// and 8.3 px where they had room for the 8.9 px minimum (#722). It is held
// within EVEN_SPREAD of it while that may grow, and takes none of its room;
// then it grows on as far as it has room, evened out with its kind.
describe('an item under another is held within EVEN_SPREAD times its size while that grows, then grows on (#722)', () => {
  // The second is 30 below the first, with a floor of 80: its steps are
  // over twice the first's.
  test('while the other grows, it takes none of its room', () => {
    const under = { ...item(0, 30, 10, 80), under: 0 };
    expect(growLabels([item(0, 0, 10, 40), under], [], null, 0).sizes).toEqual([28.75, 31.25]);
    // Not under it, it takes room the first would grow into.
    expect(growLabels([item(0, 0, 10, 40), item(0, 30, 10, 80)], [], null, 0).sizes).toEqual([23.75, 36.25]);
  });

  test('with room, it grows past the other where that is held back: as far as it has room', () => {
    // The first is held at 14 by a badge; the second has room for 20.
    const under = { ...item(0, 100, 10, 20), under: 0 };
    expect(growLabels([item(0, 0, 10, 20), under], [level(19, 0, 5, 5)], null, 0).sizes).toEqual([14, 20]);
  });

  test('with room for both, both reach the floor', () => {
    const under = { ...item(0, 100, 10, 20), under: 0 };
    expect(growLabels([item(0, 0, 10, 20), under], [], null, 0).sizes).toEqual([20, 20]);
  });

  test('where the other did not grow at all, it still grows, as far as it has room', () => {
    const blocked = [level(15, 0, 5, 5)];
    expect(growLabels([item(0, 0, 10, 20), { ...item(0, 100, 10, 20), under: 0 }], blocked, null, 0).sizes).toEqual([
      10, 20,
    ]);
  });

  // The sizes it is tried at before it grows on past the other.
  test('held, it is held to a whole step: 1.25 times 13 is 16.25, and 1.25 times 13.5 is not a size, so 16.75', () => {
    for (const [badgeAt, other, held] of [
      [18, 13, 16.25],
      [18.5, 13.5, 16.75],
    ]) {
      const under = { ...item(0, 100, 10, 40), under: 0 };
      const tried: number[] = [];
      const told: GrowItem<null> = {
        ...under,
        place: (size, around, alone) => {
          tried.push(size);
          return under.place(size, around, alone);
        },
      };
      expect(growLabels([item(0, 0, 10, 40), told], [level(badgeAt, 0, 5, 5)], null, 0).sizes).toEqual([other, 40]);
      const past = tried.findIndex((size) => size > held);
      expect(Math.max(...tried.slice(0, past))).toBe(held);
    }
  });

  test('one larger of its own than that is not made smaller', () => {
    // A badge beside it leaves it no room: it stays at its own 13, over 1.25 times 10.
    const blocked = [level(15, 0, 5, 5), level(18, 100, 5, 5)];
    expect(growLabels([item(0, 0, 10, 20), { ...item(0, 100, 13, 20), under: 0 }], blocked, null, 0).sizes).toEqual([
      10, 13,
    ]);
  });

  test('it may stay smaller, where it has less room itself', () => {
    const under = { ...item(0, 100, 10, 20), under: 0 };
    const { sizes } = growLabels([item(0, 0, 10, 20), under], [level(19, 100, 5, 5)], null, 0);
    expect(sizes).toEqual([20, 14]);
  });

  // Two labels under two others of a kind (port labels beside two pills),
  // the first pill with no room. Held, the port label beside it stayed at
  // 12.5, and the other was evened out to 15.5 by it, with room for 20.
  test('one held small holds no other of its kind back: grown on, both reach the floor', () => {
    const port = (x: number, under: number): GrowItem<null> => ({ ...item(x, 100, 10, 20), under, kind: 'p' });
    const pills = [item(0, 0, 10, 20), item(200, 0, 10, 20)];
    const { sizes } = growLabels([...pills, port(0, 0), port(200, 1)], [level(15, 0, 5, 5)], null, 0);
    expect(sizes).toEqual([10, 20, 20, 20]);
  });

  // The same, the first port label with room for 12 only: the other grows
  // on to 1.25 times that, and no further.
  test('grown on, it is no more than 1.25 times the smallest of its kind that grew', () => {
    const port = (x: number, under: number): GrowItem<null> => ({ ...item(x, 100, 10, 20), under, kind: 'p' });
    const pills = [item(0, 0, 10, 20), item(200, 0, 10, 20)];
    const badges = [level(15, 0, 5, 5), level(17, 100, 5, 5)];
    expect(growLabels([...pills, port(0, 0), port(200, 1)], badges, null, 0).sizes).toEqual([10, 20, 12, 15]);
  });

  // The bound grown-on labels keep (#722): at each level, no larger than
  // 1.25 times the smallest of their kind that had grown when the level
  // began. Where none had, the first to grow takes a whole level, and one
  // that grows less in the same level is not caught up. Pills 5.6 with no
  // room hold their port labels (own 7) at 1.25 times that, 7, until
  // everything else has grown; then, floor 25, the first port label takes
  // a level to 9.25 and the second has room for 7.25 only: 1.28 times
  // apart. At the next level 9.25 is past 1.25 times 7.25, and neither
  // grows further. Known, not fixed (see the PR).
  test('grown on, the first of its kind to grow takes a whole level: 9.25 beside 7.25', () => {
    const port = (x: number, under: number): GrowItem<null> => ({ ...item(x, 100, 7, 25), under, kind: 'p' });
    const pills = [item(0, 0, 5.6, 25), item(200, 0, 5.6, 25)];
    const badges = [level(10.6, 0, 5, 5), level(210.6, 0, 5, 5), level(212.25, 100, 5, 5)];
    const { sizes } = growLabels([...pills, port(0, 0), port(200, 1)], badges, null, 0);
    expect(sizes).toEqual([5.6, 5.6, 9.25, 7.25]);
    expect(sizes[2] / sizes[3]).toBeGreaterThan(EVEN_SPREAD);
  });

  // Two hundred layouts from a seed: six labels in a row with one under
  // each in a row above, badges among them, and half the time all of a kind
  // each, so the rows are evened out as well. One larger than 1.25 times the
  // label it is under grew on after everything else: it is at its floor, or
  // a step larger it would overlap something, or, of a kind, it is 1.25
  // times the smallest of its kind.
  test('on layouts drawn from a seed, one more than 1.25 times the label it is under has no room for more', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const totals = { under: 0, larger: 0, past: 0, smaller: 0 };
    const spread = (size: number) => Math.floor((size * EVEN_SPREAD) / 0.25 + 1e-9) * 0.25;
    for (let n = 0; n < 200; n++) {
      const kinds = rnd() < 0.5;
      const over = Array.from({ length: 6 }, (_, k) => ({
        ...item(k * 90 + rnd() * 20, 0, 10, 30),
        ...(kinds ? { kind: 'over' } : {}),
      }));
      const below = over.map((o, k) => ({
        ...item(o.start.shapes[0].cx, 100, 10, 30),
        under: k,
        ...(kinds ? { kind: 'under' } : {}),
      }));
      const badges = Array.from({ length: 6 }, () => level(rnd() * 540, rnd() < 0.7 ? 0 : 100, 3, 3));
      const { sizes } = growLabels([...over, ...below], badges, null, 0);
      const shapeOf = (k: number, size = sizes[k]) => {
        const { cx, cy } = (k < 6 ? over[k] : below[k - 6]).start.shapes[0];
        return level(cx, cy, size, size / 2);
      };
      const smallest = Math.min(...sizes.slice(6).filter((size) => size > 10));
      below.forEach((_, k) => {
        const [value, port] = [sizes[k], sizes[6 + k]];
        totals.under++;
        totals.larger += port > value ? 1 : 0;
        totals.smaller += port < value ? 1 : 0;
        if (port > spread(value)) {
          totals.past++;
          const larger = shapeOf(6 + k, port + 0.25);
          const meets =
            badges.some((b) => shapesOverlap(larger, b)) ||
            sizes.some((_size, j) => j !== 6 + k && shapesOverlap(larger, shapeOf(j)));
          expect({ k, port, room: port === 30 || meets || (kinds && port >= spread(smallest)) }).toEqual({
            k,
            port,
            room: true,
          });
        }
      });
    }
    // The guard: many grew past the one they are under, most of those on
    // past 1.25 times it, and some had less room.
    expect(totals.under).toBe(1200);
    expect(totals.larger).toBeGreaterThan(200);
    expect(totals.past).toBeGreaterThan(400);
    expect(totals.smaller).toBeGreaterThan(20);
  });
});

// An item that grows into one it carries places that one again, out of its
// way; where that one has nowhere to go, the item did not grow. A value
// label beside its port label, which could not move and still read with
// its link, stayed at its own size where, with the option off, it sits on
// along its link past the port label (#722: the layer visibility demo's
// 286.4 Mb/s at a 1440 px window). Last of all, it grows on with that one
// left where it is, in its way (`stays`).
describe('an item held back by one it carries, which has nowhere to go, grows on past it (#722)', () => {
  // A value label at 0 and, carried, a port label at 25 that has nowhere
  // to go: at 15 they touch. With the port label in its way the value label
  // is placed on along its link, at -60.
  const port: GrowItem<null> = { ...item(25, 0, 10, 10), place: () => null };
  const value = (elsewhere: boolean): GrowItem<null> => ({
    ...item(0, 0, 10, 20),
    carries: [1],
    place: (size, _around, _alone, stays) => ({
      shapes: [level(elsewhere && stays?.has(1) ? -60 : 0, 0, size, size / 2)],
      spot: null,
    }),
  });

  test('it grows on, placed with that one where it is', () => {
    expect(growLabels([value(true), port], [], null, 0).sizes).toEqual([20, 10]);
  });

  test('with nowhere else to go, it stays as far as it had room', () => {
    expect(growLabels([value(false), port], [], null, 0).sizes).toEqual([15, 10]);
  });

  // A link's two value labels: the second carries the port label, and has
  // somewhere to go with it staying only at its floor, 20, the last step.
  // The first, held to GROUP_SPREAD times the second (17.5 beside 15),
  // grows on with it, though it comes first.
  test('the others of its group grow on with it', () => {
    const first: GrowItem<null> = { ...item(-300, 0, 10, 20), group: 'a' };
    const second: GrowItem<null> = {
      ...item(0, 0, 10, 20),
      group: 'a',
      carries: [2],
      place: (size, _around, _alone, stays) => ({
        shapes: [level(stays?.has(2) && size === 20 ? -60 : 0, 0, size, size / 2)],
        spot: null,
      }),
    };
    expect(growLabels([first, second, port], [], null, 0).sizes).toEqual([20, 20, 10]);
  });

  // A third label, far off, reaches its floor at the last step everything
  // takes; from then on the port label has somewhere to go, at 200. The
  // value label grows on only with the port label staying where it is: not
  // into room it did not have while everything grew, with the port label
  // moved where it would not have been then (a node took a value label past
  // its link's colour split that way).
  test('it does not grow on with what it carries moved, into room it did not have before', () => {
    let late = false;
    const far = item(500, 0, 10, 40);
    const marker: GrowItem<null> = {
      ...far,
      place: (size, around, alone) => {
        late = late || size === 40;
        return far.place(size, around, alone);
      },
    };
    const moves: GrowItem<null> = {
      ...port,
      place: (size) => (late ? { shapes: [level(200, 0, size, size / 2)], spot: null } : null),
    };
    expect(growLabels([value(false), moves, marker], [], null, 0).sizes).toEqual([15, 10, 40]);
  });

  // The value label is held at 15 while everything grows, and the third,
  // of its kind and with room, is evened out to 1.25 times that, 18.75. It
  // grows on to that too, last, and holds no other label back: not to 1.25
  // times 15 again.
  test('what it grows on to, last, holds no other label back', () => {
    const kind = (it: GrowItem<null>): GrowItem<null> => ({ ...it, kind: 'v' });
    const { sizes } = growLabels([kind(value(true)), port, kind(item(300, 0, 10, 40))], [], null, 0);
    expect(sizes).toEqual([18.75, 10, 18.75]);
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

  // Boxes that move while the lookup is used (#722): `add` lists a box where
  // it has moved to, and it is still found where it was.
  test('a box that has moved is found where it is now, and where it was', () => {
    const index = boxIndex(row);
    const there = { x1: 5000, y1: 700, x2: 5060, y2: 760 };
    expect(index.near(there)).toEqual([]);
    index.add(30, { x1: 5000, y1: 700, x2: 5010, y2: 710 });
    index.add(3, { x1: 5050, y1: 750, x2: 5060, y2: 760 });
    expect(index.near(there)).toEqual([3, 30]);
    expect(index.near({ x1: 55, y1: 0, x2: 65, y2: 10 })).toContain(3);
    // The others are found as before.
    expect(index.near({ x1: 95, y1: 0, x2: 125, y2: 10 })).toEqual(expect.arrayContaining([5, 6]));
  });

  test('a box moved over several buckets is found from each of them', () => {
    const index = boxIndex(row, 10);
    index.add(5, { x1: 2000, y1: 2000, x2: 2100, y2: 2100 });
    for (const [x, y] of [
      [2001, 2001],
      [2050, 2050],
      [2098, 2001],
      [2001, 2098],
      [2098, 2098],
    ]) {
      expect(index.near({ x1: x, y1: y, x2: x + 1, y2: y + 1 })).toEqual([5]);
    }
  });

  test('a box that moves again and again is listed once, in list order', () => {
    const index = boxIndex(row, 10);
    // Within the buckets it is in, away, and back to where it started.
    index.add(7, { x1: 141, y1: 1, x2: 149, y2: 9 });
    index.add(7, { x1: 5000, y1: 700, x2: 5010, y2: 710 });
    index.add(7, row[7]);
    index.add(2, { x1: 5002, y1: 702, x2: 5008, y2: 708 });
    expect(index.near({ x1: 101, y1: 1, x2: 199, y2: 9 })).toEqual([5, 6, 7, 8, 9]);
    expect(index.near({ x1: 5000, y1: 700, x2: 5010, y2: 710 })).toEqual([2, 7]);
  });

  test('a box moved to where an edge is not a number is in every answer from then on, once', () => {
    const index = boxIndex(row);
    const away = { x1: 5000, y1: 700, x2: 5010, y2: 710 };
    index.add(7, { x1: NaN, y1: 0, x2: 10, y2: 10 });
    index.add(7, { x1: 0, y1: 0, x2: Infinity, y2: 10 });
    index.add(9, { x1: 30, y1: 0, x2: 20, y2: 10 }); // inverted
    expect(index.near(away)).toEqual([7, 9]);
    expect(index.near({ x1: 0, y1: 0, x2: 990, y2: 10 })).toEqual(row.map((_, k) => k));
  });
});
