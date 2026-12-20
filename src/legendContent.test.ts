import { Box } from './legendPlacement';
import { clearOfContent, coversContent, Line, MapContent, turnsOf } from './legendContent';

// clearOfContent moves a legend that covers the map's content the least
// distance to a spot clear of it (#557). The panel tests check it on a drawn
// map (WeathermapPanel.legendPlacement.test.tsx) and every saved map
// (legendOverlap.test.tsx); these check its rules on layouts made by hand,
// and on many random ones against a search of every spot.

const GAP = 4;
type Size = { width: number; height: number };
type Point = { x: number; y: number };

const ROOM = { width: 800, height: 500 };
const boxes = (...list: Box[]): MapContent => ({ boxes: list, lines: [] });
const lines = (...list: Line[]): MapContent => ({ boxes: [], lines: list });

// How far apart two boxes are: negative when they overlap.
const boxGap = (a: Box, b: Box) =>
  Math.max(a.left - b.left - b.width, b.left - a.left - a.width, a.top - b.top - b.height, b.top - a.top - a.height);
// How far a point is from a segment, and two segments from each other: worked
// out apart from legendContent.ts, which the tests check against it.
const pointToSegment = (p: Point, a: Point, b: Point) => {
  const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length2)) : 0;
  return Math.hypot(a.x + t * (b.x - a.x) - p.x, a.y + t * (b.y - a.y) - p.y);
};
const side = (a: Point, b: Point, p: Point) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
const cross = (a: Point, b: Point, c: Point, d: Point) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
const segmentGap = (a: Point, b: Point, c: Point, d: Point) =>
  cross(a, b, c, d)
    ? 0
    : Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
// How far a line's edge is from a box: negative when its centre is inside.
const lineGap = (l: Line, b: Box) => {
  const [a, z] = [
    { x: l.x1, y: l.y1 },
    { x: l.x2, y: l.y2 },
  ];
  const inside = (p: Point) => p.x > b.left && p.x < b.left + b.width && p.y > b.top && p.y < b.top + b.height;
  if (inside(a) || inside(z)) {
    return -l.half;
  }
  const corners = [
    { x: b.left, y: b.top },
    { x: b.left + b.width, y: b.top },
    { x: b.left + b.width, y: b.top + b.height },
    { x: b.left, y: b.top + b.height },
  ];
  return Math.min(...corners.map((c, k) => segmentGap(a, z, c, corners[(k + 1) % 4]))) - l.half;
};
// The least room between a legend at `spot` and everything it keeps off.
const clearance = (spot: Box, content: MapContent, others: Box[] = []) =>
  Math.min(
    Infinity,
    ...content.boxes.map((b) => boxGap(spot, b)),
    ...others.map((b) => boxGap(spot, b)),
    ...content.lines.map((l) => lineGap(l, spot))
  );
const inside = (b: Box, room: Size) =>
  b.left >= 0 && b.top >= 0 && b.left + b.width <= room.width && b.top + b.height <= room.height;
const distance = (a: Box, b: Box) => Math.hypot(a.left - b.left, a.top - b.top);

// A small deterministic random source, so a failure reproduces.
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

// Where a link's line turns (#722): on a small panel a legend may lie over a
// line where it runs straight under it, not where it turns, or the viewer
// can't follow it (the rack's cable runs, hidden by its status legend).
describe('turnsOf', () => {
  test('a straight line turns nowhere', () => {
    expect(
      turnsOf([
        { x: 0, y: 0 },
        { x: 100, y: 40 },
      ])
    ).toEqual([]);
  });

  test('a waypoint the line bends at is a turn; its ends are not', () => {
    expect(
      turnsOf([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 80 },
        { x: 30, y: 80 },
      ])
    ).toEqual([
      { x: 100, y: 0 },
      { x: 100, y: 80 },
    ]);
  });

  test('a line that doubles back turns there', () => {
    expect(
      turnsOf([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 40, y: 0 },
      ])
    ).toEqual([{ x: 100, y: 0 }]);
  });

  test('control: a waypoint the line runs straight through is no turn', () => {
    expect(
      turnsOf([
        { x: 0, y: 0 },
        { x: 50, y: 25 },
        { x: 100, y: 50 },
      ])
    ).toEqual([]);
  });

  test('a point given twice is one turn, or none on a straight run', () => {
    expect(
      turnsOf([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
      ])
    ).toEqual([{ x: 100, y: 0 }]);
    expect(
      turnsOf([
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 0 },
        { x: 100, y: 0 },
      ])
    ).toEqual([]);
  });

  test('a rounded corner turns at each of its points', () => {
    // A quarter circle of radius 20 in 4 steps, from a straight run into another.
    const arc = [0, 1, 2, 3, 4].map((k) => {
      const a = (k * Math.PI) / 8;
      return { x: 80 + 20 * Math.sin(a), y: 20 - 20 * Math.cos(a) };
    });
    const turns = turnsOf([{ x: 0, y: 0 }, ...arc, { x: 100, y: 100 }]);
    expect(turns).toHaveLength(arc.length);
    turns.forEach((turn, k) => {
      expect(turn.x).toBeCloseTo(arc[k].x);
      expect(turn.y).toBeCloseTo(arc[k].y);
    });
  });
});

describe('coversContent', () => {
  const legend = { left: 100, top: 100, width: 130, height: 270 };

  test('a box under the legend is covered; one beside it, touching it, or half a pixel in, is not', () => {
    expect(coversContent(legend, boxes({ left: 200, top: 300, width: 60, height: 20 }))).toBe(true);
    expect(coversContent(legend, boxes({ left: 240, top: 300, width: 60, height: 20 }))).toBe(false);
    expect(coversContent(legend, boxes({ left: 230, top: 300, width: 60, height: 20 }))).toBe(false);
    expect(coversContent(legend, boxes({ left: 229.5, top: 300, width: 60, height: 20 }))).toBe(false);
    expect(coversContent(legend, boxes({ left: 229, top: 300, width: 60, height: 20 }))).toBe(true);
  });

  test('a box of no size covers nothing', () => {
    expect(coversContent(legend, boxes({ left: 150, top: 150, width: 0, height: 20 }))).toBe(false);
    expect(coversContent(legend, boxes({ left: 150, top: 150, width: 20, height: 0 }))).toBe(false);
  });

  test('a line through the legend is covered, however thin', () => {
    expect(coversContent(legend, lines({ x1: 0, y1: 200, x2: 800, y2: 260, half: 2 }))).toBe(true);
    expect(coversContent(legend, lines({ x1: 0, y1: 200, x2: 800, y2: 260, half: 0 }))).toBe(true);
    // Across its corner only.
    expect(coversContent(legend, lines({ x1: 80, y1: 130, x2: 130, y2: 80, half: 1 }))).toBe(true);
  });

  test('a line beside the legend is covered only where its width reaches in, by more than half a pixel', () => {
    // Along its right side (x 230), 3 px away: 2 px wide either side it is clear, 5 px it is not.
    expect(coversContent(legend, lines({ x1: 233, y1: 0, x2: 233, y2: 500, half: 2 }))).toBe(false);
    expect(coversContent(legend, lines({ x1: 233, y1: 0, x2: 233, y2: 500, half: 5 }))).toBe(true);
    // Its edge exactly at the legend's, and half a pixel in.
    expect(coversContent(legend, lines({ x1: 233, y1: 0, x2: 233, y2: 500, half: 3 }))).toBe(false);
    expect(coversContent(legend, lines({ x1: 233, y1: 0, x2: 233, y2: 500, half: 3.5 }))).toBe(false);
    expect(coversContent(legend, lines({ x1: 233, y1: 0, x2: 233, y2: 500, half: 4 }))).toBe(true);
    // A line that ends short of it.
    expect(coversContent(legend, lines({ x1: 300, y1: 200, x2: 240, y2: 200, half: 2 }))).toBe(false);
    expect(coversContent(legend, lines({ x1: 300, y1: 200, x2: 225, y2: 200, half: 2 }))).toBe(true);
  });
});

describe('clearOfContent', () => {
  const legend = { left: 100, top: 100, width: 130, height: 270 };

  test('a legend that covers nothing stays exactly where it is: the same box', () => {
    const content: MapContent = {
      boxes: [
        { left: 300, top: 100, width: 60, height: 20 },
        // Touching its bottom edge.
        { left: 120, top: 370, width: 60, height: 20 },
      ],
      lines: [{ x1: 0, y1: 50, x2: 800, y2: 50, half: 2 }],
    };
    expect(clearOfContent(legend, [], ROOM, GAP, content)).toBe(legend);
  });

  test('with no content it stays', () => {
    expect(clearOfContent(legend, [], ROOM, GAP, { boxes: [], lines: [] })).toBe(legend);
  });

  // One node under each side of the legend in turn: it moves straight off
  // it, the gap away, and its other side stays where it was.
  test.each([
    [
      'its right side: it moves left',
      { left: 220, top: 200, width: 60, height: 20 },
      { left: 220 - GAP - 130, top: 100 },
    ],
    ['its left side: it moves right', { left: 60, top: 200, width: 50, height: 20 }, { left: 110 + GAP, top: 100 }],
    ['its bottom: it moves up', { left: 120, top: 360, width: 60, height: 20 }, { left: 100, top: 360 - GAP - 270 }],
    ['its top: it moves down', { left: 120, top: 90, width: 60, height: 20 }, { left: 100, top: 110 + GAP }],
  ])('a node under %s, by the least that clears it by the gap', (_, node, to) => {
    const placed = clearOfContent(legend, [], ROOM, GAP, boxes(node));
    expect(placed).toEqual({ ...legend, ...to });
  });

  test('it takes the nearer way off, not the first that is clear', () => {
    // A node 10 px into its right side and 100 px into its bottom: left by
    // 10 + the gap, not up by 100 + the gap.
    const node = { left: 220, top: 270, width: 200, height: 200 };
    expect(clearOfContent(legend, [], ROOM, GAP, boxes(node))).toEqual({ ...legend, left: 220 - GAP - 130 });
    // And 100 px into its right side, 10 px into its bottom: up.
    const low = { left: 130, top: 360, width: 200, height: 100 };
    expect(clearOfContent(legend, [], ROOM, GAP, boxes(low))).toEqual({ ...legend, top: 360 - GAP - 270 });
  });

  test('past everything in the way, not only the first thing it covers', () => {
    // A row of three tall nodes, 10 px apart, from x 60 to 260: the legend
    // (x 100 to 230) covers all three. No room left of them, above or below
    // them: right of the last, 160 px + the gap, not just off the first.
    const row = [0, 1, 2].map((k) => ({ left: 60 + 70 * k, top: 150, width: 60, height: 250 }));
    const placed = clearOfContent(legend, [], ROOM, GAP, boxes(...row));
    expect(placed).toEqual({ ...legend, left: 260 + GAP });
    expect(clearance(placed, boxes(...row))).toBeGreaterThanOrEqual(GAP);
  });

  test('a tie goes up before left, and left before right', () => {
    const square = { left: 300, top: 200, width: 100, height: 100 };
    // A node in its middle: as far off it every way.
    const middle = { left: 340, top: 240, width: 20, height: 20 };
    expect(clearOfContent(square, [], ROOM, GAP, boxes(middle))).toEqual({ ...square, top: 240 - GAP - 100 });
    // The way up shut by a second node, a pixel above where it would go:
    // left, not right.
    const above = { left: 300, top: 115, width: 100, height: 20 };
    expect(clearOfContent(square, [], ROOM, GAP, boxes(middle, above))).toEqual({ ...square, left: 340 - GAP - 100 });
    // Left shut too: right. And then down.
    const leftOf = { left: 215, top: 200, width: 20, height: 100 };
    expect(clearOfContent(square, [], ROOM, GAP, boxes(middle, above, leftOf))).toEqual({
      ...square,
      left: 360 + GAP,
    });
    const rightOf = { left: 465, top: 200, width: 20, height: 100 };
    expect(clearOfContent(square, [], ROOM, GAP, boxes(middle, above, leftOf, rightOf))).toEqual({
      ...square,
      top: 260 + GAP,
    });
  });

  test('off a link: the gap from the edge of its line, at the nearest spot', () => {
    // A level link 6 px wide through the legend, 50 px above its bottom:
    // up by 50 + half its width + the gap.
    const level = { x1: 0, y1: 320, x2: 800, y2: 320, half: 3 };
    expect(clearOfContent(legend, [], ROOM, GAP, lines(level))).toEqual({ ...legend, top: 320 - 3 - GAP - 270 });
    // A link 4 px wide across its bottom-right corner, at 45°: it moves
    // off it up and left, and ends the gap from the line's edge, no further.
    const slanted = { x1: 330, y1: 230, x2: 130, y2: 430, half: 2 };
    expect(coversContent(legend, lines(slanted))).toBe(true);
    const placed = clearOfContent(legend, [], ROOM, GAP, lines(slanted));
    expect(coversContent(placed, lines(slanted))).toBe(false);
    expect(lineGap(slanted, placed)).toBeGreaterThanOrEqual(GAP - 0.01);
    expect(lineGap(slanted, placed)).toBeLessThan(GAP + 0.05);
    // The nearest such spot is straight across the line: its corner, at
    // (230, 370), is 40 / √2 px past the line's centre. (Left alone would
    // be 48.5 px.)
    expect(distance(placed, legend)).toBeCloseTo(40 / Math.SQRT2 + 2 + GAP, 1);
    // Up and left about alike: within the 2 px grid it is looked for on.
    expect(Math.abs(legend.left - placed.left - (legend.top - placed.top))).toBeLessThan(2.5);
  });

  test('a link only counts where it is: one that ends short of the legend does not move it', () => {
    expect(clearOfContent(legend, [], ROOM, GAP, lines({ x1: 400, y1: 200, x2: 240, y2: 200, half: 3 }))).toBe(legend);
  });

  // The grid a large panel is searched on has cells 3 px and more, and takes
  // every cell the content touches: a way off that is only just wide enough
  // is not on it. Straight up, down, left and right are tried against the
  // content itself, so the nearest of those is found however tight it is.
  test('straight off, through room narrower than a cell of the grid: up 16 px under the panel edge, not 119 px sideways', () => {
    // The MPLS demo at 1440 px: the color scale 12 px over a node's icon,
    // with 2.49 px to spare above it once it is the gap clear of the icon.
    const room = { width: 1390, height: 885 };
    const box = { left: 27.8, top: 18.44, width: 116.44, height: 189.25 };
    const icon = { left: 101.53, top: 195.74, width: 41.65, height: 41.65 };
    const placed = clearOfContent(box, [], room, GAP, boxes(icon));
    expect(placed.left).toBe(27.8);
    expect(placed.top).toBeCloseTo(icon.top - GAP - box.height, 2);
    expect(placed.top).toBeGreaterThanOrEqual(0);
  });

  test('straight off, along a lane exactly its own height: the nearer way along it, not out of it', () => {
    const room = { width: 1390, height: 885 };
    const box = { left: 300, top: 400, width: 100, height: 60 };
    // A row of content the gap above it and another the gap below it, the
    // width of the room: it can only go left or right.
    const above = { left: 0, top: 200, width: 1390, height: 196 };
    const below = { left: 0, top: 464, width: 1390, height: 200 };
    const under = { left: 380, top: 410, width: 40, height: 40 };
    expect(clearOfContent(box, [], room, GAP, boxes(above, below, under))).toEqual({ ...box, left: 380 - GAP - 100 });
    // Off a link the same: left of where its line, 6 px wide, crosses the lane.
    const link = { x1: 390, y1: 300, x2: 390, y2: 600, half: 3 };
    expect(clearOfContent(box, [], room, GAP, { boxes: [above, below], lines: [link] })).toEqual({
      ...box,
      left: 390 - 3 - GAP - 100,
    });
    // And an overlay it was clear of, the gap along the lane, stops it there:
    // the other way then.
    const overlay = { left: 200, top: 400, width: 96, height: 60 };
    expect(clearOfContent(box, [overlay], room, GAP, boxes(above, below, under))).toEqual({ ...box, left: 420 + GAP });
  });

  test('with the part it paints given, only content under that moves it, and then its whole box clears it', () => {
    // 10 px of unpainted padding all round.
    const ink = { left: legend.left + 10, top: legend.top + 10, width: legend.width - 20, height: legend.height - 20 };
    const right = legend.left + legend.width;
    // A node 6 px into the padding on its right: under nothing it paints.
    const inPadding = boxes({ left: right - 6, top: 200, width: 60, height: 20 });
    expect(clearOfContent(legend, [], ROOM, GAP, inPadding, ink)).toBe(legend);
    expect(clearOfContent(legend, [], ROOM, GAP, inPadding)).toEqual({
      ...legend,
      left: right - 6 - GAP - legend.width,
    });
    // 12 px in: 2 px under what it paints. The whole box goes the gap clear.
    const underInk = boxes({ left: right - 12, top: 200, width: 60, height: 20 });
    expect(clearOfContent(legend, [], ROOM, GAP, underInk, ink)).toEqual({
      ...legend,
      left: right - 12 - GAP - legend.width,
    });
    // Asked both ways of one content: each answer is its own.
    expect(clearOfContent(legend, [], ROOM, GAP, inPadding, ink)).toBe(legend);
    expect(clearOfContent(legend, [], ROOM, GAP, inPadding)).not.toBe(legend);
  });

  test('it stays inside the room: at an edge it goes the other way, however far', () => {
    // In the top-left corner, a node under its bottom-right corner: up and
    // left are out of the room, so right of the node, or below it.
    const corner = { left: 0, top: 0, width: 130, height: 270 };
    const node = { left: 120, top: 250, width: 60, height: 20 };
    const placed = clearOfContent(corner, [], ROOM, GAP, boxes(node));
    expect(placed).toEqual({ ...corner, left: 180 + GAP });
    expect(inside(placed, ROOM)).toBe(true);
    // The room only 200 px wide: no room right of the node either. Down.
    expect(clearOfContent(corner, [], { width: 200, height: 600 }, GAP, boxes(node))).toEqual({
      ...corner,
      top: 270 + GAP,
    });
  });

  test('the room ends above the timeline bar: it never goes under it', () => {
    // Just above the bar (the room is 400 high), a node under its top: down
    // would be 24 px, but that is under the bar. Right of the node, 84 px
    // (a second box shuts the way left).
    const low = { left: 100, top: 120, width: 130, height: 270 };
    const node = { left: 120, top: 100, width: 60, height: 40 };
    const room = { width: 800, height: 400 };
    const placed = clearOfContent(low, [], room, GAP, boxes(node, { left: 0, top: 0, width: 90, height: 400 }));
    expect(placed.top + placed.height).toBeLessThanOrEqual(room.height);
    expect(placed).toEqual({ ...low, left: 180 + GAP });
    // Control: with the room 30 px taller it goes down.
    expect(
      clearOfContent(
        low,
        [],
        { width: 800, height: 430 },
        GAP,
        boxes(node, { left: 0, top: 0, width: 90, height: 400 })
      )
    ).toEqual({ ...low, top: 140 + GAP });
  });

  test('it keeps the gap from the overlays it was clear of, and never moves onto one', () => {
    // A node 10 px into its right side: left by 14 px would do, but the
    // timestamp is there. Past it is further than up off the node.
    const node = { left: 220, top: 300, width: 60, height: 60 };
    const timestamp = { left: 0, top: 200, width: 95, height: 20 };
    expect(clearOfContent(legend, [], ROOM, GAP, boxes(node))).toEqual({ ...legend, left: 86 });
    const placed = clearOfContent(legend, [timestamp], ROOM, GAP, boxes(node));
    expect(boxGap(placed, timestamp)).toBeGreaterThanOrEqual(GAP);
    expect(clearance(placed, boxes(node))).toBeGreaterThanOrEqual(GAP);
    expect(placed).toEqual({ ...legend, top: 300 - GAP - 270 });
  });

  test('content wholly off the panel takes no room in it: the legend still finds its way off diagonally', () => {
    // A cross through the middle of a 200 x 200 room: no straight move
    // clears both bars, so the spot is one of the four corners' rooms.
    const room = { width: 200, height: 200 };
    const small = { left: 75, top: 75, width: 50, height: 50 };
    const cross = [
      { left: 0, top: 90, width: 200, height: 20 },
      { left: 90, top: 0, width: 20, height: 200 },
    ];
    const placed = clearOfContent(small, [], room, GAP, boxes(...cross));
    expect(placed).not.toBe(small);
    expect(clearance(placed, boxes(...cross))).toBeGreaterThanOrEqual(GAP);
    // A node left of the panel at its top edge, as a saved zoom or offset
    // can put one, and others off each other side: none changes the spot.
    [
      { left: -100, top: 0, width: 40, height: 40 },
      { left: 300, top: 0, width: 40, height: 40 },
      { left: 0, top: -100, width: 40, height: 40 },
      { left: 0, top: 300, width: 40, height: 40 },
      { left: -100, top: 150, width: 40, height: 40 },
    ].forEach((off) => {
      expect(clearOfContent({ ...small }, [], room, GAP, boxes(...cross, off))).toEqual(placed);
    });
  });

  test('with no clear spot in the room it stays exactly where it is', () => {
    // Nodes every 60 px each way: no room for a 130 x 270 legend between.
    const grid: Box[] = [];
    for (let x = 10; x < 800; x += 60) {
      for (let y = 10; y < 500; y += 60) {
        grid.push({ left: x, top: y, width: 20, height: 10 });
      }
    }
    expect(clearOfContent(legend, [], ROOM, GAP, boxes(...grid))).toBe(legend);
    // And where the only clear spot is under another overlay.
    const half = boxes({ left: 0, top: 0, width: 400, height: 500 });
    const stack = { left: 420, top: 0, width: 380, height: 500 };
    expect(clearOfContent(legend, [stack], ROOM, GAP, half)).toBe(legend);
    expect(clearOfContent(legend, [], ROOM, GAP, half)).toEqual({ ...legend, left: 400 + GAP });
  });

  test('a legend bigger than the room stays where it is', () => {
    const big = { left: 0, top: 0, width: 130, height: 270 };
    expect(
      clearOfContent(big, [], { width: 300, height: 200 }, GAP, boxes({ left: 50, top: 50, width: 20, height: 20 }))
    ).toBe(big);
  });

  test('worked out once for a content: asked again, it hands back the spot it found', () => {
    const content = boxes({ left: 220, top: 200, width: 60, height: 20 });
    const first = clearOfContent(legend, [], ROOM, GAP, content);
    expect(first).not.toBe(legend);
    // The same answer, not one worked out again, for the same legend; a
    // legend elsewhere, another room or another overlay is worked out.
    expect(clearOfContent({ ...legend }, [], ROOM, GAP, content)).toBe(first);
    expect(clearOfContent({ ...legend, top: 101 }, [], ROOM, GAP, content)).toEqual({ ...first, top: 101 });
    const lower = clearOfContent(legend, [], { width: 800, height: 400 }, GAP, content);
    expect(lower).toEqual(first);
    expect(lower).not.toBe(first);
    // An overlay where it went: below the node instead.
    expect(clearOfContent(legend, [{ left: 0, top: 0, width: 90, height: 90 }], ROOM, GAP, content)).toEqual(first);
    expect(clearOfContent(legend, [{ left: 0, top: 0, width: 90, height: 500 }], ROOM, GAP, content)).toEqual({
      ...legend,
      top: 220 + GAP,
    });
    // And a content of the same boxes, made again, is another content.
    const again = clearOfContent(legend, [], ROOM, GAP, boxes({ left: 220, top: 200, width: 60, height: 20 }));
    expect(again).toEqual(first);
    expect(again).not.toBe(first);
  });

  // The rules, on random layouts: a room, some nodes and links, a legend,
  // and sometimes another overlay it starts clear of. Checked against every
  // spot a pixel apart, each measured from the content itself.
  test('on 400 random layouts: untouched when clear; else inside the room, the gap from everything, and the nearest such spot', () => {
    const next = random(557);
    const int = (max: number) => Math.floor(next() * max);
    const seen = { clear: 0, moved: 0, nowhere: 0, withOverlay: 0, offLine: 0 };
    for (let n = 0; n < 400; n++) {
      const room = { width: 100 + int(120), height: 80 + int(100) };
      const content: MapContent = {
        boxes: Array.from({ length: 1 + int(6) }, () => ({
          left: int(room.width - 20),
          top: int(room.height - 20),
          width: 8 + int(40),
          height: 6 + int(24),
        })),
        lines: Array.from({ length: int(3) }, () => ({
          x1: int(room.width),
          y1: int(room.height),
          x2: int(room.width),
          y2: int(room.height),
          half: 0.5 + int(4),
        })),
      };
      const size = { width: 16 + int(50), height: 16 + int(60) };
      const box = { left: int(room.width - size.width), top: int(room.height - size.height), ...size };
      const overlay = { left: int(room.width - 30), top: int(room.height - 20), width: 30, height: 20 };
      const others = boxGap(box, overlay) >= 0 && n % 2 === 0 ? [overlay] : [];
      const layout = JSON.stringify({ n, room, content, box, others });

      const placed = clearOfContent(box, others, room, GAP, content);
      if (clearance(box, content) >= 0) {
        expect(placed).toBe(box);
        seen.clear++;
        continue;
      }
      // Every spot a pixel apart: the nearest that is the gap from everything.
      let nearest = Infinity;
      for (let top = 0; top <= room.height - size.height; top++) {
        for (let left = 0; left <= room.width - size.width; left++) {
          const far = Math.hypot(left - box.left, top - box.top);
          if (far < nearest && clearance({ ...size, left, top }, content, others) >= GAP) {
            nearest = far;
          }
        }
      }
      if (placed === box) {
        // It stays only where no spot has room to spare: none 4 px clearer
        // than the gap (it looks on a 2 px grid).
        let roomy = false;
        for (let top = 0; top <= room.height - size.height && !roomy; top++) {
          for (let left = 0; left <= room.width - size.width && !roomy; left++) {
            roomy = clearance({ ...size, left, top }, content, others) >= GAP + 4;
          }
        }
        expect([layout, roomy]).toEqual([layout, false]);
        seen.nowhere++;
        continue;
      }
      seen.moved++;
      seen.withOverlay += others.length;
      seen.offLine += content.lines.some((l) => lineGap(l, box) < 0) ? 1 : 0;
      expect([layout, placed.width, placed.height]).toEqual([layout, box.width, box.height]);
      expect([layout, inside(placed, room)]).toEqual([layout, true]);
      expect([layout, clearance(placed, content, others) >= GAP - 0.02]).toEqual([layout, true]);
      // No spot a pixel apart is nearer by more than the pixel between them.
      expect([layout, distance(placed, box) <= nearest + 1.5]).toEqual([layout, true]);
    }
    expect(seen.clear).toBeGreaterThan(30);
    expect(seen.moved).toBeGreaterThan(150);
    expect(seen.nowhere).toBeGreaterThan(5);
    expect(seen.withOverlay).toBeGreaterThan(40);
    expect(seen.offLine).toBeGreaterThan(40);
  });

  test('a large map: 4,000 boxes and 800 links are searched in well under a frame or two', () => {
    const next = random(722);
    const room = { width: 1700, height: 900 };
    const content: MapContent = {
      boxes: Array.from({ length: 4000 }, () => ({
        left: 200 + next() * 1480,
        top: next() * 880,
        width: 30,
        height: 12,
      })),
      lines: Array.from({ length: 800 }, () => {
        const [x, y] = [200 + next() * 1400, next() * 900];
        return { x1: x, y1: y, x2: x + next() * 100, y2: y + (next() - 0.5) * 100, half: 2 };
      }),
    };
    const saved = { left: 600, top: 300, width: 130, height: 270 };
    const started = performance.now();
    const placed = clearOfContent(saved, [], room, GAP, content);
    const took = performance.now() - started;
    // The only clear room is the 200 px band on the left.
    expect(placed.left + placed.width).toBeLessThanOrEqual(200 - GAP + 0.01);
    expect(clearance(placed, content)).toBeGreaterThanOrEqual(GAP - 0.02);
    // A generous bound: it takes a few milliseconds; a search of every edge
    // against every other would take seconds.
    expect(took).toBeLessThan(500);
    // Asked again: not searched again.
    const again = performance.now();
    expect(clearOfContent(saved, [], room, GAP, content)).toBe(placed);
    expect(performance.now() - again).toBeLessThan(5);
  });
});
