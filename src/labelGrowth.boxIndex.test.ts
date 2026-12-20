// boxIndex (#722), where its own tests left room: boxes that share a bucket,
// the order of an answer that mixes bucketed boxes with those in every
// answer, a box inverted down only, and the answer to a query with no
// bucket range. Written from the survivors of mutation testing
// (stryker.config.mjs); each case is one the lookup could get wrong while the
// tests in labelGrowth.test.ts still passed.
import { boxIndex } from './labelGrowth';
import type { Box } from './utils';

const meets = (a: Box, b: Box) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
const brute = (boxes: Box[], q: Box) => boxes.flatMap((b, k) => (meets(b, q) ? [k] : []));

describe('boxIndex: what the tests in labelGrowth.test.ts leave out', () => {
  test('boxes that share a bucket are all found', () => {
    // Three overlapping boxes, all in the bucket at the origin.
    const boxes = [
      { x1: 0, y1: 0, x2: 10, y2: 10 },
      { x1: 2, y1: 2, x2: 8, y2: 8 },
      { x1: 5, y1: 5, x2: 15, y2: 15 },
    ];
    const q = { x1: 6, y1: 6, x2: 7, y2: 7 };
    expect(brute(boxes, q)).toEqual([0, 1, 2]);
    expect(boxIndex(boxes).near(q)).toEqual(expect.arrayContaining([0, 1, 2]));
  });

  test('in list order, the boxes in every answer among them', () => {
    // Bucketed boxes at 2 and 10, boxes 0 and 11 in every answer (an edge
    // that is not a number): the answer is still in list order.
    const boxes: Box[] = Array.from({ length: 12 }, (_, k) => ({
      x1: 1000 + 50 * k,
      y1: 0,
      x2: 1010 + 50 * k,
      y2: 10,
    }));
    boxes[0] = { x1: NaN, y1: 0, x2: 10, y2: 10 };
    boxes[2] = { x1: 0, y1: 0, x2: 10, y2: 10 };
    boxes[10] = { x1: 4, y1: 4, x2: 12, y2: 12 };
    boxes[11] = { x1: 0, y1: Infinity, x2: 10, y2: 10 };
    expect(boxIndex(boxes).near({ x1: 5, y1: 5, x2: 6, y2: 6 })).toEqual([0, 2, 10, 11]);
  });

  test('a box inverted down only (y2 above y1) is found by every query', () => {
    const boxes = [
      { x1: 80, y1: 120, x2: 120, y2: 80 },
      { x1: 300, y1: 300, x2: 360, y2: 360 },
    ];
    expect(boxIndex(boxes).near({ x1: 90, y1: 95, x2: 110, y2: 105 })).toContain(0);
    expect(boxIndex(boxes).near({ x1: 1000, y1: 1000, x2: 1010, y2: 1010 })).toContain(0);
  });

  test('a query that is not a number, or vast, gets every box by its index', () => {
    const boxes = Array.from({ length: 5 }, (_, k) => ({ x1: 20 * k, y1: 0, x2: 20 * k + 10, y2: 10 }));
    const index = boxIndex(boxes);
    expect(index.near({ x1: NaN, y1: 0, x2: 1, y2: 1 })).toEqual([0, 1, 2, 3, 4]);
    expect(index.near({ x1: -1e9, y1: -1e9, x2: 1e9, y2: 1e9 })).toEqual([0, 1, 2, 3, 4]);
  });
});
