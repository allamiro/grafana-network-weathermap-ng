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
// spot it stays where it is laid out. On a link that runs through VIA
// points, a label given its segment of the link (`segment`, the panel's
// last look) has that segment for its own line: the link's other segments
// are in its way as another link's lines are, at home and wherever it moves
// (#722). They are still its own link's, so the rules above for being read
// with its line do not count them.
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
 * The boxes that may be within `within` of any of `where`, by their place in
 * the lists of these lookups (BoxIndex), and `k`, in order: every box a test
 * of the whole of each list finds, and some further off (the panel's settled
 * layout, #722).
 */
export const nearAnyOf = (
  k: number,
  where: Box[],
  within: number,
  lookups: Array<{ near: (query: Box) => number[] }>
): number[] => {
  const found = new Set<number>([k]);
  for (const b of where) {
    const around = { x1: b.x1 - within, y1: b.y1 - within, x2: b.x2 + within, y2: b.y2 + within };
    lookups.forEach((lookup) => lookup.near(around).forEach((j) => found.add(j)));
  }
  return [...found].sort((a, b) => a - b);
};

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
 * Telling that a label meets what it met is itself work: gathering
 * everything round it. A pass first notes where on the map anything is not
 * as the pass before had it: a thing or a label that changed, where it was
 * and where it is, and a label this pass puts elsewhere than that pass did
 * (`homes`, `spots`, `boxes`: where each label starts and where it was
 * drawn). A label that is as it was, with nothing changed in any bucket of
 * the grids it looks in, meets exactly what it met, so it has what it had
 * without that gathering: the spot that pass found, or, when nothing was in
 * its way then (`calm`), nothing in its way now.
 *
 * A pass may be given a second one to look in (`also`, clearLabels): what a
 * pass of another layout of the same labels found, for the labels that are
 * and meet there exactly what they do here; again only what its last pass
 * found, and again without gathering for a label with nothing round it
 * marked as not as that pass had it. Nothing is written to it, and what it
 * knows is counted as looked for (`work`), so the count is the one the pass
 * has without it; `spared` is how much of that was not done.
 */
export interface ClearMemo {
  region: number[];
  things: number[][];
  labels: number[][];
  /** For each label the pass found a spot for or none: what it met, what it found, what that took, and the box it looked in. */
  found: Array<{ met: number[]; spot: Spot | null; spent: number; allowed: number; reach: Box } | undefined>;
  /** The looking done so far, in every pass, not counting what was known. */
  work: number;
  /** The looking the last pass came to, what was known counted as when it was found: what a pass without this does. */
  pass: number;
  /** Of `work`, the looking that was not done: found in the second memo of a pass (`also`). */
  spared: number;
  /** How many passes it has been through, and for each label the pass that found what `found` has. */
  passes: number;
  when: number[];
  /** For each label, the pass that found nothing in its way, so it stayed where it is laid out. */
  calm: number[];
  /** In the last pass: the box round each label where it is laid out, its spot (null: it stayed), and the box round it there. */
  homes: Box[];
  spots: Array<Spot | null>;
  boxes: Array<Box | null>;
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
  calm: [],
  homes: [],
  spots: [],
  boxes: [],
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
  calm: memo.calm.slice(),
  homes: memo.homes.slice(),
  spots: memo.spots.slice(),
  boxes: memo.boxes.slice(),
});
const KINDS = ['node', 'line', 'arrow', 'label'];
// A thing's numbers, worked out once for it: a thing is not changed once it
// is made (gridOf takes it so too), and the passes of a drawing give the
// same things again and again.
const numbersOfThings = new WeakMap<Obstacle, number[]>();
const thingNumbers = (o: Obstacle): number[] => {
  const kept = numbersOfThings.get(o);
  if (kept) {
    return kept;
  }
  const s = o.shape;
  const out = [KINDS.indexOf(o.kind), o.link ?? -1, o.soft ? 1 : 0, s.cx, s.cy, s.hw, s.hh, s.ux, s.uy];
  out.push(o.segment ?? -1);
  for (const p of o.outline ?? []) {
    out.push(p.x, p.y);
  }
  numbersOfThings.set(o, out);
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
    l.segment ?? NaN,
    l.near ?? NaN,
  ];
  for (const p of l.path) {
    out.push(p.x, p.y);
  }
  for (const [from, to] of [...l.ranges, ...(l.farRanges ?? [])]) {
    out.push(from, to);
  }
  return out;
};
const sameNumbers = (a: number[] | undefined, b: number[]): boolean => {
  if (a === b) {
    return true;
  }
  if (a === undefined || a.length !== b.length) {
    return false;
  }
  for (let k = 0; k < a.length; k++) {
    if (!Object.is(a[k], b[k])) {
      return false;
    }
  }
  return true;
};
// Whether two passes met the same, as clearLabels tells it.
const sameMet = (a: number[], b: number[]): boolean => {
  if (a.length !== b.length) {
    return false;
  }
  for (let k = 0; k < a.length; k++) {
    if (a[k] !== b[k]) {
      return false;
    }
  }
  return true;
};

/** Something on the map a label keeps clear of. */
export interface Obstacle {
  kind: 'node' | 'line' | 'arrow' | 'label';
  /** Its box: a node's box or icon, a stretch of a line as wide as its stroke, the box round an arrowhead, a label. */
  shape: Shape;
  /** An arrowhead's own outline: what a label at home is tested against. */
  outline?: Point[];
  /** The link a line or an arrowhead is part of; a VIA chain's segments share one. */
  link?: number;
  /**
   * The segment of its link a line or an arrowhead is part of: of a VIA
   * chain, one segment with any link drawn on one and the same line as it.
   * A port label keeps clear of its own link's other segments (Label.segment).
   */
  segment?: number;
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
  /**
   * A port label: the segment of its link it is the label of
   * (Obstacle.segment). The other segments of a link through VIA points are
   * in its way as another link's lines and arrowheads are (#722); it is
   * read with all of them.
   */
  segment?: number;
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
   * A pill: the furthest across its centre may be from its line and still be
   * read as its link's (the panel: a pill's height between the pill and the
   * line's edge). See withinNear.
   */
  near?: number;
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

/**
 * The stretches of a path that none of `shapes` covers, each by its length
 * along the path: how much of a link's line shows, and in how many pieces,
 * between what is drawn over it (#722).
 */
export const uncoveredStretches = (path: Point[], shapes: Shape[]): number[] => {
  const covered: Array<[number, number]> = [];
  let walked = 0;
  for (let p = 1; p < path.length; p++) {
    const dx = path[p].x - path[p - 1].x;
    const dy = path[p].y - path[p - 1].y;
    const len = Math.hypot(dx, dy);
    for (const s of len > 0 ? shapes : []) {
      // The part of the segment inside the shape, along both its axes.
      const [ox, oy] = [path[p - 1].x - s.cx, path[p - 1].y - s.cy];
      stretch.near = 0;
      stretch.far = 1;
      if (
        narrow(ox * s.ux + oy * s.uy, dx * s.ux + dy * s.uy, s.hw) &&
        narrow(oy * s.ux - ox * s.uy, dy * s.ux - dx * s.uy, s.hh)
      ) {
        covered.push([walked + stretch.near * len, walked + stretch.far * len]);
      }
    }
    walked += len;
  }
  covered.sort((a, b) => a[0] - b[0]);
  const shows: number[] = [];
  let reached = 0;
  for (const [from, to] of [...covered, [walked, walked]]) {
    if (from > reached + 1e-6) {
      shows.push(from - reached);
    }
    reached = Math.max(reached, to);
  }
  return shows;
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

// The bucket of the grids below a coordinate is in, and a bucket's key.
const cellAt = (v: number) => {
  const c = Math.floor(v / CELL);
  return c < -(1 << 14) ? -(1 << 14) : c > 1 << 14 ? 1 << 14 : c;
};
const cellKey = (i: number, j: number) => (i + (1 << 15)) * (1 << 16) + (j + (1 << 15));
// The boxes a shape is put in the grids by: the box round it, or for a long
// thin shape turned off the level (a link's line), the boxes along it.
const piecesOfShape = (s: Shape, each: (b: Box) => void) => {
  if (s.uy === 0 || s.ux === 0 || s.hw <= CELL || !Number.isFinite(s.hw)) {
    each(shapeBounds(s));
    return;
  }
  // Along its length, a piece at a time.
  const n = Math.ceil((2 * s.hw) / CELL);
  const piece = s.hw / n;
  for (let m = 0; m < n; m++) {
    const at = piece * (2 * m + 1) - s.hw;
    each(shapeBounds({ ...s, cx: s.cx + s.ux * at, cy: s.cy + s.uy * at, hw: piece }));
  }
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
  addBox(k: number, b: Box) {
    if (!(b.x1 <= b.x2) || !(b.y1 <= b.y2)) {
      return;
    }
    const [i1, i2, j1, j2] = [cellAt(b.x1), cellAt(b.x2), cellAt(b.y1), cellAt(b.y2)];
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const key = cellKey(i, j);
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
    piecesOfShape(s, (b) => this.addBox(k, b));
  }
  /** The things in the buckets a box touches. The list is reused: read it before the next call. */
  near(b: Box): number[] {
    this.found.length = 0;
    if (!(b.x1 <= b.x2) || !(b.y1 <= b.y2)) {
      return this.found;
    }
    this.tick++;
    const [i1, i2, j1, j2] = [cellAt(b.x1), cellAt(b.x2), cellAt(b.y1), cellAt(b.y2)];
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const list = this.cells.get(cellKey(i, j));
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

// The buckets of the grids in which something is not as a pass before had
// it (ClearMemo): marked with the boxes the grids put it in, where it was
// and where it is. A box that covers more buckets than this marks them all.
const MANY_CELLS = 4096;
class Dirt {
  private cells = new Set<number>();
  private all = false;
  /** Marks the buckets a box is put in (Grid.addBox); none for no box. */
  box(b: Box | null | undefined) {
    if (!b || this.all || !(b.x1 <= b.x2) || !(b.y1 <= b.y2)) {
      return;
    }
    const [i1, i2, j1, j2] = [cellAt(b.x1), cellAt(b.x2), cellAt(b.y1), cellAt(b.y2)];
    if ((i2 - i1 + 1) * (j2 - j1 + 1) > MANY_CELLS) {
      this.all = true;
      return;
    }
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        this.cells.add(cellKey(i, j));
      }
    }
  }
  /** Marks the buckets a thing is put in (Grid.add), from its numbers (thingNumbers). */
  thing(numbers: number[] | undefined) {
    if (numbers) {
      const s = { cx: numbers[3], cy: numbers[4], hw: numbers[5], hh: numbers[6], ux: numbers[7], uy: numbers[8] };
      piecesOfShape(s, (b) => this.box(b));
    }
  }
  /** Whether every bucket a box looks in (Grid.near) is as it was. */
  clean(b: Box | undefined): boolean {
    if (!b || this.all || !(b.x1 <= b.x2) || !(b.y1 <= b.y2)) {
      return false;
    }
    if (this.cells.size === 0) {
      return true;
    }
    const [i1, i2, j1, j2] = [cellAt(b.x1), cellAt(b.x2), cellAt(b.y1), cellAt(b.y2)];
    if ((i2 - i1 + 1) * (j2 - j1 + 1) > MANY_CELLS) {
      return false;
    }
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        if (this.cells.has(cellKey(i, j))) {
          return false;
        }
      }
    }
    return true;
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

/** Whether a line or an arrowhead is a label's own: of its link, and for a port label of its segment of it. */
const ownLine = (label: Pick<Label, 'link' | 'segment'>, o: Obstacle): boolean =>
  o.link === label.link && (label.segment === undefined || o.segment === undefined || o.segment === label.segment);

/** What a thing on the map is to a label: in its way, to be avoided when it moves, or nothing to it. */
const weightOf = (
  label: Pick<Label, 'kind' | 'link' | 'segment'>,
  along: Point,
  o: Obstacle
): 'hard' | 'soft' | null => {
  if ((o.kind === 'line' || o.kind === 'arrow') && ownLine(label, o)) {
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

// A pill read with its own link (`near`, #722). A pill pushed off home takes
// the clear spot nearest home, as any label does; but one that spot leaves
// further off its line than `near` (a pill's height between them), or nearer
// another link's line than its own, gives way to a clear spot within `near`
// nearer its own line than any other
// link's: beside the line, half way to `near` or at `near`, along as far as
// it may go. With none, a pill further off than that takes the spot within
// `near` in its way least that covers no node and no label (only crossed by
// other links' lines and arrowheads), or home when home is that and in its
// way no more. Further off, beside a node, it is read with that node's other
// links: a short link's pill beside the node it ends under (farRanges).

/** The stretches across of `ranges` within `near` of the line. */
export const withinNear = (ranges: Array<[number, number]>, near: number): Array<[number, number]> =>
  ranges.flatMap(([from, to]): Array<[number, number]> =>
    Math.max(from, -near) <= Math.min(to, near) ? [[Math.max(from, -near), Math.min(to, near)]] : []
  );

// How far a point is from a straight piece of a path, and from the middle of
// a line or arrowhead, end to end.
const fromPiece = (c: Point, p: Piece): number => {
  const t = (c.x - p.from.x) * p.dir.x + (c.y - p.from.y) * p.dir.y;
  const on = t < 0 ? 0 : t > p.len ? p.len : t;
  return Math.hypot(c.x - p.from.x - p.dir.x * on, c.y - p.from.y - p.dir.y * on);
};
const fromMiddle = (c: Point, l: Shape): number => {
  const along = (c.x - l.cx) * l.ux + (c.y - l.cy) * l.uy;
  const on = along < -l.hw ? -l.hw : along > l.hw ? l.hw : along;
  return Math.hypot(c.x - l.cx - l.ux * on, c.y - l.cy - l.uy * on);
};

/** Whether a label centred at `c` is nearer its own line (`pieces`) than any line or arrowhead of another link (`others`). */
const nearerOwnLine = (c: Point, pieces: Piece[], others: Shape[]): boolean => {
  let own = Infinity;
  for (const p of pieces) {
    own = Math.min(own, fromPiece(c, p));
  }
  return others.every((l) => fromMiddle(c, l) > own + 1e-6);
};

/**
 * Whether a thing on the map is a problem for a label drawn on it, whose link
 * runs along `along` there: not one it only keeps off when it moves, and not
 * part of its own link.
 */
export const inTheWayOf = (label: Pick<Label, 'kind' | 'link'>, along: Point, o: Obstacle): boolean =>
  weightOf(label, along, o) === 'hard';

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
  // Where anything is not as the pass before had it (`memo`): a label with
  // nothing marked round it is found as that pass found it (ClearMemo).
  // `there`: the same for the pass of the other layout (`other`).
  let dirt: Dirt | null = null;
  let there: Dirt | null = null;
  if (memo || other) {
    if (memo && !sameNumbers(memo.region, edge)) {
      memo.region = edge;
      memo.found = [];
      memo.calm = [];
    }
    dirt = memo && memo.passes > 0 ? new Dirt() : null;
    there = other && other.passes > 0 ? new Dirt() : null;
    obstacles.forEach((o, k) => {
      const numbers = thingNumbers(o);
      if (other) {
        thingThere[k] = sameNumbers(other.things[k], numbers);
        if (there && !thingThere[k]) {
          there.thing(other.things[k]);
          there.thing(numbers);
        }
      }
      if (memo) {
        sameThing[k] = sameNumbers(memo.things[k], numbers);
        if (dirt && !sameThing[k]) {
          dirt.thing(memo.things[k]);
          dirt.thing(numbers);
        }
        memo.things[k] = numbers;
      }
    });
    for (let k = obstacles.length; dirt && k < memo!.things.length; k++) {
      dirt.thing(memo!.things[k]);
    }
    for (let k = obstacles.length; there && k < other!.things.length; k++) {
      there.thing(other!.things[k]);
    }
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
  if (dirt) {
    // A label that is not as it was: where it starts, and where it started and was drawn then.
    for (let i = 0; i < Math.max(labels.length, memo!.homes.length); i++) {
      if (!sameLabel[i]) {
        dirt.box(homeBounds[i]);
        dirt.box(memo!.homes[i]);
        dirt.box(memo!.boxes[i]);
      }
    }
  }
  if (there) {
    for (let i = 0; i < Math.max(labels.length, other!.homes.length); i++) {
      if (!labelThere[i]) {
        there.box(homeBounds[i]);
        there.box(other!.homes[i]);
        there.box(other!.boxes[i]);
      }
    }
  }
  // How deep a shape is in a thing on the map: in an arrowhead, its outline.
  const depthIn = (shape: Shape, outline: () => Point[], k: number) => {
    const depth = shapeDepth(shape, obstacles[k].shape);
    return depth > TOUCH && obstacles[k].outline ? overlapDepth(outline(), obstacles[k].outline!) : depth;
  };
  // The labels that moved, where they are now.
  const moved = new Grid();
  const drawn: Shape[] = homes.slice();
  // The box round each label that moved, where it is now.
  const drawnBoxes: Array<Box | null> = labels.map(() => null);
  let anyMoved = false;
  const place = (i: number, label: Label, spot: Spot) => {
    out[i] = spot;
    drawn[i] = shapeAt(label, spot.centre);
    drawnBoxes[i] = shapeBounds(drawn[i]);
    moved.addBox(i, drawnBoxes[i]!);
    anyMoved = true;
  };
  // Whether label `i`, or anything it meets (`met`, as a pass notes it), is
  // not as the pass before had it: the things, then the labels at home with
  // how each is to it (after -2), then the labels moved, with where (after -3).
  const changedSince = (met: number[], i: number): boolean => {
    if (!memo || !sameLabel[i]) {
      return true;
    }
    let p = 0;
    for (; met[p] !== -2; p++) {
      if (!sameThing[met[p]]) {
        return true;
      }
    }
    for (p++; met[p] !== -3; p += 2) {
      if (!sameLabel[met[p]]) {
        return true;
      }
    }
    for (p++; p < met.length; p += 3) {
      if (!sameLabel[met[p]]) {
        return true;
      }
    }
    return false;
  };

  const look = (label: Label, i: number) => {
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
    // As it was in the pass before, with nothing round it otherwise: what
    // that pass found, as that pass found it, with no gathering. It had
    // nothing in its way, or it meets what it met with as much to spend.
    if (dirt && sameLabel[i] && dirt.clean(homeBounds[i])) {
      if (memo!.calm[i] === memo!.passes - 1) {
        memo!.calm[i] = memo!.passes;
        return;
      }
      const before = memo!.when[i] === memo!.passes - 1 ? memo!.found[i] : undefined;
      if (
        before &&
        (before.allowed === allowed || (before.spent < before.allowed && before.spent < allowed)) &&
        dirt.clean(before.reach)
      ) {
        memo!.found[i] = { ...before, allowed };
        memo!.when[i] = memo!.passes;
        total += before.spent;
        if (before.spot) {
          place(i, label, before.spot);
        }
        return;
      }
    }
    // The same with the other layout's pass: what it found, unless the pass
    // before this one found it too (that is taken first, and not counted).
    if (there && labelThere[i] && there.clean(homeBounds[i])) {
      if (other!.calm[i] === other!.passes) {
        if (memo) {
          memo.calm[i] = memo.passes;
        }
        return;
      }
      const before = other!.when[i] === other!.passes ? other!.found[i] : undefined;
      if (
        before &&
        (before.allowed === allowed || (before.spent < before.allowed && before.spent < allowed)) &&
        there.clean(before.reach)
      ) {
        const was = memo && memo.when[i] === memo.passes - 1 ? memo.found[i] : undefined;
        const mine =
          was &&
          (was.allowed === allowed || (was.spent < was.allowed && was.spent < allowed)) &&
          sameMet(was.met, before.met) &&
          !changedSince(before.met, i)
            ? was
            : null;
        const known = mine ?? before;
        if (memo) {
          memo.found[i] = { met: before.met, spot: known.spot, spent: known.spent, allowed, reach: before.reach };
          memo.when[i] = memo.passes;
          memo.work += mine ? 0 : known.spent;
          memo.spared += mine ? 0 : known.spent;
        }
        total += known.spent;
        if (known.spot) {
          place(i, label, known.spot);
        }
        return;
      }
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
      if (memo) {
        memo.calm[i] = memo.passes;
      }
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
    // The labels among them: where a label starts that may move for this one.
    const softLabels: Shape[] = [];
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
        if (o.kind === 'label') {
          softLabels.push(o.shape);
        }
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
        softLabels.push(homes[j]);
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
      // Beside its line: as far off it as its own stretches go.
      const besideLine = Math.max(Math.abs(label.across), ...label.ranges.flat().map(Math.abs));
      // While a pill that has to move is looked for a spot read with its own
      // line (`near`), a spot is taken only where it is nearer its own line
      // than any other link's: a pill is read with the line it is nearest.
      let readsOwn = false;
      const reachable = (c: Point, onPath: Point) => {
        if (!label.staysOnItsSide) {
          if (!readsOwn) {
            return true;
          }
          // A distance to each line, as cheap as a test of its box.
          spent += (otherLinks.length + pieces.length) / 8;
          return nearerOwnLine(c, pieces, otherLinks);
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
      // The distances across a pill (`near`) is looked for at within `near`
      // of its line, nearest it first: beside it, half way to `near`, and at
      // `near`, on either side, as far as `within` (its stretches there) go.
      const nearAcross = (within: Array<[number, number]>) =>
        [besideLine, (besideLine + label.near!) / 2, label.near!]
          .flatMap((a) => [a, -a])
          .filter((a) => a !== label.across && within.some(([from, to]) => a >= from - 1e-9 && a <= to + 1e-9));

      // How deep a spot is in the things in its way, each counted by what it
      // costs (being covered: COVERED_COST), and how deep in the labels
      // (`onLabels`) and under the nodes (`onNodes`) among them.
      let things: { outlines: Point[][]; boxes: Box[] } | null = null;
      let onLabels = 0;
      let onNodes = 0;
      // `bare`: only a spot under no node and on no label is wanted, so one
      // that is stops being looked at there (Infinity).
      const overlapAt = (c: Point, bare = false) => {
        if (!things) {
          const outlines = hardOutlines.map((o, k) => o ?? corners(hard[k]));
          things = {
            outlines,
            boxes: outlines.map((o) => ({
              x1: Math.min(...o.map((p) => p.x)),
              y1: Math.min(...o.map((p) => p.y)),
              x2: Math.max(...o.map((p) => p.x)),
              y2: Math.max(...o.map((p) => p.y)),
            })),
          };
        }
        const { outlines, boxes } = things;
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
            if (bare && (onLabels > TOUCH || onNodes > TOUCH)) {
              return Infinity;
            }
          }
        }
        return sum;
      };
      // A pill (`near`) with no clear spot within `near` of its line: the spot
      // there in its way least, near home along its link as the spot it
      // overlaps least is looked for (below), that is under no node and on
      // no label, nor where a label starts that would have to move for it
      // (only crossed by other links' lines and arrowheads); home, when home
      // is that too and in its way no more. Undefined when neither is: the
      // pill then looks further off.
      const leastNear = (within: Array<[number, number]>): Spot | null | undefined => {
        readsOwn = true;
        const atHome = overlapAt({ x: home.cx, y: home.cy });
        spent += softLabels.length;
        const homeIsNear =
          onLabels <= TOUCH && onNodes <= TOUCH && !softLabels.some((l) => shapeDepth(home, l) > TOUCH);
        let best: Spot | undefined;
        let least = Infinity;
        // Along its link as far as its own length and height either way of
        // home, every half its length.
        const reach = label.hw + label.hh;
        const step = Math.max(2 * coarse, label.hw / 2);
        const from = Math.max(farLo, homePiece.start, label.at - reach);
        const to = Math.min(farHi, homePiece.start + homePiece.len, label.at + reach);
        const alongs: number[] = [];
        for (let k = 0; k * step <= reach + 1e-9; k++) {
          alongs.push(...(k === 0 ? [label.at] : [label.at - k * step, label.at + k * step]));
        }
        for (const across of [label.across, ...nearAcross(within)]) {
          for (const t of alongs) {
            if (t < from - 1e-9 || t > to + 1e-9 || spent >= allowed) {
              continue;
            }
            const c = centreOn(homePiece, t, across);
            if (!inside(c) || !reachable(c, centreOn(homePiece, t, 0))) {
              continue;
            }
            // Nor on a label that starts there and would have to move for it.
            spent += softLabels.length;
            const shape = shapeAt(label, c);
            if (softLabels.some((l) => shapeDepth(shape, l) > TOUCH)) {
              continue;
            }
            const sum = overlapAt(c, true);
            if (sum === Infinity) {
              continue;
            }
            const spot = { at: t, across, centre: c };
            if (sum < least - 1e-6 || (best && sum < least + 1e-6 && costOf(spot) < costOf(best) - 1e-9)) {
              least = sum;
              best = spot;
            }
          }
        }
        readsOwn = false;
        return homeIsNear && atHome <= least + 1e-6 ? null : best;
      };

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
      // The clear spot nearest home within the stretches it is looked for in
      // now (`ranges`, `lo`, `hi`): along its link at its own distance and
      // straight across; with neither, sliding along at each distance across.
      const clearSpot = (softToo: boolean): Spot | null => {
        let found: Spot | null = null;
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
        return found;
      };
      // Within its own stretch first; then, with no clear spot there, as far
      // as it may go at all. A label that takes a clear spot or none
      // (`clearOnly`) looks that far at once: it has been looked for within
      // its own stretch, by the look before this one.
      const reaches = comesBack ? [] : !further ? [false] : label.clearOnly ? [true] : [false, true];
      // Whether the spot found is clear of the soft things too.
      let foundSoft = false;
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
        found = clearSpot(softToo);
        foundSoft = softToo;
        if (found || spent >= allowed) {
          break;
        }
      }

      // A pill read with its line (`near`): a spot found further off its line
      // than beside it, and further than `near` or nearer another link's line
      // than its own, gives way to a clear spot within `near` that is read
      // with its own line, beside the line first; with none, to the spot
      // there in its way least, or home (leastNear). With neither it stands.
      let settled = false;
      const farOff = (spot: Spot) => label.near !== undefined && Math.abs(spot.across) > label.near + 1e-6;
      if (
        found &&
        label.near !== undefined &&
        Math.abs(found.across) > besideLine + 1e-6 &&
        (farOff(found) || !nearerOwnLine(found.centre, pieces, otherLinks))
      ) {
        spent += (otherLinks.length + pieces.length) / 8;
        const within = withinNear(ranges, label.near);
        const [wasRanges, wasSteps] = [ranges, acrossSteps];
        let near: Spot | null | undefined = null;
        readsOwn = true;
        // Along its link beside the line, half way to `near` and at `near`,
        // on either side, and straight across within `near`; clear of the
        // soft things too when the spot found is (a spot where a later
        // label starts is that label's to take first).
        ranges = within;
        acrossSteps = nearAcross(within);
        for (const softToo of tiers.filter((t) => t || !foundSoft)) {
          near ??= spent < allowed ? clearSpot(softToo) : null;
        }
        readsOwn = false;
        [ranges, acrossSteps] = [wasRanges, wasSteps];
        // With none: when the spot found is further off than `near`, the spot
        // within `near` in its way least, or home (leastNear). One within
        // `near` that is nearer another link's line stands: there is no
        // spot read with its own line.
        if (!near) {
          near = farOff(found) && spent < allowed ? leastNear(within) : undefined;
        }
        if (near !== undefined) {
          found = near;
          settled = near === null;
        }
      }

      // No clear spot: the one near home it overlaps least, if that beats home.
      // Never one that covers more of the labels placed before it than home
      // does: those come first, and this label's trouble is not to be theirs.
      // Nor one further under a node than home is: a node is drawn over the
      // label, and home is already as clear of its own node as it gets (#476).
      if (!found && !settled && spent < allowed && !label.clearOnly && !comesBack) {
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
      memo.found[i] = { met, spot: found, spent, allowed, reach };
      memo.when[i] = memo.passes;
      memo.work += mine ? 0 : spent;
      memo.spared += known && !mine ? spent : 0;
    }
    total += spent;
    if (found) {
      place(i, label, found);
    }
  };

  labels.forEach((label, i) => {
    look(label, i);
    // The same for the other layout's pass.
    const thereWas = other?.spots[i];
    if (
      there &&
      (thereWas === undefined ||
        (out[i] === null) !== (thereWas === null) ||
        (out[i] !== null && (out[i]!.centre.x !== thereWas!.centre.x || out[i]!.centre.y !== thereWas!.centre.y)))
    ) {
      there.box(homeBounds[i]);
      there.box(other!.boxes[i]);
      there.box(drawnBoxes[i]);
    }
    if (!memo) {
      return;
    }
    // A label drawn elsewhere than in the pass before, or not in it: where
    // it starts, since whether it stayed changed, and where it was and is.
    const [now, was] = [out[i], memo.spots[i]];
    if (
      dirt &&
      (was === undefined ||
        (now === null) !== (was === null) ||
        (now !== null && (now.centre.x !== was!.centre.x || now.centre.y !== was!.centre.y)))
    ) {
      dirt.box(homeBounds[i]);
      dirt.box(memo.boxes[i]);
      dirt.box(drawnBoxes[i]);
    }
    memo.homes[i] = homeBounds[i];
    memo.spots[i] = now;
    memo.boxes[i] = drawnBoxes[i];
  });
  if (memo) {
    memo.homes.length = memo.spots.length = memo.boxes.length = labels.length;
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
  /** A port label's segment of its link (Label.segment). */
  segment?: number;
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

/** A line's stroke as obstacles: one for each straight piece of it. `segment`: see Obstacle. */
export const lineObstacles = (points: Point[], width: number, link: number, segment?: number): Obstacle[] => {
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
      ...(segment !== undefined ? { segment } : {}),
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

/** An arrowhead as an obstacle: its outline, and the box round it. `segment`: see Obstacle. */
export const arrowObstacle = (tip: Point, p1: Point, p2: Point, link: number, segment?: number): Obstacle | null => {
  const base = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const len = Math.hypot(tip.x - base.x, tip.y - base.y);
  const wide = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (!(len > 0) || !(wide > 0)) {
    return null;
  }
  return {
    kind: 'arrow',
    link,
    ...(segment !== undefined ? { segment } : {}),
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
