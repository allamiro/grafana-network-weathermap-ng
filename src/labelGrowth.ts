// Minimum Label Size (#545): how far each label grows toward the floor.
//
// The map is laid out exactly as with the option off, every label at its own
// size. Then each label is drawn as large as it can be, up to the floor
// (labelFloor), without adding an overlap or a clip the option-off drawing
// does not have: a label that grows must stay clear of every other label,
// node and ✕ badge, and inside the part of the map the panel shows. One that
// has no room at the floor takes the largest size that fits, and one with no
// room at all stays at its own size, where it is drawn with the option off.
//
// Everything grows together, a step at a time (LEVELS), so the labels share
// the room around them rather than the first one taking it all. Node labels
// are then kept within EVEN_SPREAD of one another over the whole map; a
// link's two value labels are kept within it of each other, and so are its
// two port labels (`evenIn`). Nodes take the first half of their steps first
// (FIRST_LEVELS), while the labels they carry are at their own size (#722).
// A label stops at the first step it
// has no room for, at the largest size below that step that fits. A node
// carries the labels at its end of each link with it: as it grows they move
// along their links, out of its way, when they have the room.
// One pass, in a fixed order: the same map always comes out the same.
//
// A link's value labels are a group (#722): they grow together, a step at a
// time, and are drawn at one size while each of them has room for the next
// step. Where one of them has none, anywhere along its part of the link, the
// group stops there. When everything has grown as far as it can that way,
// the labels of such a group grow on alone into the room that is left, each
// as far as it has room: the label at the end of a link with room is not
// held to the size of the one at the end with none, only within GROUP_SPREAD
// of it, so the two still read as one size. A port label is held within
// EVEN_SPREAD of the value label at its end while everything grows, and
// takes none of the room that may grow into; when nothing else grows, it
// grows on as far as it has room. And a value label keeps clear of the
// marks on the links as well, their arrowheads and the point where a link's
// two colours meet, which a node may cover and a label that grows must not.
// A one-way link's arrowhead moves back from its node as that grows: it is a
// mark its node carries, and the node grows only as far as the arrowhead
// stays clear of the value labels.
//
// The labels grow from where the clearance step left them (labelClearance.ts,
// #722), which cleared them, at their own sizes, of the lines and arrowheads
// of other links. Those are marks too, each in the way of the labels it is a
// problem for by that step's rule (an item says which marks it keeps clear
// of): a label does not grow or move onto what it was cleared of.

import type { Box } from './utils';

// Math's functions under names of their own, for the checks below that run
// many thousand times a pass. Where `Math` is looked up on the global object
// at each use, as it is in the sandbox the tests run in, the lookups cost
// many times the arithmetic; in a browser these are the same thing.
const { abs, floor, hypot, max, min } = Math;

/** A label's or node's rectangle: centre, half-sizes, and the direction its width runs. */
export interface Shape {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  /** A unit vector along the width; (1, 0) for a level rectangle. */
  ux: number;
  uy: number;
}

/** A level rectangle as a Shape. */
export const boxShape = (b: Box): Shape => ({
  cx: (b.x1 + b.x2) / 2,
  cy: (b.y1 + b.y2) / 2,
  hw: (b.x2 - b.x1) / 2,
  hh: (b.y2 - b.y1) / 2,
  ux: 1,
  uy: 0,
});

/** The level box around a shape. */
export const shapeBounds = (s: Shape): Box => {
  const rx = s.hw * abs(s.ux) + s.hh * abs(s.uy);
  const ry = s.hw * abs(s.uy) + s.hh * abs(s.ux);
  return { x1: s.cx - rx, y1: s.cy - ry, x2: s.cx + rx, y2: s.cy + ry };
};

/**
 * Level boxes that cover a shape: its own box when it is level; a turned one
 * in pieces about as long as it is tall, each in its level box, so a label
 * turned with its link is covered closely and not by the one box around it,
 * which on a steep link takes in most of the link beside it (#722).
 */
export const shapeBoxes = (s: Shape): Box[] => {
  if (s.uy === 0 || s.ux === 0 || !(s.hh >= 0) || (s.hh === 0 && !(s.hw > 0))) {
    return [shapeBounds(s)];
  }
  // A line with no width (a colour split, or a line thinned by the gap a
  // label keeps from it, #722) is cut as one a unit wide: in one box it
  // would take in all the map round it, beside the line as much as on it.
  const pieces = Math.min(64, Math.max(1, Math.ceil(s.hw / (s.hh > 0 ? s.hh : 1))));
  const piece = s.hw / pieces;
  return Array.from({ length: pieces }, (_, k) => {
    const along = piece * (2 * k + 1) - s.hw;
    return shapeBounds({ ...s, cx: s.cx + along * s.ux, cy: s.cy + along * s.uy, hw: piece });
  });
};

/**
 * Whether two shapes overlap, with `gap` kept between them: separating axes,
 * the edge directions of both. Shapes that only touch do not overlap.
 */
export const shapesOverlap = (a: Shape, b: Shape, gap = 0): boolean => {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  // Two level rectangles, as most are: their boxes.
  if (a.uy === 0 && b.uy === 0) {
    return abs(dx) < a.hw + b.hw + gap - 1e-6 && abs(dy) < a.hh + b.hh + gap - 1e-6;
  }
  return !(
    apartAlong(a, b, dx, dy, a.ux, a.uy, gap) ||
    apartAlong(a, b, dx, dy, -a.uy, a.ux, gap) ||
    apartAlong(a, b, dx, dy, b.ux, b.uy, gap) ||
    apartAlong(a, b, dx, dy, -b.uy, b.ux, gap)
  );
};
// Whether the direction (ax, ay) separates two shapes whose centres are
// (dx, dy) apart, with `gap` kept between them.
const apartAlong = (a: Shape, b: Shape, dx: number, dy: number, ax: number, ay: number, gap: number): boolean => {
  const reach =
    a.hw * abs(a.ux * ax + a.uy * ay) +
    a.hh * abs(-a.uy * ax + a.ux * ay) +
    b.hw * abs(b.ux * ax + b.uy * ay) +
    b.hh * abs(-b.uy * ax + b.ux * ay) +
    gap;
  return abs(dx * ax + dy * ay) >= reach - 1e-6;
};

/**
 * The point along `path` (as a distance along it) nearest `home`, between
 * `lo` and `hi`, where a level rectangle of half-sizes `hw` and `hh` centred
 * on the path meets none of `boxes`, kept `gap` from each. Null when there is
 * none. A box in the way at an end of the path is in the way of that end:
 * the end is not where its stretch stops.
 */
export const nearestClearAlong = (
  path: Array<{ x: number; y: number }>,
  home: number,
  lo: number,
  hi: number,
  hw: number,
  hh: number,
  boxes: Box[],
  gap: number
): number | null => {
  // The first and the last piece of the path that has a length.
  let first = 0;
  let last = 0;
  for (let i = 1; i < path.length; i++) {
    if (hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) > 0) {
      first = first || i;
      last = i;
    }
  }
  // Where along the path each box is in the way: open intervals, each a
  // start and an end in this list. And whether `home` is in none of them,
  // their ends included.
  const blocked: number[] = [];
  let homeClear = true;
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = hypot(b.x - a.x, b.y - a.y);
    if (len > 0) {
      const dx = (b.x - a.x) / len;
      const dy = (b.y - a.y) / len;
      for (let n = 0; n < boxes.length; n++) {
        const box = boxes[n];
        let near = 0;
        let far = len;
        // Along x, then along y: where on this piece the rectangle's centre
        // is within the box, the rectangle's half-size and the gap wider.
        const fromX = box.x1 - hw - gap;
        const toX = box.x2 + hw + gap;
        if (abs(dx) < 1e-12) {
          if (a.x <= fromX || a.x >= toX) {
            far = -1;
          }
        } else {
          const t1 = (fromX - a.x) / dx;
          const t2 = (toX - a.x) / dx;
          near = max(near, min(t1, t2));
          far = min(far, max(t1, t2));
        }
        if (near < far) {
          const fromY = box.y1 - hh - gap;
          const toY = box.y2 + hh + gap;
          if (abs(dy) < 1e-12) {
            if (a.y <= fromY || a.y >= toY) {
              far = -1;
            }
          } else {
            const t1 = (fromY - a.y) / dy;
            const t2 = (toY - a.y) / dy;
            near = max(near, min(t1, t2));
            far = min(far, max(t1, t2));
          }
        }
        if (near < far) {
          const from = i === first && near <= 0 ? -Infinity : walked + near;
          const to = i === last && far >= len ? Infinity : walked + far;
          blocked.push(from, to);
          homeClear = homeClear && (home < from || home > to);
        }
      }
    }
    walked += len;
  }
  // Nothing in the way at `home`, nor ending there: most labels, most times.
  if (homeClear && home >= lo && home <= hi) {
    return home;
  }
  // The intervals in the order they start in, ones that start level in the
  // order found, then run together where they meet: in `blocked` itself.
  for (let n = 2; n < blocked.length; n += 2) {
    const from = blocked[n];
    const to = blocked[n + 1];
    let at = n;
    for (; at > 0 && blocked[at - 2] > from; at -= 2) {
      blocked[at] = blocked[at - 2];
      blocked[at + 1] = blocked[at - 1];
    }
    blocked[at] = from;
    blocked[at + 1] = to;
  }
  let merged = 0;
  for (let n = 0; n < blocked.length; n += 2) {
    if (merged > 0 && blocked[n] <= blocked[merged - 1]) {
      blocked[merged - 1] = max(blocked[merged - 1], blocked[n + 1]);
    } else {
      blocked[merged] = blocked[n];
      blocked[merged + 1] = blocked[n + 1];
      merged += 2;
    }
  }
  const inside = (t: number) => {
    for (let n = 0; n < merged; n += 2) {
      if (t > blocked[n] + 1e-6 && t < blocked[n + 1] - 1e-6) {
        return true;
      }
    }
    return false;
  };
  if (home >= lo && home <= hi && !inside(home)) {
    return home;
  }
  // The nearest free points are the ends of the stretches in the way.
  let best: number | null = null;
  const tryAt = (t: number) => {
    if (t >= lo && t <= hi && !inside(t) && (best === null || abs(t - home) < abs(best - home))) {
      best = t;
    }
  };
  tryAt(lo);
  tryAt(hi);
  for (let n = 0; n < merged; n += 2) {
    tryAt(blocked[n] - 1e-3);
    tryAt(blocked[n + 1] + 1e-3);
  }
  return best;
};

/** Whether a shape is wholly inside a box. */
export const shapeInside = (s: Shape, region: Box): boolean => {
  const b = shapeBounds(s);
  const e = 1e-6;
  return b.x1 >= region.x1 - e && b.y1 >= region.y1 - e && b.x2 <= region.x2 + e && b.y2 <= region.y2 + e;
};

/** Where an item is drawn at a size: its shapes, and what its drawing needs (`spot`). */
export interface Placement<T> {
  shapes: Shape[];
  spot: T;
}

/**
 * What is around an item as it is placed: the shapes of everything in its
 * way that reach into `box`, which is every other item and fixed shape, and
 * the marks it keeps clear of. With `of`, the shapes of everything else it
 * accepts instead: it is given the item a shape belongs to, its index in the
 * list, or -1 for a fixed shape or a mark, whether that is in the item's
 * way (`inWay`, worked out when it is asked), and its shapes as they are now.
 * It is asked about some things that are only near `box` as well.
 * With `itemsOnly`, only the items are looked at, not the fixed shapes and
 * marks: an item that looks those up once, as they never move, looks for
 * what moves among far fewer (#722).
 */
export type Around = (
  box: Box,
  of?: (item: number, inWay: () => boolean, shapes: Shape[]) => boolean,
  itemsOnly?: boolean
) => Shape[];

/** What an item's `place` says when it has nowhere, larger or with more in its way included. */
export const NO_ROOM = 'no room';

export interface GrowItem<T> {
  /** Its own font size, and the size it would be drawn in at the floor (never below own). */
  own: number;
  max: number;
  /** Where it is drawn at its own size with the option off. */
  start: Placement<T>;
  /**
   * Where it is drawn at `size`, given what is around it now (`around`).
   * Called when it grows, and when an item that carries it grows into it.
   * Null when it has nowhere it may be drawn at that size: what was growing
   * then does not grow. NO_ROOM, not null, when it would have nowhere at a
   * larger size either, nor alone, nor with more in its way: it is not asked
   * then (#722).
   * Between two calls nothing it goes by changes but what `around` tells it
   * and `lookReach` (growLabels): a size it had nowhere at is not tried again
   * until something moves where it looked. `alone` when it is an
   * item of a group growing on after its group stopped (see `group`).
   * `stays`: items it carries that could not be placed again out of its way
   * this time, and stay where they are: they are in its way there (#722).
   * An item carried and placed again is given the items that carry it: they
   * are in its way where they now are.
   */
  place: (
    size: number,
    around: Around,
    alone: boolean,
    stays?: ReadonlySet<number>
  ) => Placement<T> | typeof NO_ROOM | null;
  /**
   * Items that move out of its way when it grows into them, placed again at
   * their sizes, in this order: a node's labels, a value label's port label.
   */
  carries?: number[];
  /**
   * Takes its first FIRST_LEVELS steps before the items that do not: a
   * node, which the labels it carries make way for. They are moved at their
   * own size, before they grow, and what they keep clear of when grown does
   * not hold it back that far (#722).
   */
  first?: boolean;
  /**
   * Its kind (node, value or port label): labels of a kind are evened out
   * together (EVEN_SPREAD), over the whole map or a link at a time (`evenIn`).
   */
  kind?: string;
  /**
   * The link it is a label of: it is evened out with the labels of its kind
   * of that link only (#722). A label with no room on one link then does not
   * hold back those of every other. Without it (a node), with all of its kind.
   */
  evenIn?: number;
  /**
   * Items of one group (a link's two value labels) grow together, to one
   * size, a step taken by all of them, for as long as all of them have room
   * for it. A group that had no room for a step as one stops there; when
   * everything has grown, each of its items grows on alone, as far as it
   * has room and no further than GROUP_SPREAD times the size of the smallest
   * of the others. They have the same own size.
   */
  group?: string;
  /**
   * Which marks it keeps clear of, whatever its size: all of them (true),
   * none (a node), or those it says. It is asked about a mark by its place
   * in `marks`, or, for a mark that moves (`moving`), by that item's place
   * in the list.
   */
  clearOfMarks?: boolean | ((mark: number, moving: boolean) => boolean);
  /**
   * A mark that moves: a one-way link's arrowhead, which its node carries
   * back along the link as it grows. Like `marks`, it is in the way only of
   * the items that keep clear of it, and only they are in its way: its node
   * grows as far as the arrowhead stays clear of them. It does not grow.
   */
  mark?: boolean;
  /**
   * An item earlier in the list that, while everything grows, it is never
   * grown to more than EVEN_SPREAD times the size of: a port label, the value
   * label at its end, which may need the room it would take. When nothing
   * else grows any more, it grows on as far as it has room (#722), to no
   * more than EVEN_SPREAD times the smallest that grew of those it is evened
   * out with.
   */
  under?: number;
  /**
   * Laid out where it can hardly grow (a port label laid out as near another
   * link's line as its own, #722): like one that does not grow at all, the
   * size it grows to is not one other labels are evened out to.
   */
  confined?: boolean;
}

export interface Growth<T> {
  sizes: number[];
  spots: T[];
}

/**
 * The short cuts of the growth (#722): a size with no room is not tried again
 * until something near is drawn anew, nor a larger one, nor in another order.
 * They change no label. Off only in the test that holds them to that.
 */
export const growthShortCuts = { on: true };

/** Sizes are tried in steps of this many map units, as the floor is worked out. */
const STEP = 0.25;
/** How many steps everything grows in together. */
export const LEVELS = 8;
/**
 * How many of those steps the items that grow first (nodes) take before the
 * rest (#722): half. All of them let a node take the room its link's value
 * labels grow in, on a short link, and the value is what a map is read for;
 * none let a value label that grew hold its node back, where it has room
 * to make way at its own size.
 */
export const FIRST_LEVELS = LEVELS / 2;

/**
 * The size and spot each item is drawn at (see the top of this file).
 * `fixed` are shapes nothing may grow into (✕ badges); `region` is the part
 * of the map on screen, null for no edge; `gap` is the room, in map units,
 * a label that grows or moves keeps from everything else. `marks` are shapes
 * only the items that say so keep clear of (clearOfMarks): the arrowheads
 * and colour splits of the links, and their lines. `lookReach` is how far
 * round a label the items' `place` look, where that changes as labels move:
 * a size with no room is tried again when it has.
 */
export function growLabels<T>(
  items: Array<GrowItem<T>>,
  fixed: Shape[],
  region: Box | null,
  gap: number,
  marks: Shape[] = [],
  lookReach: () => number = () => 0
): Growth<T> {
  // Evened out: of the labels evened out together (evenedWith) that grew, the
  // smallest, and the most any of them may be drawn at. Where one is above that, the
  // labels grow again from the start with that cap, so a label held back by
  // its neighbours is not drawn beside one twice its size. Capped, a label
  // can come out smaller than the smallest before, so this repeats with the
  // lower cap; the caps only come down, a few times (EVEN_PASSES).
  // The smallest is of the sizes the labels grew to together: what a label
  // of a group grew on alone after that is within GROUP_SPREAD of the rest
  // of its group, and holds no other label back. Nor does what grows last
  // of all (growUpTo): an item that a label it carries held back, and one
  // held under another, which is evened out as it grows. They
  // take no room anything else grows into, and the caps are not worked out
  // from them.
  let caps = items.map((it) => it.max);
  // The shapes that stay where they are, in the grid every pass looks them
  // up in: entered once, not once a pass.
  const still = stillGrid(fixed, marks, Math.max(16, 4 * Math.max(1, ...caps)), gap);
  let growth = growUpTo(items, caps, fixed, region, gap, marks, still, lookReach);
  for (let pass = 0; pass < EVEN_PASSES; pass++) {
    const smallest = new Map<string, number>();
    items.forEach((it, k) => {
      const among = evenedWith(it);
      if (among !== undefined && growth.together[k] > it.own && !it.confined) {
        smallest.set(among, Math.min(smallest.get(among) ?? Infinity, growth.together[k]));
      }
    });
    const lower = items.map((it, k) => {
      const among = evenedWith(it);
      const least = among === undefined ? undefined : smallest.get(among);
      const cap = least === undefined ? caps[k] : Math.floor((least * EVEN_SPREAD) / STEP + 1e-9) * STEP;
      return Math.max(it.own, Math.min(caps[k], cap));
    });
    if (growth.settled.every((size, k) => size <= lower[k])) {
      break;
    }
    caps = lower;
    growth = growUpTo(items, caps, fixed, region, gap, marks, still, lookReach);
  }
  return { sizes: growth.sizes, spots: growth.spots };
}

// The labels an item is evened out with (EVEN_SPREAD), by name: those of its
// kind, of its own link where it has one; none without a kind.
const evenedWith = ({ kind, evenIn }: GrowItem<unknown>): string | undefined =>
  kind === undefined || evenIn === undefined ? kind : `${kind} ${evenIn}`;

/**
 * How many times at most the labels grow again to even them out: a map stops
 * as soon as they are even, so only one that needs more takes more. No saved
 * map or demo needs more than two. Of 2,609 small maps drawn from a seed, 34
 * needed five to seven; stopped at four, 33 of those were left with node or
 * port labels past EVEN_SPREAD, at up to 1.29 times their smallest (#722).
 */
const EVEN_PASSES = 8;

/**
 * Of the labels evened out together (the node labels of the map; the value
 * labels of a link; its port labels), none is drawn larger than this many
 * times the smallest that grew (and never past the floor). 1.25: they
 * then read as one size, a little larger where there is room,
 * rather than some at twice the size of their neighbours; 1.5 still left a
 * busy map's value labels looking mismatched. On a map with room, every
 * label reaches the floor, the smallest is the floor, and the cap changes
 * nothing.
 */
export const EVEN_SPREAD = 1.25;

/**
 * The items of a group that grow on alone are held to this many times the
 * smallest of the others: a link's value labels read as one size, none
 * under 0.85 of the largest (#722). EVEN_SPREAD left one pill of a link at 0.8 of the other, which
 * reads as two sizes side by side.
 */
export const GROUP_SPREAD = 1 / 0.85;

// A shape in pieces no longer than `span` along its width, when it is turned
// off the level and longer than that: the pieces cover it, and the level
// boxes around them cover far less of the map than the one box around it.
const alongShape = (s: Shape, span: number): Shape[] => {
  if (s.uy === 0 || s.ux === 0 || !(2 * s.hw > span) || !Number.isFinite(s.hw)) {
    return [s];
  }
  const pieces = Math.min(4096, Math.ceil((2 * s.hw) / span));
  const piece = s.hw / pieces;
  return Array.from({ length: pieces }, (_, k) => {
    const along = piece * (2 * k + 1) - s.hw;
    return { ...s, cx: s.cx + along * s.ux, cy: s.cy + along * s.uy, hw: piece };
  });
};

// The cells of a grid a box is in, `gap` wider all round, each as one
// number: EVERYWHERE alone for one spread over a vast area or far off the
// map (a bad saved size or position), which is checked against everything
// rather than listed in every cell.
const EVERYWHERE = -1;
const CELL_SPAN = 1 << 20;
const cellKey = (i: number, j: number) => (i + CELL_SPAN) * 2 * CELL_SPAN + (j + CELL_SPAN);
// Whether cells i1 to i2 by j1 to j2 are too many, or too far out, to list.
const vast = (i1: number, i2: number, j1: number, j2: number) =>
  (i2 - i1 + 1) * (j2 - j1 + 1) > 4096 ||
  abs(i1) >= CELL_SPAN ||
  abs(i2) >= CELL_SPAN ||
  abs(j1) >= CELL_SPAN ||
  abs(j2) >= CELL_SPAN;
const cellKeys = (b: Box, cell: number, gap: number): number[] => {
  const keys: number[] = [];
  const i1 = floor((b.x1 - gap) / cell);
  const i2 = floor((b.x2 + gap) / cell);
  const j1 = floor((b.y1 - gap) / cell);
  const j2 = floor((b.y2 + gap) / cell);
  if (vast(i1, i2, j1, j2)) {
    return [EVERYWHERE];
  }
  for (let i = i1; i <= i2; i++) {
    for (let j = j1; j <= j2; j++) {
      keys.push(cellKey(i, j));
    }
  }
  return keys;
};
// The cells a thing of several shapes is in, each once.
const cellKeysOf = (boxes: Box[], cell: number, gap: number): number[] =>
  boxes.length === 1
    ? cellKeys(boxes[0], cell, gap)
    : Array.from(new Set(boxes.flatMap((b) => cellKeys(b, cell, gap))));

// The shapes nothing moves, in a grid: the fixed shapes under negative
// numbers, -1 is fixed[0], and the marks after them. A long mark turned off
// the level (a link's line) is entered in the cells along it, not in every
// cell of the box around it. Cells about as big as the largest label at the
// floor.
interface StillGrid {
  cell: number;
  cells: Map<number, number[]>;
}
const stillGrid = (fixed: Shape[], marks: Shape[], cell: number, gap: number): StillGrid => {
  const cells = new Map<number, number[]>();
  const enter = (id: number, shapes: Shape[]) => {
    for (const key of cellKeysOf(shapes.map(shapeBounds), cell, gap)) {
      const list = cells.get(key);
      if (list) {
        list.push(id);
      } else {
        cells.set(key, [id]);
      }
    }
  };
  fixed.forEach((s, k) => enter(-1 - k, [s]));
  marks.forEach((s, k) => enter(-1 - fixed.length - k, alongShape(s, cell)));
  return { cell, cells };
};

// One growth pass (growLabels), each item up to `maxes[k]`. `together` are
// the sizes before any label of a group grew on alone.
function growUpTo<T>(
  items: Array<GrowItem<T>>,
  maxes: number[],
  fixed: Shape[],
  region: Box | null,
  gap: number,
  marks: Shape[],
  still: StillGrid,
  lookReach: () => number
): Growth<T> & { together: number[]; settled: number[] } {
  const sizes = items.map((it) => it.own);
  const spots = items.map((it) => it.start.spot);
  const current = items.map((it) => it.start.shapes);

  // A grid of where every item is now, beside the one of what stays, so
  // each check looks only at what is near.
  const cell = still.cell;
  const cells = new Map<number, Set<number>>();
  // The level box around each shape, worked out when the shape is made and
  // not each time something looks at it.
  const bounds = current.map((shapes) => shapes.map(shapeBounds));
  // When something was last drawn anew in each cell (`drawn`, below), for
  // the sizes that had no room (`failed`, below).
  const changed = new Map<number, number>();
  const enter = (k: number, boxes: Box[], add: boolean) => {
    for (const key of cellKeysOf(boxes, cell, gap)) {
      changed.set(key, drawn);
      let set = cells.get(key);
      if (!set) {
        set = new Set();
        cells.set(key, set);
      }
      if (add) {
        set.add(k);
      } else {
        set.delete(k);
      }
    }
  };
  const fixedShapes = fixed.map((s) => [s]);
  const markShapes = marks.map((s) => [s]);
  const fixedBounds = fixedShapes.map((shapes) => shapes.map(shapeBounds));
  const markBounds = markShapes.map((shapes) => shapes.map(shapeBounds));
  const isMark = (id: number) => id < -fixed.length;
  const unmoved = (id: number): Shape[] =>
    id >= 0 ? current[id] : isMark(id) ? markShapes[-1 - fixed.length - id] : fixedShapes[-1 - id];
  const unmovedBounds = (id: number): Box[] =>
    id >= 0 ? bounds[id] : isMark(id) ? markBounds[-1 - fixed.length - id] : fixedBounds[-1 - id];
  // Whether what is entered under `id` is in item k's way: anything but
  // itself; a mark, one that moves included, only when k keeps clear of
  // it; and when k is a mark that moves, only the items that keep clear of it.
  const marked = (id: number) => isMark(id) || (id >= 0 && items[id].mark === true);
  const clears = (k: number, mark: number, moving: boolean) => {
    const of = k >= 0 ? items[k].clearOfMarks : undefined;
    return typeof of === 'function' ? of(mark, moving) : of === true;
  };
  const inWayOf = (id: number, k: number) =>
    id !== k &&
    (items[k].mark
      ? clears(id, k, true)
      : !marked(id) || (isMark(id) ? clears(k, -1 - fixed.length - id, false) : clears(k, id, true)));
  // How many times anything has been drawn anew (tryGrowWith).
  let drawn = 0;
  bounds.forEach((boxes, k) => enter(k, boxes, true));
  // The cells looked at since `looked` was last cleared: the least rectangle
  // of cells round every box looked in and every shape tried, or all of them
  // (`all`) for a box over a vast area.
  const looked = { i1: Infinity, i2: -Infinity, j1: Infinity, j2: -Infinity, all: false };
  const lookedIn = (i1: number, i2: number, j1: number, j2: number) => {
    if (vast(i1, i2, j1, j2)) {
      looked.all = true;
      return;
    }
    looked.i1 = min(looked.i1, i1);
    looked.i2 = max(looked.i2, i2);
    looked.j1 = min(looked.j1, j1);
    looked.j2 = max(looked.j2, j2);
  };
  // What is entered in the cells a box is in, each once, in the order found:
  // `seen` holds the lookup that last found each (the fixed shapes and the
  // marks come before the items in it).
  const before = fixed.length + marks.length;
  const seen = new Int32Array(before + items.length);
  let lookup = 0;
  const nearBox = (b: Box, itemsOnly = false): number[] => {
    const found: number[] = [];
    lookup++;
    const take = (key: number) => {
      const stay = itemsOnly ? undefined : still.cells.get(key);
      if (stay) {
        for (let n = 0; n < stay.length; n++) {
          if (seen[stay[n] + before] !== lookup) {
            seen[stay[n] + before] = lookup;
            found.push(stay[n]);
          }
        }
      }
      const move = cells.get(key);
      if (move) {
        for (const id of move) {
          if (seen[id + before] !== lookup) {
            seen[id + before] = lookup;
            found.push(id);
          }
        }
      }
    };
    // The cells the box is in, as cellKeys lists them, then what is everywhere.
    const i1 = floor((b.x1 - gap) / cell);
    const i2 = floor((b.x2 + gap) / cell);
    const j1 = floor((b.y1 - gap) / cell);
    const j2 = floor((b.y2 + gap) / cell);
    lookedIn(i1, i2, j1, j2);
    if (vast(i1, i2, j1, j2)) {
      new Set([...(itemsOnly ? [] : still.cells.keys()), ...cells.keys()]).forEach(take);
      return found;
    }
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        take(cellKey(i, j));
      }
    }
    take(EVERYWHERE);
    return found;
  };
  const near = (boxes: Box[]): number[] =>
    boxes.length === 1 ? nearBox(boxes[0]) : Array.from(new Set(boxes.flatMap((b) => nearBox(b))));
  const meets = (a: Box, b: Box) => a.x1 < b.x2 + gap && b.x1 < a.x2 + gap && a.y1 < b.y2 + gap && b.y1 < a.y2 + gap;
  const clash = (a: Shape[], b: Shape[]) => a.some((s) => b.some((o) => shapesOverlap(s, o, gap)));

  // Whether `moved` (item index to its new shapes) can be drawn: each clear
  // of everything that is not moving, of each other, and inside the region.
  const fits = (moved: Map<number, Shape[]>, movedBounds: Map<number, Box[]>): boolean => {
    for (const [k, shapes] of moved) {
      // A label already cut off by the map's edge at its own size is too
      // when it grows: it stays as it is.
      if (region && !items[k].mark && !shapes.every((s) => shapeInside(s, region))) {
        return false;
      }
      const inIts = (other: number) => inWayOf(other, k) && clash(shapes, moved.get(other) ?? unmoved(other));
      if (near(movedBounds.get(k)!).some(inIts)) {
        return false;
      }
      for (const other of moved.keys()) {
        if (inIts(other)) {
          return false;
        }
      }
    }
    return true;
  };

  const sameShapes = (a: Shape[], b: Shape[]) =>
    a.length === b.length &&
    a.every((s, i) => (['cx', 'cy', 'hw', 'hh', 'ux', 'uy'] as const).every((f) => s[f] === b[i][f]));
  // What is around item `self` (Around): where it now is, but for what has
  // `moved`, and leaving out what is `pending`, still to be placed.
  const aroundOf =
    (
      self: number,
      moved: Map<number, Shape[]>,
      movedBounds: Map<number, Box[]>,
      pending: ReadonlySet<number>
    ): Around =>
    (b, of, itemsOnly) => {
      const found: Shape[] = [];
      // Whether the one being looked at is in its way, when that is asked.
      let looked = self;
      const inWay = () => inWayOf(looked, self);
      const look = (i: number) => {
        if (pending.has(i)) {
          return;
        }
        looked = i;
        const shapes = moved.get(i) ?? unmoved(i);
        if (of ? i !== self && of(i < 0 ? -1 : i, inWay, shapes) : inWay()) {
          const boxes = movedBounds.get(i) ?? unmovedBounds(i);
          for (let n = 0; n < shapes.length; n++) {
            if (meets(boxes[n], b)) {
              found.push(shapes[n]);
            }
          }
        }
      };
      // What is near, each once, then what has moved and was not among it:
      // `seen` says which were, unless another lookup has run since. Not
      // by searching the list for each that moved: a node that grows moves
      // every label it carries, and a hub carries hundreds.
      const nearby = nearBox(b, itemsOnly);
      const stamp = lookup;
      nearby.forEach(look);
      const near = lookup === stamp ? undefined : new Set(nearby);
      const rest: number[] = [];
      moved.forEach((_, i) => {
        if (near ? !near.has(i) : seen[i + before] !== stamp) {
          rest.push(i);
        }
      });
      rest.forEach(look);
      return found;
    };
  // tryGrow (below), with the items carried in `stays` left where they are:
  // true or false as tryGrow, or the item carried that could not be placed
  // again. `inOrder`: each of `ks` is placed clear of all the others of it,
  // those still to be placed where they are now too. `dry`: nothing is
  // drawn, only asked.
  const tryGrowWith = (
    ks: number[],
    size: number,
    alone: boolean,
    stays: Set<number>,
    onlyStaying: boolean,
    { inOrder = false, dry = false } = {}
  ): boolean | number | typeof NO_ROOM => {
    const moved = new Map<number, Shape[]>();
    const movedBounds = new Map<number, Box[]>();
    const movedSpots = new Map<number, T>();
    const move = (k: number, placed: Placement<T>) => {
      moved.set(k, placed.shapes);
      const boxes = placed.shapes.map(shapeBounds);
      movedBounds.set(k, boxes);
      for (const b of boxes) {
        lookedIn(
          floor((b.x1 - gap) / cell),
          floor((b.x2 + gap) / cell),
          floor((b.y1 - gap) / cell),
          floor((b.y2 + gap) / cell)
        );
      }
      movedSpots.set(k, placed.spot);
    };
    // The items of `ks` still to be placed. Each is placed clear of the
    // ones placed before it, where they now are, and those still to be
    // placed are in nobody's way where they still are: a label is not
    // refused a size for another label of its link that is about to move
    // out of its way (fits, below, has the last word on where they all end).
    const pending = new Set<number>(inOrder ? [] : ks);
    const around = (self: number) => aroundOf(self, moved, movedBounds, pending);
    for (const k of ks) {
      pending.delete(k);
      const placed = items[k].place(size, around(k), alone, stays);
      if (!placed || placed === NO_ROOM) {
        // The first of them, with none of the others in its way yet.
        return placed === NO_ROOM && k === ks[0] ? NO_ROOM : false;
      }
      move(k, placed);
    }
    for (const k of ks) {
      for (const c of items[k].carries ?? []) {
        if (ks.includes(c)) {
          continue;
        }
        const at = moved.get(c) ?? current[c];
        const inTheWay = Array.from(moved.entries()).some(([i, shapes]) => i !== c && clash(at, shapes));
        if (!inTheWay) {
          continue;
        }
        if (stays.has(c)) {
          return false;
        }
        const again = items[c].place(sizes[c], around(c), false, new Set(ks));
        if (!again || again === NO_ROOM) {
          return moved.has(c) ? false : c;
        }
        // One that stays where it is has not moved: it adds no overlap.
        if (!moved.has(c) && sameShapes(again.shapes, current[c])) {
          continue;
        }
        move(c, again);
      }
    }
    if (!fits(moved, movedBounds) || (onlyStaying && stays.size === 0)) {
      return false;
    }
    if (dry) {
      return true;
    }
    drawn++;
    for (const [i, shapes] of moved) {
      enter(i, bounds[i], false);
      current[i] = shapes;
      bounds[i] = movedBounds.get(i)!;
      enter(i, bounds[i], true);
      spots[i] = movedSpots.get(i)!;
    }
    for (const k of ks) {
      sizes[k] = size;
    }
    return true;
  };

  // Whether an item carried that has nowhere to go out of the way of what
  // grows stays where it is (`stays`), and what grows is placed again with
  // it in its way: only last of all, below. Before that, the items held
  // back for one (`heldByCarried`) do not grow. And then one grows only
  // that way until it has (`grewPast`): room it finds there otherwise it
  // did not have while everything grew, and the labels it carries would be
  // moved where they were not (a node's value label past its link's colour
  // split, #722).
  let carriedStay = false;
  const heldByCarried = new Set<number>();
  const grewPast = new Set<number>();
  // The sizes each unit had no room for, by the first of its items and by
  // the way it was tried, with the cells looked at then: until something is
  // drawn anew in one of them it has no room for that size again (#722). A
  // step with no room is followed by smaller ones between it and the last,
  // many of them tried at the step before; and the phases below try a label
  // that something holds at every level.
  interface NoRoom {
    drawn: number;
    reach: number;
    cells: typeof looked;
    /** The item carried that had nowhere to go, where that was why. */
    stuck?: number;
  }
  const failed = new Map<number, Map<string, NoRoom>>();
  // The least size an item was found to have no room for (NO_ROOM): it has
  // none for a larger one either, nor with more in its way than it had
  // (`held`): 0, nothing of its group; 1, tried alone, the rest of its
  // group; 2, the one item it carries as well, which stays.
  const noRoomFrom = new Map<number, { size: number; held: number; was: NoRoom }>();
  const onlyPast = (ks: number[]): boolean =>
    carriedStay && ks.length === 1 && items[ks[0]].carries?.length === 1 && !grewPast.has(ks[0]);
  const heldBy = (ks: number[]): number => (ks.length > 1 ? 0 : onlyPast(ks) ? 2 : 1);
  // Whether the last size tried (tryGrow) had no room in that way.
  let noneAtAll = false;
  const lookAnew = () => {
    looked.i1 = looked.j1 = Infinity;
    looked.i2 = looked.j2 = -Infinity;
    looked.all = false;
  };
  const stillNoRoom = ({ drawn: then, reach, cells: { i1, i2, j1, j2, all } }: NoRoom): boolean => {
    if (!growthShortCuts.on || reach !== lookReach()) {
      return false;
    }
    if (then === drawn) {
      return true;
    }
    if (all || (changed.get(EVERYWHERE) ?? 0) > then) {
      return false;
    }
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        if ((changed.get(cellKey(i, j)) ?? 0) > then) {
          return false;
        }
      }
    }
    return true;
  };
  const hasNoRoom = (ks: number[], size: number): boolean =>
    ks.some((k) => {
      const from = noRoomFrom.get(k);
      return from !== undefined && size >= from.size && heldBy(ks) >= from.held && stillNoRoom(from.was);
    });
  // Whether the first of `ks` has no room at `size`, nor at any larger one.
  const noRoomAtAll = (ks: number[], size: number, alone: boolean): boolean => {
    if (hasNoRoom(ks, size)) {
      return true;
    }
    const reach = lookReach();
    lookAnew();
    // With nothing moved, and none of the others of `ks` in its way.
    const [k] = ks;
    const around = aroundOf(k, new Map(), new Map(), new Set(ks));
    if (items[k].place(size, around, alone, new Set(onlyPast(ks) ? items[k].carries : [])) !== NO_ROOM) {
      return false;
    }
    noRoomFrom.set(k, { size, held: heldBy(ks), was: { drawn, reach, cells: { ...looked } } });
    return true;
  };
  // The items `ks` (one, or the items of a group) at `size`, with the items
  // they carry that they now meet placed again: drawn if everything that
  // moved fits, and true; else nothing changes, and false.
  const tryGrow = (ks: number[], size: number, alone: boolean): boolean => {
    noneAtAll = hasNoRoom(ks, size);
    if (noneAtAll) {
      return false;
    }
    const stays = new Set<number>();
    const onlyStaying = carriedStay && !ks.some((k) => grewPast.has(k));
    const wayOf = (staying: boolean) => `${size} ${ks.length} ${alone} ${staying}`;
    const way = `${wayOf(carriedStay)} ${onlyStaying}`;
    let unitFailed = failed.get(ks[0]);
    if (!unitFailed) {
      unitFailed = new Map();
      failed.set(ks[0], unitFailed);
    }
    const was = unitFailed.get(way);
    if (was && stillNoRoom(was)) {
      return false;
    }
    // As it is before: a place tried below can widen it.
    const reach = lookReach();
    lookAnew();
    const noRoom = (stuck?: number) => {
      unitFailed!.set(way, { drawn, reach, cells: { ...looked }, stuck });
      return false;
    };
    if (carriedStay) {
      // What held it back while nothing carried stayed holds it now, if
      // nothing moved since: that one stays, without finding it out again.
      const before = unitFailed.get(`${wayOf(false)} false`);
      if (before?.stuck !== undefined && stillNoRoom(before)) {
        stays.add(before.stuck);
        looked.i1 = before.cells.i1;
        looked.i2 = before.cells.i2;
        looked.j1 = before.cells.j1;
        looked.j2 = before.cells.j2;
        looked.all = before.cells.all;
      } else if (growthShortCuts.on && onlyPast(ks)) {
        // It may grow only past the one item it carries: with no room past
        // that one it has none, whether that one has somewhere to go or not.
        const past = tryGrowWith(ks, size, alone, new Set(items[ks[0]].carries), true, { dry: true });
        if (past !== true) {
          noneAtAll = past === NO_ROOM;
          return noRoom();
        }
      }
    }
    for (;;) {
      let stuck = tryGrowWith(ks, size, alone, stays, onlyStaying);
      // A group that has no room for the step one way may have it the
      // other: each of it placed in turn, clear of the others where they
      // are (value labels on the rack cabling demo, #722).
      if ((stuck === false || (stuck === NO_ROOM && !growthShortCuts.on)) && ks.length > 1) {
        stuck = tryGrowWith(ks, size, alone, stays, onlyStaying, { inOrder: true });
      }
      if (stuck === false || stuck === NO_ROOM) {
        noneAtAll = stuck === NO_ROOM && stays.size === 0;
        return noRoom();
      }
      if (stuck === true) {
        if (stays.size > 0) {
          // And the others of its group grow on with it.
          items.forEach((it, o) => {
            if (ks.includes(o) || (it.group !== undefined && ks.some((k) => items[k].group === it.group))) {
              grewPast.add(o);
            }
          });
        }
        return true;
      }
      if (!carriedStay) {
        ks.forEach((k) => heldByCarried.add(k));
        return noRoom(stuck);
      }
      stays.add(stuck);
    }
  };

  // What grows as one: each item, or the items of a group, in the place of
  // its first.
  const units: number[][] = [];
  const unitOf = new Map<string, number[]>();
  items.forEach((it, k) => {
    const unit = it.group === undefined ? undefined : unitOf.get(it.group);
    if (unit) {
      unit.push(k);
      return;
    }
    const made = [k];
    units.push(made);
    if (it.group !== undefined) {
      unitOf.set(it.group, made);
    }
  });

  const steps = (from: number, to: number) => Math.floor((to - from) / STEP + 1e-9);
  // Whether an item is held to EVEN_SPREAD times the one it is under: until
  // everything else has grown as far as it can.
  let underHolds = true;
  // The largest size, in steps, that still reads as one size with `size`.
  const spreadOf = (size: number) => Math.floor((size * EVEN_SPREAD) / STEP + 1e-9) * STEP;
  // A group grows from its items' own size, as far as the least of them may:
  // to the cap it is given, or (`ownMax`) its own `max`.
  const ownOf = (ks: number[]) => items[ks[0]].own;
  const maxOf = (ks: number[], ownMax = false) => Math.min(...ks.map((k) => (ownMax ? items[k].max : maxes[k])));
  // The step `ks` (a unit, or one item of a group, alone, to `cap` at most)
  // take at `level`: taken, and true; or, with no room for it, the largest
  // size between where they are and the step that fits, and false: they
  // grow no further.
  const takeStep = (ks: number[], level: number, alone = false, cap = Infinity, ownMax = false): boolean => {
    const [own, max, now] = [ownOf(ks), maxOf(ks, ownMax), sizes[ks[0]]];
    // Never past EVEN_SPREAD times the item it is under, which may yet grow,
    // until nothing else grows (underHolds).
    const target = Math.min(
      level === LEVELS ? max : own + steps(0, ((max - own) * level) / LEVELS) * STEP,
      cap,
      ...ks.map((k) => (items[k].under === undefined || !underHolds ? Infinity : spreadOf(sizes[items[k].under!])))
    );
    if (target <= now) {
      return true;
    }
    if (tryGrow(ks, target, alone)) {
      return true;
    }
    let lo = 0;
    let hi = steps(now, target);
    // With no room for the least of the sizes between, for none of them.
    if (growthShortCuts.on && noneAtAll && hi > 2 && noRoomAtAll(ks, now + STEP, alone)) {
      return false;
    }
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (tryGrow(ks, now + mid * STEP, alone)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return false;
  };
  // The items each item of a link is evened out with (`evenIn`), and those
  // that have stopped. One that grew and stopped holds the others to
  // EVEN_SPREAD times its size from then on. Found out only once everything
  // had grown, that took two growths more of a whole map for the last few
  // links of it, and a refresh of 500 nodes nearly twice as long (#722).
  const ofLink = new Map<string, number[]>();
  const evenedOnLink = items.map((it, k) => {
    const among = it.evenIn === undefined ? undefined : evenedWith(it);
    if (among === undefined) {
      return [];
    }
    const all = ofLink.get(among) ?? [];
    ofLink.set(among, all);
    if (!it.confined) {
      all.push(k);
    }
    return all;
  });
  const stoppedItems = new Set<number>();
  const linkCap = (ks: number[]): number => {
    let cap = Infinity;
    for (const k of ks) {
      for (const other of evenedOnLink[k]) {
        if (other !== k && stoppedItems.has(other) && sizes[other] > items[other].own) {
          cap = min(cap, spreadOf(sizes[other]));
        }
      }
    }
    return cap;
  };
  const done = units.map((ks) => !(maxOf(ks) > ownOf(ks)) || ks.some((k) => items[k].own !== ownOf(ks)));
  const stop = (ks: number[], u: number) => {
    done[u] = true;
    ks.forEach((k) => stoppedItems.add(k));
  };
  // The groups that had no room for a step as one.
  const split = units.map(() => false);
  // The items that grow first take their first FIRST_LEVELS steps on their
  // own; then everything grows, a step at a time, from the first level (a
  // step an item has taken already is no step).
  for (const first of [true, false]) {
    for (let level = 1; level <= (first ? FIRST_LEVELS : LEVELS); level++) {
      units.forEach((ks, u) => {
        if (done[u] || (first && items[ks[0]].first !== true)) {
          return;
        }
        if (!takeStep(ks, level, false, linkCap(ks))) {
          stop(ks, u);
          split[u] = ks.length > 1;
        }
      });
    }
  }
  const together = sizes.slice();
  // Then the items of those groups grow on alone, into the room that is
  // left, a step at a time again: each until it has no room for one, and
  // none to more than GROUP_SPREAD times the size of the smallest of the
  // others, so they still read as one size. And what is under one of them
  // grows on with it.
  const capBy = (k: number, ks: number[]): number =>
    Math.floor(
      (Math.min(...ks.filter((other) => other !== k).map((other) => sizes[other])) * GROUP_SPREAD) / STEP + 1e-9
    ) * STEP;
  if (split.some(Boolean)) {
    const stopped = items.map(() => false);
    for (let level = 1; level <= LEVELS; level++) {
      units.forEach((ks, u) => {
        if (!split[u]) {
          if (!done[u] && !takeStep(ks, level, false, linkCap(ks))) {
            stop(ks, u);
          }
          return;
        }
        for (const k of ks) {
          if (!stopped[k] && !takeStep([k], level, true, capBy(k, ks))) {
            stopped[k] = true;
          }
        }
      });
    }
  }
  // Then an item held back by one it carries, that had nowhere to go out of
  // its way, grows on with that one staying where it is (tryGrow): a value
  // label moves on along its link past its port label, by its node, as with
  // the option off, where the port label cannot move and still read with
  // its link (#722). After everything else, so it takes no room anything
  // else grows into, and the size it grows to holds no other label back;
  // an item of a group grows alone, as above, and the others of its group
  // grow on with it.
  const settled = sizes.slice();
  const stuckUnits = units.map((ks) => ks.some((k) => heldByCarried.has(k)));
  if (stuckUnits.some(Boolean)) {
    carriedStay = true;
    const stopped = items.map(() => false);
    for (let level = 1; level <= LEVELS; level++) {
      units.forEach((ks, u) => {
        if (!stuckUnits[u]) {
          return;
        }
        // Each item twice: one of a group may grow on only once another
        // has grown past what it carries, and stops only once it may. One
        // alone stops at the first step it has no room for, as everything
        // does while it grows together (#722).
        for (const k of [...ks, ...ks]) {
          if (
            !stopped[k] &&
            !takeStep([k], level, ks.length > 1, ks.length > 1 ? capBy(k, ks) : Infinity) &&
            (ks.length === 1 || grewPast.has(k))
          ) {
            stopped[k] = true;
          }
        }
      });
    }
    carriedStay = false;
  }
  // Last, what was held to EVEN_SPREAD times the item it is under, or to
  // the cap its kind was evened out to, grows on, a step at a time, as far
  // as it has room, up to its own `max`: everything else has grown as far
  // as it can, so it takes no room any of it grows into. A port label beside
  // a pill held at its own size on a short link (#722) has room more often
  // than not, and was held as small. None grows past EVEN_SPREAD times the
  // smallest that grew of those it is evened out with, as that is at each
  // step, so they still read as one size.
  const held = units.map((ks, u) => !done[u] && ks.some((k) => items[k].under !== undefined));
  if (held.some(Boolean)) {
    underHolds = false;
    for (let level = 1; level <= LEVELS; level++) {
      const least = new Map<string, number>();
      items.forEach((it, k) => {
        const among = evenedWith(it);
        if (among !== undefined && sizes[k] > it.own && !it.confined) {
          least.set(among, Math.min(least.get(among) ?? Infinity, sizes[k]));
        }
      });
      const capOf = (k: number) => {
        const among = evenedWith(items[k]);
        const smallest = among === undefined ? undefined : least.get(among);
        return smallest === undefined ? Infinity : spreadOf(smallest);
      };
      units.forEach((ks, u) => {
        if (held[u] && !done[u] && !takeStep(ks, level, false, Math.min(...ks.map(capOf)), true)) {
          done[u] = true;
        }
      });
    }
  }
  return { sizes, spots, together, settled };
}

/**
 * A uniform grid over a list of boxes (#722): which of them a box might meet,
 * so a label is checked against what is near it rather than every node or
 * label of the map. A pure lookup: `near` gives, in list order, the index of
 * every box whose buckets the query's touch, a superset of the boxes that
 * meet it (bounds that only touch included), so a caller that tests those
 * gets what testing the whole list gives. A box with an edge that is not a
 * finite number, or over a vast area, is in every answer; so is every box
 * when the query is such a box.
 */
export interface BoxIndex {
  near: (query: Box) => number[];
}

/** Grids up to this many buckets a side are bucketed; anything larger is everywhere. */
const INDEX_SPAN = 64;

/** Buckets twice the size of the median box: each box in a few of them. */
const cellFor = (boxes: Box[]): number => {
  const sizes = boxes
    .map((b) => Math.max(b.x2 - b.x1, b.y2 - b.y1))
    .filter((size) => Number.isFinite(size) && size > 0)
    .sort((a, b) => a - b);
  return sizes.length > 0 ? Math.max(1, 2 * sizes[Math.floor(sizes.length / 2)]) : 1;
};

export function boxIndex(boxes: Box[], cell = cellFor(boxes)): BoxIndex {
  const buckets = new Map<number, number[]>();
  const everywhere: number[] = [];
  // Bucket ranges, or null for a box that goes in every answer.
  const span = (b: Box): [number, number, number, number] | null => {
    // An inverted box (x2 < x1, e.g. a negative icon width typed in the
    // editor) has no bucket range: it goes in every answer, as a box with a
    // non-finite edge does, so the lookup stays a superset of the full list.
    if (![b.x1, b.y1, b.x2, b.y2].every(Number.isFinite) || b.x2 < b.x1 || b.y2 < b.y1 || !(cell > 0)) {
      return null;
    }
    const i1 = Math.floor(b.x1 / cell);
    const i2 = Math.floor(b.x2 / cell);
    const j1 = Math.floor(b.y1 / cell);
    const j2 = Math.floor(b.y2 / cell);
    // Keys must stay distinct: i and j within +-2^20 of the origin.
    const fits = (n: number) => Math.abs(n) < 1 << 20;
    if (i2 - i1 >= INDEX_SPAN || j2 - j1 >= INDEX_SPAN || ![i1, i2, j1, j2].every(fits)) {
      return null;
    }
    return [i1, i2, j1, j2];
  };
  const key = (i: number, j: number) => (i + (1 << 20)) * (1 << 21) + (j + (1 << 20));
  boxes.forEach((b, k) => {
    const s = span(b);
    if (!s) {
      everywhere.push(k);
      return;
    }
    for (let i = s[0]; i <= s[1]; i++) {
      for (let j = s[2]; j <= s[3]; j++) {
        const at = key(i, j);
        const list = buckets.get(at);
        if (list) {
          list.push(k);
        } else {
          buckets.set(at, [k]);
        }
      }
    }
  });
  const all = boxes.map((_, k) => k);
  // Which query last saw each box, so a box in several buckets is listed once.
  const seen = new Int32Array(boxes.length);
  let query = 0;
  return {
    near: (q: Box) => {
      // A hair wider, so rounding at a bucket's edge never drops a box.
      const pad = cell * 1e-6;
      const s = span({ x1: q.x1 - pad, y1: q.y1 - pad, x2: q.x2 + pad, y2: q.y2 + pad });
      if (!s) {
        return all;
      }
      query++;
      const found: number[] = [];
      for (const k of everywhere) {
        seen[k] = query;
        found.push(k);
      }
      for (let i = s[0]; i <= s[1]; i++) {
        for (let j = s[2]; j <= s[3]; j++) {
          for (const k of buckets.get(key(i, j)) ?? []) {
            if (seen[k] !== query) {
              seen[k] = query;
              found.push(k);
            }
          }
        }
      }
      return found.sort((a, b) => a - b);
    },
  };
}
