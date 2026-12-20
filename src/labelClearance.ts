// Link labels keep clear of what would hide them or be hidden by them (#722).
//
// A link's value labels (pills) and port labels are laid out first as they
// always were: a pill a set way along its half of the link, moved off its own
// node (#476); a port label beside the line at its node, moved off any pill
// (#480). That spot is the label's home. This step then looks at every label
// at home, and moves only those that have a problem there:
//
// - under a node's box or icon (nodes are drawn over the labels);
// - on another label;
// - on the arrowhead of another link;
// - on the line of another link. For a port label, bare text, any line
//   through it. For a pill, which is opaque and drawn over the lines, only a
//   line that runs along it (within ALONG_DEGREES of its own link: a parallel
//   neighbour, whose line the pill would seem to sit on), not one that just
//   crosses it: a crossing hides nothing of the value, and in a mesh no
//   pill would have a clear spot.
//
// A label with none of these stays exactly where it is. One that has to move
// goes the least distance to a spot clear of all of them, inside the map:
// along its own link first, then sideways off it (a step across costs
// ACROSS_COST times a step along). A pill never goes further across than it
// takes to sit beside its own line.
//
// A port label is bare text, read as the label of the line it is nearest.
// It keeps beside its line, on either side of it and anywhere along its
// stretch, before it is lifted off the line at all, and is then lifted the
// least that is clear. It never crosses another link's line to get clear,
// never takes a spot as near another link's line or arrowhead as its own
// line, and is never lifted over another label (over its own link's it may
// stay as far off the line as it is laid out, no further). With no such
// spot it stays where it is laid out.
//
// With no clear spot that near, a pill may go further (`far`, `farRanges`):
// on over its own arrowhead to the end of its half of the link, and, on a
// link too short to hold it, out beside the node the link ends under. With
// no clear spot at all, a label takes the spot near home it overlaps least,
// where being under a node or on a label counts COVERED_COST times being
// crossed by a line, if that is better than home; otherwise it stays home.
// It never takes a spot that covers more of an earlier label than its home
// does, or that is further under a node. Never worse than before, never off
// the map or across another link.
//
// A second look (#722, clearLabelsAgain). The panel clears the port labels
// once more where they ended up, for the ones that still have a problem
// there, and those take a clear spot or none (`clearOnly`): no spot that
// only overlaps less, and none on the home of a label still to come. Such a
// label looks further than it did the first time, as far as it is given to
// go (`far`, `farRanges`: the panel says how far, see clearPortLabels), and
// may then be drawn beyond its own link's value label, where the first look
// stops at it; always by its own line, as above, and more strictly: with no
// label of another link between it and its line at any distance, and
// clearly nearer its own line than any other (AGAIN_NEARER_PX). And a label
// that was lifted off its line for something that is no longer there comes
// straight back toward the line (`back`), as far as is clear. This look is
// given a tenth of the looking a pass is (againBudget), and a label it has
// nothing left for stays where it is.
//
// Who moves: labels are taken in the order given (the panel gives every pill
// in link order, A before Z, then every port label the same way). A label
// keeps clear of the labels before it where they ended up, and prefers a
// spot clear of the homes of the labels after it, so that those can stay;
// with no such spot it takes one that is only clear of the ones before it,
// and the later label moves in its turn. So an earlier link's label never
// moves for a later one's, a Z label yields to its link's A label, and a
// port label yields to a pill.
//
// One pass, in that order: the same map, sizes and texts give the same spots
// every time. What a pass found may be kept for the next (ClearMemo), which
// then looks again only for the labels that are not as they were or do not
// meet what they met; it gives exactly the spots a pass without it gives. A
// move is the least that clears the label, so a pill that grows by a
// character moves on by about that much; it does not jump. (The panel
// measures a pill with every digit as wide as a 0, so a refresh that only
// changes digits moves nothing.)
//
// Things are looked up in grids of buckets, and the looking is counted. No
// label may look for longer than LABEL_WORK, so one with nowhere to go does
// not use up what the others need, and the wider looking of a pass stops at
// workBudget, which grows with the number of labels: a link late in the
// list is looked at as an early one is, however many links the map has.
// Only a map so crowded that its labels cost a thousand tests each, on
// average over all of them, reaches that bound; a label past it is still
// tried along its link and straight across it (a port label: beside its
// line and straight off it), which is where most labels find their spot,
// and only the wider search and the least-overlap spot are left out.

import { Shape, shapeBounds, shapesOverlap } from './labelGrowth';
import type { Box } from './utils';

export interface Point {
  x: number;
  y: number;
}

/** A line within this many degrees of a pill's own link runs along the pill. */
export const ALONG_DEGREES = 30;
/** An overlap no deeper than this is a touch, not a problem (px). */
export const TOUCH = 0.5;
/** What a moved label keeps between itself and everything else (px). */
export const GAP = 1;
/** A step across the link costs this many steps along it. */
export const ACROSS_COST = 2;
/**
 * With no clear spot, a label takes the one it overlaps least; there, being
 * under a node or on another label (neither can be read) counts this many
 * times being crossed by a line (both still can).
 */
export const COVERED_COST = 3;
// The side of a bucket of the grids things are looked up in (px).
const CELL = 64;
/**
 * How much looking for a spot one label may do, in tests of the label against
 * one thing in its way. Finding which labels have a problem is not counted:
 * that is one look-up a label. A label with room spends a few hundred; one
 * with nowhere to go stops here, takes the best spot it has found or stays,
 * and leaves the rest of the pass to the other labels.
 */
export const LABEL_WORK = 5000;
/** The least looking a pass may do, however few labels there are. */
export const WORK_BUDGET = 20000;
/** What a pass may do for each label there is, on average over all of them. */
export const WORK_PER_LABEL = 1000;
/**
 * How much looking for spots one pass over `count` labels may do. It grows
 * with the number of labels, so a larger map is not cut short where a
 * smaller one is not, and the labels of the last links are reached as those
 * of the first are.
 */
export const workBudget = (count: number): number => Math.max(WORK_BUDGET, WORK_PER_LABEL * count);
/**
 * The second look (clearLabelsAgain) is given less: this much looking for one
 * label, and a tenth of what a pass may do for each label there is. Its
 * labels have been looked for once, and most of those with no spot then have
 * none now. One it has nothing left for is not looked for: it stays.
 */
export const AGAIN_WORK = 1000;
export const AGAIN_PER_LABEL = 100;
export const againBudget = (count: number): number => Math.max(WORK_BUDGET, AGAIN_PER_LABEL * count);
/**
 * A spot the second look finds is clearly nearer the label's own line than
 * any other link's: nearer by this many px, or by this share of its own
 * distance when that is more. A label it takes past its own link's value
 * label is often some way off its line, and one as near another link's line
 * as its own is read with either (#722).
 */
export const AGAIN_NEARER_PX = 5;
export const AGAIN_NEARER_SHARE = 0.15;

/**
 * What a pass found for each label, kept for the next pass: the panel clears
 * the labels again when a move leaves a label worse off, with a few of them
 * held, and again when the map changes. A label that is as it was, and meets
 * exactly what it met before (the same things, the same labels in the same
 * places) with as much looking allowed, has the spot it had, with no looking.
 * Everything is told apart by its numbers, not by which object it is, so a
 * pass is the one a pass without this gives, whatever was drawn before.
 * Only what the pass just before found is taken (`when`): what is as it was
 * is as that pass had it, and a label it did not look at may have met
 * something else when it was last looked at (#722).
 *
 * A pass may be given a second one to look in (`also`, clearLabels): what a
 * pass of another layout of the same labels found, for the labels that are
 * and meet there exactly what they do here; again only what its last pass
 * found. Nothing is written to it, and what it knows is counted as looked
 * for (`work`), so the count is the one the pass has without it; `spared`
 * is how much of that was not done.
 */
export interface ClearMemo {
  region: number[];
  things: number[][];
  labels: number[][];
  found: Array<{ met: number[]; spot: Spot | null; spent: number; allowed: number } | undefined>;
  /** The looking done so far, in every pass, not counting what was known. */
  work: number;
  /** The looking the last pass came to, what was known counted as when it was found: what a pass without this does. */
  pass: number;
  /** Of `work`, the looking that was not done: found in the second memo of a pass (`also`). */
  spared: number;
  /** How many passes it has been through, and for each label the pass that found what `found` has. */
  passes: number;
  when: number[];
}
export const clearMemo = (): ClearMemo => ({
  region: [],
  things: [],
  labels: [],
  found: [],
  work: 0,
  pass: 0,
  spared: 0,
  passes: 0,
  when: [],
});
/** What a pass found, to go on from in the passes after it while it is kept as it is. */
export const memoFrom = (memo: ClearMemo): ClearMemo => ({
  region: memo.region,
  things: memo.things.slice(),
  labels: memo.labels.slice(),
  found: memo.found.slice(),
  work: 0,
  pass: memo.pass,
  spared: 0,
  passes: memo.passes,
  when: memo.when.slice(),
});
const KINDS = ['node', 'line', 'arrow', 'label'];
const thingNumbers = (o: Obstacle): number[] => {
  const s = o.shape;
  const out = [KINDS.indexOf(o.kind), o.link ?? -1, o.soft ? 1 : 0, s.cx, s.cy, s.hw, s.hh, s.ux, s.uy];
  for (const p of o.outline ?? []) {
    out.push(p.x, p.y);
  }
  return out;
};
const labelNumbers = (l: Label): number[] => {
  const out = [
    l.kind === 'value' ? 0 : 1,
    l.fixed ? 1 : 0,
    l.staysOnItsSide ? 1 : 0,
    l.link,
    l.hw,
    l.hh,
    l.ux,
    l.uy,
    l.at,
    l.lo,
    l.hi,
    l.across,
    l.far?.[0] ?? NaN,
    l.far?.[1] ?? NaN,
    l.path.length,
    l.ranges.length,
    l.clearOnly ? 1 : 0,
    l.back ?? NaN,
  ];
  for (const p of l.path) {
    out.push(p.x, p.y);
  }
  for (const [from, to] of [...l.ranges, ...(l.farRanges ?? [])]) {
    out.push(from, to);
  }
  return out;
};
const sameNumbers = (a: number[] | undefined, b: number[]): boolean =>
  a !== undefined && a.length === b.length && a.every((v, k) => Object.is(v, b[k]));

/** Something on the map a label keeps clear of. */
export interface Obstacle {
  kind: 'node' | 'line' | 'arrow' | 'label';
  /** Its box: a node's box or icon, a stretch of a line as wide as its stroke, the box round an arrowhead, a label. */
  shape: Shape;
  /** An arrowhead's own outline: what a label at home is tested against. */
  outline?: Point[];
  /** The link a line or an arrowhead is part of; a VIA chain's segments share one. */
  link?: number;
  /** Not a problem for a label at home, but a moved label takes a spot clear of it when there is one. */
  soft?: boolean;
}

/** A label, where it is laid out, and where else it may be drawn. */
export interface Label {
  kind: 'value' | 'port';
  /**
   * It stays where it is laid out whatever is in its way, and every other
   * label keeps clear of it there, the ones placed before it too.
   */
  fixed?: boolean;
  /** Its own link, whose lines and arrowheads are never in its way. */
  link: number;
  /** Half its width and height, and the unit vector its width runs along. */
  hw: number;
  hh: number;
  ux: number;
  uy: number;
  /** The line its point slides along, where on it the point is (a distance along it), and how far it may go. */
  path: Point[];
  at: number;
  lo: number;
  hi: number;
  /**
   * How far its point may go when it has no clear spot within [lo, hi]: a
   * pill, which stops short of its own arrowhead, may then cover it, the
   * value being worth more than the arrow.
   */
  far?: [number, number];
  /** And the stretches across it may then be drawn at: a pill on a link too short to hold it, beside the node the link ends under. */
  farRanges?: Array<[number, number]>;
  /**
   * How far its centre is from its point, to the left of the path's direction
   * as drawn on screen (y down; negative: to the right), and the stretches of
   * that distance it may be drawn at instead ([from, to], from <= to). Off
   * its own distance it slides along the piece of `path` its point is on.
   */
  across: number;
  ranges: Array<[number, number]>;
  /**
   * A port label is read as the label of the line it is by. It does not
   * cross another link's line to reach a spot, nor take one that is as near
   * another link's line as its own; and it keeps beside its line, at the end
   * of a stretch of `ranges` nearest it, on either side and anywhere along,
   * before it is lifted further off it. Lifted, it has no label of another
   * link between it and its line, and none of its own link's once it is
   * further off the line than it is laid out (`across`). Looking further
   * (`far`, `farRanges`) it may have its own link's labels between at any
   * distance, and is tried along its line at each distance it is tried at
   * beside it: the nearest end of each stretch of `ranges` and `farRanges`,
   * and its own.
   */
  staysOnItsSide?: boolean;
  /**
   * It takes a spot that is clear of everything, of what it would only
   * avoid too, or stays where it is laid out: never the spot it overlaps
   * least. A port label (`staysOnItsSide`) takes one only with no label of
   * another link between it and its line at any distance, and clearly
   * nearer its own line than another link's (AGAIN_NEARER_PX).
   */
  clearOnly?: boolean;
  /**
   * The distance across it starts at, when it is laid out further off its
   * line than that. With no problem where it is, it comes straight back
   * toward its line, to the spot nearest `back` that is clear of everything,
   * when that is more than its own height nearer; with one, it is looked
   * for as any label is.
   */
  back?: number;
}

/** Where a label that moved is drawn: its point along its path, its distance across, its centre. */
export interface Spot {
  at: number;
  across: number;
  centre: Point;
}

const corners = (s: Shape): Point[] => {
  const [ax, ay] = [s.ux * s.hw, s.uy * s.hw];
  const [bx, by] = [-s.uy * s.hh, s.ux * s.hh];
  return [
    { x: s.cx - ax - bx, y: s.cy - ay - by },
    { x: s.cx + ax - bx, y: s.cy + ay - by },
    { x: s.cx + ax + bx, y: s.cy + ay + by },
    { x: s.cx - ax + bx, y: s.cy - ay + by },
  ];
};

/**
 * How deep two convex outlines overlap: the least their spans overlap along
 * the normal of any side of either (separating axes), 0 when they are apart
 * or only touch.
 */
export const overlapDepth = (a: Point[], b: Point[]): number => {
  let depth = Infinity;
  for (let side = 0; side < 2; side++) {
    const poly = side === 0 ? a : b;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len === 0) {
        continue;
      }
      const nx = -(q.y - p.y) / len;
      const ny = (q.x - p.x) / len;
      let a1 = Infinity;
      let a2 = -Infinity;
      let b1 = Infinity;
      let b2 = -Infinity;
      for (let k = 0; k < a.length; k++) {
        const d = a[k].x * nx + a[k].y * ny;
        a1 = d < a1 ? d : a1;
        a2 = d > a2 ? d : a2;
      }
      for (let k = 0; k < b.length; k++) {
        const d = b[k].x * nx + b[k].y * ny;
        b1 = d < b1 ? d : b1;
        b2 = d > b2 ? d : b2;
      }
      const d = Math.min(a2, b2) - Math.max(a1, b1);
      if (d <= 0) {
        return 0;
      }
      depth = Math.min(depth, d);
    }
  }
  return depth === Infinity ? 0 : depth;
};

/**
 * How deep two rectangles overlap: the shortest move along a side of either
 * that pulls them apart, 0 when they are apart or only touch. Above zero
 * exactly where overlapDepth of their outlines is, and never less than it
 * (more where one reaches right across the other); no outlines are made.
 */
export const shapeDepth = (a: Shape, b: Shape): number => {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  let along = a.ux * b.ux + a.uy * b.uy;
  let cross = a.ux * b.uy - a.uy * b.ux;
  along = along < 0 ? -along : along;
  cross = cross < 0 ? -cross : cross;
  let d = dx * a.ux + dy * a.uy;
  let depth = a.hw + b.hw * along + b.hh * cross - (d < 0 ? -d : d);
  if (depth <= 0) {
    return 0;
  }
  d = dy * a.ux - dx * a.uy;
  depth = Math.min(depth, a.hh + b.hw * cross + b.hh * along - (d < 0 ? -d : d));
  if (depth <= 0) {
    return 0;
  }
  d = dx * b.ux + dy * b.uy;
  depth = Math.min(depth, b.hw + a.hw * along + a.hh * cross - (d < 0 ? -d : d));
  if (depth <= 0) {
    return 0;
  }
  d = dy * b.ux - dx * b.uy;
  depth = Math.min(depth, b.hh + a.hw * cross + a.hh * along - (d < 0 ? -d : d));
  return depth <= 0 ? 0 : depth;
};

// One axis of blockedStretch: narrows [near, far] to where the two are
// within `reach` of each other along (ax, ay). False when they never are.
const stretch = { near: 0, far: 0 };
const narrow = (at: number, step: number, reach: number): boolean => {
  if (step > -1e-12 && step < 1e-12) {
    return (at < 0 ? -at : at) < reach - 1e-6;
  }
  const t1 = (-reach - at) / step;
  const t2 = (reach - at) / step;
  if (t1 < t2) {
    stretch.near = t1 > stretch.near ? t1 : stretch.near;
    stretch.far = t2 < stretch.far ? t2 : stretch.far;
  } else {
    stretch.near = t2 > stretch.near ? t2 : stretch.near;
    stretch.far = t1 < stretch.far ? t1 : stretch.far;
  }
  return stretch.near < stretch.far;
};

/**
 * The stretch of t over which a shape of half-sizes `hw`, `hh` along `ux`,
 * `uy`, centred at origin + t * dir, is within `gap` of `other`; null when it
 * never is. Separating axes, the edge directions of both, as shapesOverlap.
 */
export const blockedStretch = (
  origin: Point,
  dir: Point,
  hw: number,
  hh: number,
  ux: number,
  uy: number,
  other: Shape,
  gap: number
): [number, number] | null => {
  stretch.near = -Infinity;
  stretch.far = Infinity;
  const ox = origin.x - other.cx;
  const oy = origin.y - other.cy;
  // How far each reaches along the other's width and height.
  let along = ux * other.ux + uy * other.uy;
  let cross = ux * other.uy - uy * other.ux;
  along = along < 0 ? -along : along;
  cross = cross < 0 ? -cross : cross;
  return narrow(ox * ux + oy * uy, dir.x * ux + dir.y * uy, hw + other.hw * along + other.hh * cross + gap) &&
    narrow(oy * ux - ox * uy, dir.y * ux - dir.x * uy, hh + other.hw * cross + other.hh * along + gap) &&
    narrow(
      ox * other.ux + oy * other.uy,
      dir.x * other.ux + dir.y * other.uy,
      other.hw + hw * along + hh * cross + gap
    ) &&
    narrow(oy * other.ux - ox * other.uy, dir.y * other.ux - dir.x * other.uy, other.hh + hw * cross + hh * along + gap)
    ? [stretch.near, stretch.far]
    : null;
};

/** A straight piece of a label's path: from `from`, `len` long, starting `start` along the path. */
interface Piece {
  from: Point;
  dir: Point;
  len: number;
  start: number;
}

const piecesOf = (path: Point[]): Piece[] => {
  const out: Piece[] = [];
  let start = 0;
  for (let i = 1; i < path.length; i++) {
    const len = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (len > 0) {
      const dir = { x: (path[i].x - path[i - 1].x) / len, y: (path[i].y - path[i - 1].y) / len };
      const last = out[out.length - 1];
      // A point on a straight line is no bend: the line stays one piece, so a
      // waypoint that changes nothing drawn changes nothing here either.
      if (last && last.dir.x * dir.x + last.dir.y * dir.y > 1 - 1e-12) {
        last.len += len;
      } else {
        out.push({ from: path[i - 1], dir, len, start });
      }
      start += len;
    }
  }
  return out;
};

// The piece a distance along the path is on (the earlier one at a bend).
const pieceAt = (pieces: Piece[], at: number): Piece | undefined =>
  pieces.find((p) => at <= p.start + p.len + 1e-9) ?? pieces[pieces.length - 1];

// A label's centre with its point `at` along the path and `across` from it:
// to the left of the piece's direction as drawn (y down).
const centreOn = (piece: Piece, at: number, across: number): Point => ({
  x: piece.from.x + piece.dir.x * (at - piece.start) + piece.dir.y * across,
  y: piece.from.y + piece.dir.y * (at - piece.start) - piece.dir.x * across,
});

const shapeAt = (label: Label, c: Point): Shape => ({
  cx: c.x,
  cy: c.y,
  hw: label.hw,
  hh: label.hh,
  ux: label.ux,
  uy: label.uy,
});

// A label's shape where it is laid out.
const homeShape = (label: Label, pieces: Piece[]): Shape => {
  const piece = pieceAt(pieces, label.at);
  return shapeAt(label, piece ? centreOn(piece, label.at, label.across) : (label.path[0] ?? { x: 0, y: 0 }));
};

// A grid of buckets CELL a side: which things are near a box. A long thin
// shape turned off the level (a link's line) goes in the buckets along it,
// not in every bucket of the box round it. Things can be added as a pass
// goes. `near` gives each thing once, in a fixed order for the same grid.
class Grid {
  private cells = new Map<number, number[]>();
  private seen: number[] = [];
  private tick = 0;
  private found: number[] = [];
  private static at = (v: number) => {
    const c = Math.floor(v / CELL);
    return c < -(1 << 14) ? -(1 << 14) : c > 1 << 14 ? 1 << 14 : c;
  };
  addBox(k: number, b: Box) {
    if (!(b.x1 <= b.x2) || !(b.y1 <= b.y2)) {
      return;
    }
    const [i1, i2, j1, j2] = [Grid.at(b.x1), Grid.at(b.x2), Grid.at(b.y1), Grid.at(b.y2)];
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const key = (i + (1 << 15)) * (1 << 16) + (j + (1 << 15));
        const list = this.cells.get(key);
        if (!list) {
          this.cells.set(key, [k]);
        } else if (list[list.length - 1] !== k) {
          list.push(k);
        }
      }
    }
  }
  add(k: number, s: Shape) {
    if (s.uy === 0 || s.ux === 0 || s.hw <= CELL || !Number.isFinite(s.hw)) {
      this.addBox(k, shapeBounds(s));
      return;
    }
    // Along its length, a piece at a time.
    const n = Math.ceil((2 * s.hw) / CELL);
    const each = s.hw / n;
    for (let m = 0; m < n; m++) {
      const at = each * (2 * m + 1) - s.hw;
      this.addBox(k, shapeBounds({ ...s, cx: s.cx + s.ux * at, cy: s.cy + s.uy * at, hw: each }));
    }
  }
  /** The things in the buckets a box touches. The list is reused: read it before the next call. */
  near(b: Box): number[] {
    this.found.length = 0;
    if (!(b.x1 <= b.x2) || !(b.y1 <= b.y2)) {
      return this.found;
    }
    this.tick++;
    const [i1, i2, j1, j2] = [Grid.at(b.x1), Grid.at(b.x2), Grid.at(b.y1), Grid.at(b.y2)];
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const list = this.cells.get((i + (1 << 15)) * (1 << 16) + (j + (1 << 15)));
        if (list) {
          for (let m = 0; m < list.length; m++) {
            const k = list[m];
            if (this.seen[k] !== this.tick) {
              this.seen[k] = this.tick;
              this.found.push(k);
            }
          }
        }
      }
    }
    return this.found;
  }
}

// The grid of a list of things on the map, built once for the list: the
// passes of one drawing give the same list again and again. A list is taken
// to be as it was when it has the same things in it, one for one.
const gridsOf = new WeakMap<Obstacle[], { grid: Grid; of: Obstacle[] }>();
const gridOf = (obstacles: Obstacle[]): Grid => {
  const kept = gridsOf.get(obstacles);
  if (kept && kept.of.length === obstacles.length && kept.of.every((o, k) => o === obstacles[k])) {
    return kept.grid;
  }
  const grid = new Grid();
  obstacles.forEach((o, k) => grid.add(k, o.shape));
  gridsOf.set(obstacles, { grid, of: obstacles.slice() });
  return grid;
};

const cosAlong = Math.cos((ALONG_DEGREES * Math.PI) / 180);

/** What a thing on the map is to a label: in its way, to be avoided when it moves, or nothing to it. */
const weightOf = (label: Pick<Label, 'kind' | 'link'>, along: Point, o: Obstacle): 'hard' | 'soft' | null => {
  if ((o.kind === 'line' || o.kind === 'arrow') && o.link === label.link) {
    return null;
  }
  if (o.soft) {
    return 'soft';
  }
  if (o.kind === 'line' && label.kind === 'value') {
    return Math.abs(o.shape.ux * along.x + o.shape.uy * along.y) >= cosAlong - 1e-9 ? 'hard' : 'soft';
  }
  return 'hard';
};

/**
 * Where each label is drawn: null for one that stays where it is laid out
 * (every label with no problem there, and one with no better spot), or the
 * spot it moves to. `region` is the part of the map that is shown: a label
 * that moves stays inside it, or no further outside than it is at home.
 * `budget` is the most looking the pass may do (workBudget). `memo` is what
 * an earlier pass over these labels, with this region, found (ClearMemo);
 * `also`, what a pass of another layout of them found, only looked in.
 */
export function clearLabels(
  labels: Label[],
  obstacles: Obstacle[],
  region: Box | null = null,
  budget = workBudget(labels.length),
  memo: ClearMemo | null = null,
  also: ClearMemo | null = null
): Array<Spot | null> {
  const out: Array<Spot | null> = labels.map(() => null);
  if (labels.length === 0) {
    return out;
  }
  // The things an earlier pass met by their place in the list are the same
  // ones when the list starts as that pass's did; others are met by shape.
  // Which things and labels are as the pass before had them.
  const sameThing: boolean[] = [];
  const sameLabel: boolean[] = [];
  // The same for the second memo, which is only looked in: with another region it knows nothing.
  const thingThere: boolean[] = [];
  const labelThere: boolean[] = [];
  const edge = region ? [region.x1, region.y1, region.x2, region.y2] : [];
  const other = also && also !== memo && sameNumbers(also.region, edge) ? also : null;
  if (memo || other) {
    if (memo && !sameNumbers(memo.region, edge)) {
      memo.region = edge;
      memo.found = [];
    }
    obstacles.forEach((o, k) => {
      const numbers = thingNumbers(o);
      if (other) {
        thingThere[k] = sameNumbers(other.things[k], numbers);
      }
      if (memo) {
        sameThing[k] = sameNumbers(memo.things[k], numbers);
        memo.things[k] = numbers;
      }
    });
    labels.forEach((l, i) => {
      const numbers = labelNumbers(l);
      if (other) {
        labelThere[i] = sameNumbers(other.labels[i], numbers);
      }
      if (memo) {
        sameLabel[i] = sameNumbers(memo.labels[i], numbers);
        memo.labels[i] = numbers;
      }
    });
    if (memo) {
      memo.things.length = obstacles.length;
      memo.labels.length = labels.length;
      memo.found.length = Math.min(memo.found.length, labels.length);
      memo.passes++;
    }
  }
  const noting = Boolean(memo || other);
  let total = 0;
  const fixed = gridOf(obstacles);
  const paths = labels.map((l) => piecesOf(l.path));
  const homes = labels.map((l, i) => homeShape(l, paths[i]));
  const homeBounds = homes.map(shapeBounds);
  const homeIndex = new Grid();
  homeBounds.forEach((b, i) => homeIndex.addBox(i, b));
  // How deep a shape is in a thing on the map: in an arrowhead, its outline.
  const depthIn = (shape: Shape, outline: () => Point[], k: number) => {
    const depth = shapeDepth(shape, obstacles[k].shape);
    return depth > TOUCH && obstacles[k].outline ? overlapDepth(outline(), obstacles[k].outline!) : depth;
  };
  // The labels that moved, where they are now.
  const moved = new Grid();
  const drawn: Shape[] = homes.slice();
  let anyMoved = false;

  labels.forEach((label, i) => {
    const pieces = paths[i];
    const homePiece = pieceAt(pieces, label.at);
    if (!homePiece || label.fixed) {
      return;
    }
    const allowed =
      budget === Infinity ? Infinity : Math.max(0, Math.min(label.clearOnly ? AGAIN_WORK : LABEL_WORK, budget - total));
    // A second look that has looked all it may looks for no more labels: they stay.
    if (label.clearOnly && !(allowed > 0)) {
      return;
    }
    let spent = 0;
    const along = homePiece.dir;
    const home = homes[i];
    const homeBox = homeBounds[i];
    let homeOutline: Point[] | null = null;
    const outlineAtHome = () => (homeOutline ??= corners(home));

    // In its way at home: a node, a line or arrowhead that counts for it, a
    // label placed before it.
    const inTheWay = (): boolean => {
      for (const k of fixed.near(homeBox)) {
        if (weightOf(label, along, obstacles[k]) === 'hard' && depthIn(home, outlineAtHome, k) > TOUCH) {
          return true;
        }
      }
      for (const j of homeIndex.near(homeBox)) {
        if (j !== i && ((j < i && out[j] === null) || labels[j].fixed) && shapeDepth(home, homes[j]) > TOUCH) {
          return true;
        }
      }
      if (anyMoved) {
        for (const j of moved.near(homeBox)) {
          if (shapeDepth(home, drawn[j]) > TOUCH) {
            return true;
          }
        }
      }
      return false;
    };
    const troubled = inTheWay();
    const comesBack =
      !troubled && label.back !== undefined && Math.abs(label.across - label.back) > 2 * label.hh + 1e-9;
    if (!troubled && !comesBack) {
      return;
    }

    // Everything it could meet wherever it may go.
    let ranges = label.ranges;
    let lo = Math.min(label.lo, label.at);
    let hi = Math.max(label.hi, label.at);
    const farLo = Math.min(lo, label.far?.[0] ?? lo);
    const farHi = Math.max(hi, label.far?.[1] ?? hi);
    const widest = Math.max(
      Math.abs(label.across),
      ...[...label.ranges, ...(label.farRanges ?? [])].flat().map(Math.abs)
    );
    const pad = widest + label.hw + label.hh + GAP;
    const reach: Box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (const p of pieces) {
      for (const t of [Math.max(farLo, p.start), Math.min(farHi, p.start + p.len)]) {
        if (t >= p.start - 1e-9 && t <= p.start + p.len + 1e-9) {
          const c = centreOn(p, t, 0);
          reach.x1 = Math.min(reach.x1, c.x - pad);
          reach.y1 = Math.min(reach.y1, c.y - pad);
          reach.x2 = Math.max(reach.x2, c.x + pad);
          reach.y2 = Math.max(reach.y2, c.y + pad);
        }
      }
    }
    const hard: Shape[] = [];
    // An arrowhead's own outline; a box's is made when it is needed.
    const hardOutlines: Array<Point[] | null> = [];
    const hardCosts: number[] = [];
    const hardLabels: boolean[] = [];
    // The labels of other links among them.
    const hardOthers: boolean[] = [];
    const hardNodes: boolean[] = [];
    const soft: Shape[] = [];
    const otherLines: Shape[] = [];
    // The lines and arrowheads of other links: where those links are.
    const otherLinks: Shape[] = [];
    // Everything met, as numbers, to tell a pass that meets the same again;
    // `changed` when one of them is not as it was.
    const met: number[] = [];
    let changed = memo ? !sameLabel[i] : true;
    let changedThere = other ? !labelThere[i] : true;
    const around = fixed.near(reach);
    spent += around.length / 4;
    for (const k of around) {
      const o = obstacles[k];
      if (noting) {
        met.push(k);
        changed ||= !sameThing[k];
        changedThere ||= !thingThere[k];
      }
      const weight = weightOf(label, along, o);
      if (weight === 'hard') {
        hard.push(o.shape);
        hardOutlines.push(o.outline ?? null);
        hardCosts.push(o.kind === 'line' || o.kind === 'arrow' ? 1 : COVERED_COST);
        hardLabels.push(o.kind === 'label');
        hardOthers.push(o.kind === 'label' && o.link !== label.link);
        hardNodes.push(o.kind === 'node');
      } else if (weight === 'soft') {
        soft.push(o.shape);
      }
      if (o.kind === 'line' && o.link !== label.link) {
        otherLines.push(o.shape);
      }
      if ((o.kind === 'line' || o.kind === 'arrow') && o.link !== label.link) {
        otherLinks.push(o.shape);
      }
    }
    met.push(-2);
    for (const j of homeIndex.near(reach)) {
      if (noting && j !== i) {
        met.push(j, (j < i && out[j] === null) || labels[j].fixed ? 1 : j > i ? 2 : 0);
        changed ||= !sameLabel[j];
        changedThere ||= !labelThere[j];
      }
      if (j !== i && ((j < i && out[j] === null) || labels[j].fixed)) {
        hard.push(homes[j]);
        hardOutlines.push(null);
        hardCosts.push(COVERED_COST);
        hardLabels.push(true);
        hardOthers.push(labels[j].link !== label.link);
        hardNodes.push(false);
      } else if (j > i) {
        soft.push(homes[j]);
      }
    }
    met.push(-3);
    for (const j of moved.near(reach)) {
      if (noting) {
        met.push(j, drawn[j].cx, drawn[j].cy);
        changed ||= !sameLabel[j];
        changedThere ||= !labelThere[j];
      }
      hard.push(drawn[j]);
      hardOutlines.push(null);
      hardCosts.push(COVERED_COST);
      hardLabels.push(true);
      hardOthers.push(labels[j].link !== label.link);
      hardNodes.push(false);
    }

    // What an earlier pass found, when this one meets the same: a pass of
    // this layout, or failing that the pass of another layout (`also`).
    const knownTo = (before: ClearMemo['found'][number], changedSince: boolean) =>
      before !== undefined &&
      !changedSince &&
      (before.allowed === allowed || (before.spent < before.allowed && before.spent < allowed)) &&
      before.met.length === met.length &&
      before.met.every((v, k) => v === met[k])
        ? before
        : null;
    const mine = knownTo(memo && memo.when[i] === memo.passes - 1 ? memo.found[i] : undefined, changed);
    const known = mine ?? knownTo(other && other.when[i] === other.passes ? other.found[i] : undefined, changedThere);
    let found: Spot | null = known ? known.spot : null;
    if (known) {
      spent = known.spent;
    }
    if (!known) {
      // The map's edge: a moved label stays as far inside as it is at home.
      const edge = region && {
        x1: Math.min(region.x1, homeBox.x1),
        y1: Math.min(region.y1, homeBox.y1),
        x2: Math.max(region.x2, homeBox.x2),
        y2: Math.max(region.y2, homeBox.y2),
      };
      const rx = (homeBox.x2 - homeBox.x1) / 2;
      const ry = (homeBox.y2 - homeBox.y1) / 2;
      const inside = (c: Point) =>
        !edge ||
        (c.x - rx >= edge.x1 - 1e-6 &&
          c.x + rx <= edge.x2 + 1e-6 &&
          c.y - ry >= edge.y1 - 1e-6 &&
          c.y + ry <= edge.y2 + 1e-6);
      // A port label reaches its spot without crossing another link's line,
      // and is nearer its own link's line there than any other link's: it is
      // read as the label of the line it is nearest. Lifted off its line, it
      // has no label between itself and the line: it would be read with that
      // label, not with the line. Another link's label is never between; its
      // own link's may be while it is no further off the line than it is laid
      // out, since that is how it was laid out, and no worse.
      // Looking as far as it may go at all (`far`, `farRanges`), not only within its own stretch.
      let wide = false;
      const labelsInTheWay = label.staysOnItsSide ? hard.filter((_, k) => hardLabels[k]) : [];
      const othersInTheWay = label.staysOnItsSide ? hard.filter((_, k) => hardOthers[k]) : [];
      const nearLine = label.staysOnItsSide
        ? Math.min(...label.ranges.flat().map(Math.abs), Math.abs(label.across))
        : 0;
      const reachable = (c: Point, onPath: Point) => {
        if (!label.staysOnItsSide) {
          return true;
        }
        const len = Math.hypot(c.x - onPath.x, c.y - onPath.y);
        if (!(len > 0)) {
          return true;
        }
        spent += otherLines.length + otherLinks.length;
        // The second look (`clearOnly`) tells it at any distance: it slides a
        // label further along its line, to where another link's label can
        // lie between them even at the distance it is laid out at.
        if ((len > nearLine + 1e-6 || label.clearOnly) && labelsInTheWay.length > 0) {
          // What lies between the line and the label's near edge, all along the label.
          const [nx, ny] = [(c.x - onPath.x) / len, (c.y - onPath.y) / len];
          const reach =
            Math.abs(label.ux * nx + label.uy * ny) * label.hw + Math.abs(label.ux * ny - label.uy * nx) * label.hh;
          const gap = (len - reach) / 2;
          if (gap > 0) {
            spent += labelsInTheWay.length;
            const between: Shape = {
              cx: onPath.x + nx * gap,
              cy: onPath.y + ny * gap,
              hw:
                Math.abs(label.ux * ny - label.uy * nx) * label.hw + Math.abs(label.ux * nx + label.uy * ny) * label.hh,
              hh: gap,
              ux: -ny,
              uy: nx,
            };
            const among = len > Math.abs(label.across) + 1e-6 && !wide ? labelsInTheWay : othersInTheWay;
            if (among.some((l) => shapeDepth(between, l) > TOUCH)) {
              return false;
            }
          }
        }
        const leash: Shape = {
          cx: (c.x + onPath.x) / 2,
          cy: (c.y + onPath.y) / 2,
          hw: len / 2,
          hh: 0.01,
          ux: (c.x - onPath.x) / len,
          uy: (c.y - onPath.y) / len,
        };
        if (otherLines.some((l) => shapesOverlap(leash, l))) {
          return false;
        }
        // The second look takes a spot only where it is clearly nearer its
        // own line: by AGAIN_NEARER_PX, or AGAIN_NEARER_SHARE of the way
        // when that is more.
        const nearer = label.clearOnly ? Math.max(AGAIN_NEARER_PX, AGAIN_NEARER_SHARE * len) : 0;
        for (const l of otherLinks) {
          // How far its centre is from the middle of that line, end to end.
          const along = (c.x - l.cx) * l.ux + (c.y - l.cy) * l.uy;
          const on = along < -l.hw ? -l.hw : along > l.hw ? l.hw : along;
          if (Math.hypot(c.x - l.cx - l.ux * on, c.y - l.cy - l.uy * on) <= len + nearer + 1e-6) {
            return false;
          }
        }
        return true;
      };

      // Where along a line the label is not clear of the things in its way
      // and of those it avoids, within [w1, w2], the most of the line it may
      // ever be on: found once for each line it is tried on, whatever part of
      // that is then looked at, and with which of them.
      type Stretches = Array<[number, number]>;
      const lines = new Map<string, { hard: Stretches; soft: Stretches; all?: Stretches; inTheWay?: Stretches }>();
      const blockedOn = (line: string, origin: Point, dir: Point, w1: number, w2: number) => {
        let blocked = lines.get(line);
        if (!blocked) {
          blocked = { hard: [], soft: [] };
          for (let k = 0; k < hard.length; k++) {
            const b = blockedStretch(origin, dir, label.hw, label.hh, label.ux, label.uy, hard[k], GAP);
            if (b && b[1] > w1 && b[0] < w2) {
              blocked.hard.push(b);
            }
          }
          for (let k = 0; k < soft.length; k++) {
            const b = blockedStretch(origin, dir, label.hw, label.hh, label.ux, label.uy, soft[k], GAP);
            if (b && b[1] > w1 && b[0] < w2) {
              blocked.soft.push(b);
            }
          }
          spent += hard.length + soft.length;
          lines.set(line, blocked);
        }
        return blocked;
      };
      // Stretches in order, those that meet made one.
      const joined = (stretches: Stretches): Stretches => {
        stretches.sort((x, y) => x[0] - y[0]);
        const out: Stretches = [];
        for (const [b1, b2] of stretches) {
          const last = out[out.length - 1];
          if (last && b1 <= last[1]) {
            last[1] = Math.max(last[1], b2);
          } else {
            out.push([b1, b2]);
          }
        }
        return out;
      };
      // The point nearest `home` on the line origin + t * dir, for t in
      // [from, to], where the label is clear of what is in its way (and, with
      // `softToo`, of what it avoids) and `ok`; null when there is none.
      // `within`: the most of the line it is ever asked about.
      const nearestFree = (
        line: string,
        origin: Point,
        dir: Point,
        within: [number, number],
        from: number,
        to: number,
        home: number,
        softToo: boolean,
        ok: (t: number) => boolean
      ): number | null => {
        if (from > to) {
          return null;
        }
        const on = blockedOn(line, origin, dir, within[0], within[1]);
        const merged = softToo
          ? (on.all ??= joined([...on.hard, ...on.soft]))
          : (on.inTheWay ??= joined(on.hard.slice()));
        const free = (t: number) => {
          for (let k = 0; k < merged.length && merged[k][0] + 1e-6 < t; k++) {
            if (t < merged[k][1] - 1e-6) {
              return false;
            }
          }
          return true;
        };
        // Where it may be: as near home as [from, to] allows, the two ends,
        // and just off either end of each stretch it is not clear on.
        const spots = [Math.max(from, Math.min(to, home)), from, to];
        for (const [b1, b2] of merged) {
          if (b2 > from && b1 < to) {
            if (b1 - 1e-3 >= from - 1e-9) {
              spots.push(b1 - 1e-3);
            }
            if (b2 + 1e-3 <= to + 1e-9) {
              spots.push(b2 + 1e-3);
            }
          }
        }
        spots.sort((x, y) => Math.abs(x - home) - Math.abs(y - home) || x - y);
        for (const t of spots) {
          if (free(t) && ok(t)) {
            return t;
          }
        }
        return null;
      };
      // The spot nearest home with its centre `across` from the path: anywhere
      // along the path at its own distance, along the piece it is on otherwise.
      const nearestAlong = (across: number, softToo: boolean): Spot | null => {
        let best: Spot | null = null;
        for (const piece of across === label.across ? pieces : [homePiece]) {
          const origin = centreOn(piece, piece.start, across);
          const t = nearestFree(
            `${piece.start}:${across}`,
            origin,
            piece.dir,
            [Math.max(farLo, piece.start) - piece.start, Math.min(farHi, piece.start + piece.len) - piece.start],
            Math.max(lo, piece.start) - piece.start,
            Math.min(hi, piece.start + piece.len) - piece.start,
            label.at - piece.start,
            softToo,
            (at) => {
              const c = centreOn(piece, piece.start + at, across);
              return inside(c) && reachable(c, centreOn(piece, piece.start + at, 0));
            }
          );
          if (
            t !== null &&
            (best === null || Math.abs(piece.start + t - label.at) < Math.abs(best.at - label.at) - 1e-9)
          ) {
            best = { at: piece.start + t, across, centre: centreOn(piece, piece.start + t, across) };
          }
        }
        return best;
      };
      // The spot nearest home straight across the link from its point.
      const onPath = centreOn(homePiece, label.at, 0);
      const left = { x: homePiece.dir.y, y: -homePiece.dir.x };
      const nearestAcross = (softToo: boolean): Spot | null => {
        let best: Spot | null = null;
        for (const [from, to] of ranges) {
          const a = nearestFree(
            'across',
            onPath,
            left,
            [-widest, widest],
            from,
            to,
            label.across,
            softToo,
            (across) => {
              const c = centreOn(homePiece, label.at, across);
              return inside(c) && reachable(c, onPath);
            }
          );
          if (
            a !== null &&
            (best === null || Math.abs(a - label.across) < Math.abs(best.across - label.across) - 1e-9)
          ) {
            best = { at: label.at, across: a, centre: centreOn(homePiece, label.at, a) };
          }
        }
        return best;
      };
      const costOf = (spot: Spot) => Math.abs(spot.at - label.at) + ACROSS_COST * Math.abs(spot.across - label.across);
      // Distances across to try sliding along at, when neither along the link
      // nor straight across it is clear: every few px of each stretch.
      const coarse = Math.max(2, label.hh / 2);
      const stepsAcross = () =>
        ranges
          .flatMap(([from, to]) => {
            const steps: number[] = [];
            for (let a = from; a < to; a += coarse) {
              steps.push(a);
            }
            steps.push(to);
            return steps;
          })
          .filter((a) => a !== label.across)
          .sort((x, y) => Math.abs(x - label.across) - Math.abs(y - label.across) || x - y);
      let acrossSteps = stepsAcross();

      const tiers = label.clearOnly ? [true] : soft.length > 0 ? [true, false] : [false];
      // A port label keeps beside its line, on either side of it and anywhere
      // along its stretch, before it is lifted off the line at all.
      // Beside it: at the end of each of its stretches nearest the line.
      const nearEnds = (stretches: Array<[number, number]>) =>
        stretches.map(([from, to]) => (from <= 0 && to >= 0 ? 0 : from > 0 ? from : to));
      const each = (distances: number[]) => distances.filter((a, k, all) => all.indexOf(a) === k);
      let beside = label.staysOnItsSide ? each(nearEnds(label.ranges)) : null;
      const further = farLo < lo || farHi > hi || label.farRanges !== undefined;
      if (comesBack) {
        // Clear where it is: straight back toward its line, as near where it starts as is clear.
        const back = label.back!;
        const a = nearestFree(
          'across',
          onPath,
          left,
          [-widest, widest],
          Math.min(back, label.across),
          Math.max(back, label.across),
          back,
          true,
          (across) => {
            const c = centreOn(homePiece, label.at, across);
            return inside(c) && reachable(c, onPath);
          }
        );
        if (a !== null && Math.abs(label.across - a) > 2 * label.hh + 1e-9) {
          found = { at: label.at, across: a, centre: centreOn(homePiece, label.at, a) };
        }
      }
      // Within its own stretch first; then, with no clear spot there, as far
      // as it may go at all. A label that takes a clear spot or none
      // (`clearOnly`) looks that far at once: it has been looked for within
      // its own stretch, by the look before this one.
      const reaches = comesBack ? [] : !further ? [false] : label.clearOnly ? [true] : [false, true];
      for (const [softToo, far] of reaches.flatMap((f) => tiers.map((t) => [t, f] as const))) {
        if (far && !wide) {
          wide = true;
          [lo, hi] = [farLo, farHi];
          if (label.farRanges) {
            ranges = label.farRanges;
            acrossSteps = stepsAcross();
          }
          if (beside) {
            beside = each([label.across, ...beside, ...nearEnds(ranges)]);
          }
        }
        const direct = (
          beside
            ? beside.map((across) => nearestAlong(across, softToo))
            : [nearestAlong(label.across, softToo), nearestAcross(softToo)]
        ).filter((x): x is Spot => x !== null);
        for (const spot of direct) {
          if (found === null || costOf(spot) < costOf(found) - 1e-9) {
            found = spot;
          }
        }
        if (!found && beside) {
          // Lifted straight off the line, the least that is clear.
          found = nearestAcross(softToo);
        }
        if (!found) {
          for (const across of acrossSteps) {
            if (spent >= allowed || (found && ACROSS_COST * Math.abs(across - label.across) >= costOf(found))) {
              break;
            }
            const spot = nearestAlong(across, softToo);
            if (spot && (found === null || costOf(spot) < costOf(found) - 1e-9)) {
              found = spot;
            }
          }
        }
        if (found || spent >= allowed) {
          break;
        }
      }

      // No clear spot: the one near home it overlaps least, if that beats home.
      // Never one that covers more of the labels placed before it than home
      // does: those come first, and this label's trouble is not to be theirs.
      // Nor one further under a node than home is: a node is drawn over the
      // label, and home is already as clear of its own node as it gets (#476).
      if (!found && spent < allowed && !label.clearOnly && !comesBack) {
        const outlines = hardOutlines.map((o, k) => o ?? corners(hard[k]));
        const boxes = outlines.map((o) => ({
          x1: Math.min(...o.map((c) => c.x)),
          y1: Math.min(...o.map((c) => c.y)),
          x2: Math.max(...o.map((c) => c.x)),
          y2: Math.max(...o.map((c) => c.y)),
        }));
        const overlapAt = (c: Point) => {
          const outline = corners(shapeAt(label, c));
          let sum = 0;
          onLabels = 0;
          onNodes = 0;
          spent += 1 + outlines.length / 8;
          for (let k = 0; k < outlines.length; k++) {
            const b = boxes[k];
            if (c.x + rx > b.x1 && c.x - rx < b.x2 && c.y + ry > b.y1 && c.y - ry < b.y2) {
              const depth = overlapDepth(outline, outlines[k]);
              sum += hardCosts[k] * depth;
              onLabels += hardLabels[k] ? depth : 0;
              onNodes += hardNodes[k] ? depth : 0;
              // One of these is about four of the tests the rest of the looking does.
              spent += 4;
            }
          }
          return sum;
        };
        let onLabels = 0;
        let onNodes = 0;
        let least = overlapAt({ x: home.cx, y: home.cy }) - TOUCH;
        const onLabelsAtHome = onLabels;
        const onNodesAtHome = onNodes;
        let leastCost = Infinity;
        const near = label.hw + label.hh;
        const from = Math.max(lo, homePiece.start, label.at - near);
        const to = Math.min(hi, homePiece.start + homePiece.len, label.at + near);
        // Every other distance across: half the looking, and never more than a few px from the least.
        for (const across of [
          label.across,
          ...acrossSteps.filter((_, k) => k % 2 === 1 || k === acrossSteps.length - 1),
        ]) {
          for (let t = from; t <= to + 1e-9 && spent < allowed; t += 2 * coarse) {
            const c = centreOn(homePiece, t, across);
            if (!inside(c) || !reachable(c, centreOn(homePiece, t, 0))) {
              continue;
            }
            const sum = overlapAt(c);
            if (onLabels > onLabelsAtHome + 1e-6 || onNodes > onNodesAtHome + 1e-6) {
              continue;
            }
            const spot = { at: t, across, centre: c };
            if (sum < least - 1e-6 || (found && sum < least + 1e-6 && costOf(spot) < leastCost - 1e-9)) {
              least = sum;
              leastCost = costOf(spot);
              found = spot;
            }
          }
        }
      }
    }
    if (memo) {
      memo.found[i] = { met, spot: found, spent, allowed };
      memo.when[i] = memo.passes;
      memo.work += mine ? 0 : spent;
      memo.spared += known && !mine ? spent : 0;
    }
    total += spent;
    if (found) {
      out[i] = found;
      drawn[i] = shapeAt(label, found.centre);
      moved.addBox(i, shapeBounds(drawn[i]));
      anyMoved = true;
    }
  });
  if (memo) {
    memo.pass = total;
  }
  return out;
}

/**
 * The second look (#722): labels cleared once more where a layout has left
 * them, as clearLabels clears them (see `clearOnly`, `far`, `back`). Under a
 * name of its own, so that what it looks is counted apart from the passes of
 * the layout before it.
 */
export function clearLabelsAgain(
  labels: Label[],
  obstacles: Obstacle[],
  region: Box | null = null,
  budget = againBudget(labels.length),
  memo: ClearMemo | null = null
): Array<Spot | null> {
  return clearLabels(labels, obstacles, region, budget, memo);
}

/** A label where it is drawn, for labelTrouble: its box, and the direction of its link there. */
export interface PlacedLabel {
  kind: 'value' | 'port';
  link: number;
  shape: Shape;
  along: Point;
}

/** How much of a label is under something (a node, another label) and how much a line or arrowhead crosses it. */
export interface Trouble {
  covered: number;
  crossed: number;
}

/**
 * The problem each label has where it is drawn: how deep it is in the nodes
 * and the other labels, and in the lines and arrowheads that count for it
 * (as for clearLabels); only what is deeper than TOUCH counts. The measure a
 * move is judged by: see worseOff. With `only`, worked out for those labels
 * alone (by their place in `placed`), and the rest are given as having none.
 */
export function labelTrouble(placed: PlacedLabel[], obstacles: Obstacle[], only?: number[]): Trouble[] {
  const out = placed.map(() => ({ covered: 0, crossed: 0 }));
  if (placed.length === 0 || only?.length === 0) {
    return out;
  }
  const things = gridOf(obstacles);
  const bounds = placed.map((p) => shapeBounds(p.shape));
  const others = new Grid();
  bounds.forEach((b, i) => others.addBox(i, b));
  (only ?? placed.map((_, i) => i)).forEach((i) => {
    const label = placed[i];
    if (!label) {
      return;
    }
    let outline: Point[] | null = null;
    for (const k of things.near(bounds[i])) {
      const o = obstacles[k];
      if (weightOf(label, label.along, o) !== 'hard') {
        continue;
      }
      let depth = shapeDepth(label.shape, o.shape);
      if (depth > TOUCH && o.outline) {
        depth = overlapDepth((outline ??= corners(label.shape)), o.outline);
      }
      if (depth > TOUCH) {
        out[i][o.kind === 'line' || o.kind === 'arrow' ? 'crossed' : 'covered'] += depth;
      }
    }
    for (const j of others.near(bounds[i])) {
      const depth = j !== i ? shapeDepth(label.shape, placed[j].shape) : 0;
      if (depth > TOUCH) {
        out[i].covered += depth;
      }
    }
  });
  return out;
}

/**
 * Whether a label is worse off than it was: it has a problem and had none,
 * or more of it is under a node or another label, or its problem is the
 * greater in all (being covered counting COVERED_COST times being crossed).
 */
export const worseOff = (now: Trouble, was: Trouble): boolean =>
  (now.covered + now.crossed > 0 && was.covered + was.crossed === 0) ||
  now.covered > was.covered + TOUCH ||
  COVERED_COST * now.covered + now.crossed > COVERED_COST * was.covered + was.crossed + TOUCH;

/** A line's stroke as obstacles: one for each straight piece of it. */
export const lineObstacles = (points: Point[], width: number, link: number): Obstacle[] => {
  const out: Obstacle[] = [];
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1], points[i]];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (!(len > 0) || !(width > 0)) {
      continue;
    }
    out.push({
      kind: 'line',
      link,
      shape: {
        cx: (p.x + q.x) / 2,
        cy: (p.y + q.y) / 2,
        hw: len / 2,
        hh: width / 2,
        ux: (q.x - p.x) / len,
        uy: (q.y - p.y) / len,
      },
    });
  }
  return out;
};

/** An arrowhead as an obstacle: its outline, and the box round it. */
export const arrowObstacle = (tip: Point, p1: Point, p2: Point, link: number): Obstacle | null => {
  const base = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const len = Math.hypot(tip.x - base.x, tip.y - base.y);
  const wide = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (!(len > 0) || !(wide > 0)) {
    return null;
  }
  return {
    kind: 'arrow',
    link,
    outline: [tip, p1, p2],
    shape: {
      cx: (tip.x + base.x) / 2,
      cy: (tip.y + base.y) / 2,
      hw: len / 2,
      hh: wide / 2,
      ux: (tip.x - base.x) / len,
      uy: (tip.y - base.y) / len,
    },
  };
};
