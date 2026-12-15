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
// the room around them rather than the first one taking it all, and labels
// of a kind are then kept within EVEN_SPREAD of each other. A label stops
// at the first step it has no room for, at the largest size below that step
// that fits. A node carries the labels at its end of each link with it: as it
// grows they move along their links, out of its way, when they have the room.
// One pass, in a fixed order: the same map always comes out the same.
//
// A link's value labels are a group (#722): they grow together, a step at a
// time, and are drawn at one size while each of them has room for the next
// step. Where one of them has none, anywhere along its part of the link, the
// group stops there. When everything has grown as far as it can that way,
// the labels of such a group grow on alone into the room that is left, each
// as far as it has room: the label at the end of a link with room is not
// held to the size of the one at the end with none, only within EVEN_SPREAD
// of it, so the two still read as one size. A port label is never drawn
// larger than the value label at its end. And a value label
// keeps clear of the marks on the links as well, their arrowheads and the
// point where a link's two colours meet, which a node may cover and a label
// that grows must not. A one-way link's arrowhead moves back from its node
// as that grows: it is a mark its node carries, and the node grows only as
// far as the arrowhead stays clear of the value labels.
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
  if (s.uy === 0 || s.ux === 0 || !(s.hh > 0)) {
    return [shapeBounds(s)];
  }
  const pieces = Math.min(64, Math.max(1, Math.ceil(s.hw / s.hh)));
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
 */
export type Around = (box: Box, of?: (item: number, inWay: () => boolean, shapes: Shape[]) => boolean) => Shape[];

export interface GrowItem<T> {
  /** Its own font size, and the size it would be drawn in at the floor (never below own). */
  own: number;
  max: number;
  /** Where it is drawn at its own size with the option off. */
  start: Placement<T>;
  /**
   * Where it is drawn at `size`, given what is around it now (`around`).
   * Called when it grows, and when an item that carries it grows into it.
   * Null when it has nowhere it may be drawn at that size, whatever room
   * there is: what was growing then does not grow. `alone` when it is an
   * item of a group growing on after its group stopped (see `group`).
   */
  place: (size: number, around: Around, alone: boolean) => Placement<T> | null;
  /**
   * Items that move out of its way when it grows into them, placed again at
   * their sizes, in this order: a node's labels, a value label's port label.
   */
  carries?: number[];
  /** Its kind (node, value or port label): labels of a kind are evened out together (EVEN_SPREAD). */
  kind?: string;
  /**
   * Items of one group (a link's two value labels) grow together, to one
   * size, a step taken by all of them, for as long as all of them have room
   * for it. A group that had no room for a step as one stops there; when
   * everything has grown, each of its items grows on alone, as far as it
   * has room and no further than EVEN_SPREAD times the size of the smallest
   * of the others. They have the same own size.
   */
  group?: string;
  /**
   * Which marks it keeps clear of: all of them (true), none (a node), or
   * those it says. It is asked about a mark by its place in `marks`, or, for
   * a mark that moves (`moving`), by that item's place in the list.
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
   * An item earlier in the list that it is never drawn larger than: a port
   * label, the value label at its end.
   */
  under?: number;
}

export interface Growth<T> {
  sizes: number[];
  spots: T[];
}

/** Sizes are tried in steps of this many map units, as the floor is worked out. */
const STEP = 0.25;
/** How many steps everything grows in together. */
export const LEVELS = 8;

/**
 * The size and spot each item is drawn at (see the top of this file).
 * `fixed` are shapes nothing may grow into (✕ badges); `region` is the part
 * of the map on screen, null for no edge; `gap` is the room, in map units,
 * a label that grows or moves keeps from everything else. `marks` are shapes
 * only the items that say so keep clear of (clearOfMarks): the arrowheads
 * and colour splits of the links, and their lines.
 */
export function growLabels<T>(
  items: Array<GrowItem<T>>,
  fixed: Shape[],
  region: Box | null,
  gap: number,
  marks: Shape[] = []
): Growth<T> {
  // Evened out: the labels of each kind that grew, the smallest of them, and
  // the most any of that kind may be drawn at. Where one is above that, the
  // labels grow again from the start with that cap, so a label held back by
  // its neighbours is not drawn beside one twice its size. Capped, a label
  // can come out smaller than the smallest before, so this repeats with the
  // lower cap; the caps only come down, a few times at most.
  // The smallest is of the sizes the labels grew to together: what a label
  // of a group grew on alone after that is within EVEN_SPREAD of the rest of
  // its group, and holds no other label back.
  let caps = items.map((it) => it.max);
  // The shapes that stay where they are, in the grid every pass looks them
  // up in: entered once, not once a pass.
  const still = stillGrid(fixed, marks, Math.max(16, 4 * Math.max(1, ...caps)), gap);
  let growth = growUpTo(items, caps, fixed, region, gap, marks, still);
  for (let pass = 0; pass < EVEN_PASSES; pass++) {
    const smallest = new Map<string, number>();
    items.forEach((it, k) => {
      if (it.kind !== undefined && growth.together[k] > it.own) {
        smallest.set(it.kind, Math.min(smallest.get(it.kind) ?? Infinity, growth.together[k]));
      }
    });
    const lower = items.map((it, k) => {
      const least = it.kind === undefined ? undefined : smallest.get(it.kind);
      const cap = least === undefined ? caps[k] : Math.floor((least * EVEN_SPREAD) / STEP + 1e-9) * STEP;
      return Math.max(it.own, Math.min(caps[k], cap));
    });
    if (growth.sizes.every((size, k) => size <= lower[k])) {
      break;
    }
    caps = lower;
    growth = growUpTo(items, caps, fixed, region, gap, marks, still);
  }
  return { sizes: growth.sizes, spots: growth.spots };
}

/** How many times at most the labels grow again to even them out. */
const EVEN_PASSES = 3;

/**
 * Within a kind of label, none is drawn larger than this many times the
 * smallest of that kind that grew (and never past the floor). 1.25: labels
 * of a kind then read as one size, a little larger where there is room,
 * rather than some at twice the size of their neighbours; 1.5 still left a
 * busy map's value labels looking mismatched. On a map with room, every
 * label reaches the floor, the smallest is the floor, and the cap changes
 * nothing.
 */
export const EVEN_SPREAD = 1.25;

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
  still: StillGrid
): Growth<T> & { together: number[] } {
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
  const enter = (k: number, boxes: Box[], add: boolean) => {
    for (const key of cellKeysOf(boxes, cell, gap)) {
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
  bounds.forEach((boxes, k) => enter(k, boxes, true));
  // What is entered in the cells a box is in, each once, in the order found:
  // `seen` holds the lookup that last found each (the fixed shapes and the
  // marks come before the items in it).
  const before = fixed.length + marks.length;
  const seen = new Int32Array(before + items.length);
  let lookup = 0;
  const nearBox = (b: Box): number[] => {
    const found: number[] = [];
    lookup++;
    const take = (key: number) => {
      const stay = still.cells.get(key);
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
    if (vast(i1, i2, j1, j2)) {
      new Set([...still.cells.keys(), ...cells.keys()]).forEach(take);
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
    boxes.length === 1 ? nearBox(boxes[0]) : Array.from(new Set(boxes.flatMap(nearBox)));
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
      const others = new Set([...near(movedBounds.get(k)!), ...moved.keys()]);
      for (const other of others) {
        if (inWayOf(other, k) && clash(shapes, moved.get(other) ?? unmoved(other))) {
          return false;
        }
      }
    }
    return true;
  };

  const sameShapes = (a: Shape[], b: Shape[]) =>
    a.length === b.length &&
    a.every((s, i) => (['cx', 'cy', 'hw', 'hh', 'ux', 'uy'] as const).every((f) => s[f] === b[i][f]));
  // The items `ks` (one, or the items of a group) at `size`, with the items
  // they carry that they now meet placed again: drawn if everything that
  // moved fits, and true; else nothing changes, and false.
  const tryGrow = (ks: number[], size: number, alone: boolean): boolean => {
    const moved = new Map<number, Shape[]>();
    const movedBounds = new Map<number, Box[]>();
    const movedSpots = new Map<number, T>();
    const move = (k: number, placed: Placement<T>) => {
      moved.set(k, placed.shapes);
      movedBounds.set(k, placed.shapes.map(shapeBounds));
      movedSpots.set(k, placed.spot);
    };
    // The items of `ks` still to be placed. Each is placed clear of the
    // ones placed before it, where they now are, and those still to be
    // placed are in nobody's way where they still are: a label is not
    // refused a size for another label of its link that is about to move
    // out of its way (fits, below, has the last word on where they all end).
    const pending = new Set<number>(ks);
    const around =
      (self: number): Around =>
      (b, of) => {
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
        // What is near, each once, then what has moved and was not among it.
        const nearby = nearBox(b);
        nearby.forEach(look);
        moved.forEach((_, i) => !nearby.includes(i) && look(i));
        return found;
      };
    for (const k of ks) {
      pending.delete(k);
      const placed = items[k].place(size, around(k), alone);
      if (!placed) {
        return false;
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
        const again = items[c].place(sizes[c], around(c), false);
        if (!again) {
          return false;
        }
        // One that stays where it is has not moved: it adds no overlap.
        if (!moved.has(c) && sameShapes(again.shapes, current[c])) {
          continue;
        }
        move(c, again);
      }
    }
    if (!fits(moved, movedBounds)) {
      return false;
    }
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
  // A group grows from its items' own size, as far as the least of them may.
  const ownOf = (ks: number[]) => items[ks[0]].own;
  const maxOf = (ks: number[]) => Math.min(...ks.map((k) => maxes[k]));
  // The step `ks` (a unit, or one item of a group, alone, to `cap` at most)
  // take at `level`: taken, and true; or, with no room for it, the largest
  // size between where they are and the step that fits, and false: they
  // grow no further.
  const takeStep = (ks: number[], level: number, alone = false, cap = Infinity): boolean => {
    const [own, max, now] = [ownOf(ks), maxOf(ks), sizes[ks[0]]];
    // Never past the item it is under, which may yet grow.
    const target = Math.min(
      level === LEVELS ? max : own + steps(0, ((max - own) * level) / LEVELS) * STEP,
      cap,
      ...ks.map((k) => (items[k].under === undefined ? Infinity : sizes[items[k].under!]))
    );
    if (target <= now || tryGrow(ks, target, alone)) {
      return true;
    }
    let lo = 0;
    let hi = steps(now, target);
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
  const done = units.map((ks) => !(maxOf(ks) > ownOf(ks)) || ks.some((k) => items[k].own !== ownOf(ks)));
  // The groups that had no room for a step as one.
  const split = units.map(() => false);
  for (let level = 1; level <= LEVELS; level++) {
    units.forEach((ks, u) => {
      if (!done[u] && !takeStep(ks, level)) {
        done[u] = true;
        split[u] = ks.length > 1;
      }
    });
  }
  const together = sizes.slice();
  // Then the items of those groups grow on alone, into the room that is
  // left, a step at a time again: each until it has no room for one, and
  // none to more than EVEN_SPREAD times the size of the smallest of the
  // others, so they still read as one size. And what is under one of them
  // grows on with it.
  if (split.some(Boolean)) {
    const stopped = items.map(() => false);
    const capBy = (k: number, ks: number[]): number =>
      Math.floor(
        (Math.min(...ks.filter((other) => other !== k).map((other) => sizes[other])) * EVEN_SPREAD) / STEP + 1e-9
      ) * STEP;
    for (let level = 1; level <= LEVELS; level++) {
      units.forEach((ks, u) => {
        if (!split[u]) {
          if (!done[u] && !takeStep(ks, level)) {
            done[u] = true;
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
  return { sizes, spots, together };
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
