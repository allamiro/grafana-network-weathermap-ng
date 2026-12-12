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

import type { Box } from './utils';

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
  const rx = s.hw * Math.abs(s.ux) + s.hh * Math.abs(s.uy);
  const ry = s.hw * Math.abs(s.uy) + s.hh * Math.abs(s.ux);
  return { x1: s.cx - rx, y1: s.cy - ry, x2: s.cx + rx, y2: s.cy + ry };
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
    return Math.abs(dx) < a.hw + b.hw + gap - 1e-6 && Math.abs(dy) < a.hh + b.hh + gap - 1e-6;
  }
  for (const [ax, ay] of [
    [a.ux, a.uy],
    [-a.uy, a.ux],
    [b.ux, b.uy],
    [-b.uy, b.ux],
  ]) {
    const reach =
      a.hw * Math.abs(a.ux * ax + a.uy * ay) +
      a.hh * Math.abs(-a.uy * ax + a.ux * ay) +
      b.hw * Math.abs(b.ux * ax + b.uy * ay) +
      b.hh * Math.abs(-b.uy * ax + b.ux * ay) +
      gap;
    if (Math.abs(dx * ax + dy * ay) >= reach - 1e-6) {
      return false;
    }
  }
  return true;
};

/**
 * The point along `path` (as a distance along it) nearest `home`, between
 * `lo` and `hi`, where a level rectangle of half-sizes `hw` and `hh` centred
 * on the path meets none of `boxes`, kept `gap` from each. Null when there is
 * none.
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
  // Where along the path each box is in the way: open intervals.
  const blocked: Array<[number, number]> = [];
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0) {
      const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      for (const box of boxes) {
        let near = 0;
        let far = len;
        for (const [p, dir, from, to] of [
          [a.x, d.x, box.x1 - hw - gap, box.x2 + hw + gap],
          [a.y, d.y, box.y1 - hh - gap, box.y2 + hh + gap],
        ]) {
          if (Math.abs(dir) < 1e-12) {
            if (p <= from || p >= to) {
              far = -1;
            }
            continue;
          }
          const [t1, t2] = [(from - p) / dir, (to - p) / dir];
          near = Math.max(near, Math.min(t1, t2));
          far = Math.min(far, Math.max(t1, t2));
        }
        if (near < far) {
          blocked.push([walked + near, walked + far]);
        }
      }
    }
    walked += len;
  }
  blocked.sort((x, y) => x[0] - y[0]);
  const merged: Array<[number, number]> = [];
  for (const [x1, x2] of blocked) {
    const last = merged[merged.length - 1];
    if (last && x1 <= last[1]) {
      last[1] = Math.max(last[1], x2);
    } else {
      merged.push([x1, x2]);
    }
  }
  const inside = (t: number) => merged.some(([x1, x2]) => t > x1 + 1e-6 && t < x2 - 1e-6);
  if (home >= lo && home <= hi && !inside(home)) {
    return home;
  }
  // The nearest free points are the ends of the stretches in the way.
  let best: number | null = null;
  for (const t of [lo, hi, ...merged.flatMap(([x1, x2]) => [x1 - 1e-3, x2 + 1e-3])]) {
    if (t >= lo && t <= hi && !inside(t) && (best === null || Math.abs(t - home) < Math.abs(best - home))) {
      best = t;
    }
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

export interface GrowItem<T> {
  /** Its own font size, and the size it would be drawn in at the floor (never below own). */
  own: number;
  max: number;
  /** Where it is drawn at its own size with the option off. */
  start: Placement<T>;
  /**
   * Where it is drawn at `size`, given what is around it now: `around(box)`
   * gives the shapes of every other item and fixed shape that reach into
   * `box`. Called when it grows, and when an item that carries it grows into
   * it.
   */
  place: (size: number, around: (box: Box) => Shape[]) => Placement<T>;
  /**
   * Items that move out of its way when it grows into them, placed again at
   * their sizes, in this order: a node's labels, a port label's value label.
   */
  carries?: number[];
  /** Its kind (node, value or port label): labels of a kind are evened out together (EVEN_SPREAD). */
  kind?: string;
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
 * a label that grows or moves keeps from everything else.
 */
export function growLabels<T>(items: Array<GrowItem<T>>, fixed: Shape[], region: Box | null, gap: number): Growth<T> {
  // Evened out: the labels of each kind that grew, the smallest of them, and
  // the most any of that kind may be drawn at. Where one is above that, the
  // labels grow again from the start with that cap, so a label held back by
  // its neighbours is not drawn beside one twice its size. Capped, a label
  // can come out smaller than the smallest before, so this repeats with the
  // lower cap; the caps only come down, a few times at most.
  let caps = items.map((it) => it.max);
  let growth = growUpTo(items, caps, fixed, region, gap);
  for (let pass = 0; pass < EVEN_PASSES; pass++) {
    const smallest = new Map<string, number>();
    items.forEach((it, k) => {
      if (it.kind !== undefined && growth.sizes[k] > it.own) {
        smallest.set(it.kind, Math.min(smallest.get(it.kind) ?? Infinity, growth.sizes[k]));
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
    growth = growUpTo(items, caps, fixed, region, gap);
  }
  return growth;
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

// One growth pass (growLabels), each item up to `maxes[k]`.
function growUpTo<T>(
  items: Array<GrowItem<T>>,
  maxes: number[],
  fixed: Shape[],
  region: Box | null,
  gap: number
): Growth<T> {
  const sizes = items.map((it) => it.own);
  const spots = items.map((it) => it.start.spot);
  const current = items.map((it) => it.start.shapes);

  // A grid of where every item is now, so each check looks only at what is
  // near. Cells about as big as the largest label at the floor.
  const largest = Math.max(1, ...maxes);
  const cell = Math.max(16, 4 * largest);
  const cells = new Map<string, Set<number>>();
  const cellKeys = (b: Box): string[] => {
    const keys: string[] = [];
    const [i1, i2] = [Math.floor((b.x1 - gap) / cell), Math.floor((b.x2 + gap) / cell)];
    const [j1, j2] = [Math.floor((b.y1 - gap) / cell), Math.floor((b.y2 + gap) / cell)];
    // A shape spread over a vast area (a bad saved size) is checked against
    // everything rather than listed in every cell.
    if ((i2 - i1 + 1) * (j2 - j1 + 1) > 4096) {
      return ['*'];
    }
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        keys.push(`${i},${j}`);
      }
    }
    return keys;
  };
  const keysOf = (shapes: Shape[]) => Array.from(new Set(shapes.flatMap((s) => cellKeys(shapeBounds(s)))));
  const enter = (k: number, shapes: Shape[], add: boolean) => {
    for (const key of keysOf(shapes)) {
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
  // Fixed shapes are entered under negative numbers: -1 is fixed[0].
  fixed.forEach((s, k) => enter(-1 - k, [s], true));
  current.forEach((shapes, k) => enter(k, shapes, true));
  const nearBox = (b: Box): number[] => {
    const keys = cellKeys(b);
    const found = new Set<number>();
    for (const key of keys.includes('*') ? Array.from(cells.keys()) : [...keys, '*']) {
      cells.get(key)?.forEach((k) => found.add(k));
    }
    return Array.from(found);
  };
  const near = (shapes: Shape[]): number[] => Array.from(new Set(shapes.flatMap((s) => nearBox(shapeBounds(s)))));
  const meets = (a: Box, b: Box) => a.x1 < b.x2 + gap && b.x1 < a.x2 + gap && a.y1 < b.y2 + gap && b.y1 < a.y2 + gap;
  const clash = (a: Shape[], b: Shape[]) => a.some((s) => b.some((o) => shapesOverlap(s, o, gap)));

  // Whether `moved` (item index to its new shapes) can be drawn: each clear
  // of everything that is not moving, of each other, and inside the region.
  const fits = (moved: Map<number, Shape[]>): boolean => {
    for (const [k, shapes] of moved) {
      // A label already cut off by the map's edge at its own size is too
      // when it grows: it stays as it is.
      if (region && !shapes.every((s) => shapeInside(s, region))) {
        return false;
      }
      const others = new Set([...near(shapes), ...moved.keys()]);
      for (const other of others) {
        if (other !== k && clash(shapes, other < 0 ? [fixed[-1 - other]] : (moved.get(other) ?? current[other]))) {
          return false;
        }
      }
    }
    return true;
  };

  // Item k at `size`, with the items it carries that it now meets placed
  // again: drawn if everything that moved fits, and true; else nothing
  // changes, and false.
  const tryGrow = (k: number, size: number): boolean => {
    const moved = new Map<number, Shape[]>();
    const movedSpots = new Map<number, T>();
    const around = (self: number) => (b: Box) => {
      const ids = new Set([...nearBox(b), ...moved.keys()]);
      ids.delete(self);
      return Array.from(ids)
        .flatMap((i) => (i < 0 ? [fixed[-1 - i]] : (moved.get(i) ?? current[i])))
        .filter((s) => meets(shapeBounds(s), b));
    };
    const placed = items[k].place(size, around(k));
    moved.set(k, placed.shapes);
    movedSpots.set(k, placed.spot);
    for (const c of items[k].carries ?? []) {
      const inTheWay = Array.from(moved.entries()).some(([i, shapes]) => i !== c && clash(current[c], shapes));
      if (!inTheWay) {
        continue;
      }
      const again = items[c].place(sizes[c], around(c));
      moved.set(c, again.shapes);
      movedSpots.set(c, again.spot);
    }
    if (!fits(moved)) {
      return false;
    }
    for (const [i, shapes] of moved) {
      enter(i, current[i], false);
      current[i] = shapes;
      enter(i, shapes, true);
      spots[i] = movedSpots.get(i)!;
    }
    sizes[k] = size;
    return true;
  };

  const steps = (from: number, to: number) => Math.floor((to - from) / STEP + 1e-9);
  const done = items.map((it, k) => !(maxes[k] > it.own));
  for (let level = 1; level <= LEVELS; level++) {
    items.forEach((it, k) => {
      if (done[k]) {
        return;
      }
      const target = level === LEVELS ? maxes[k] : it.own + steps(0, ((maxes[k] - it.own) * level) / LEVELS) * STEP;
      if (target <= sizes[k] || tryGrow(k, target)) {
        return;
      }
      // No room at this step: the largest size between where it is and the
      // step that fits, and it grows no further.
      done[k] = true;
      let lo = 0;
      let hi = steps(sizes[k], target);
      const base = sizes[k];
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (tryGrow(k, base + mid * STEP)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
    });
  }
  return { sizes, spots };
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
