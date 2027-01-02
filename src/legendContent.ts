// The legends keep clear of what the map draws (#557): its nodes, links,
// value pills, port labels and ✕ badges.
//
// A legend is placed at a saved position, a percentage of the panel, at its
// own pixel size, while the map scales with the panel: on a smaller panel a
// legend saved beside the map lies over it. A legend that covers none of the
// map's content stays exactly where it was. One that covers some moves the
// least distance to a spot where it covers none, and there it keeps `gap` px
// from the content, as it does from the other legends. With no such spot in
// the panel it stays where it was: moved, it would still cover the map, only
// elsewhere, and a saved map would change for nothing. (The compact legend,
// compactLegend.ts, has no spot of its own to keep, and docks where it covers
// the least.) Covering is hiding: a color scale with no background paints
// nothing in its padding, so content under the padding alone doesn't move it.
//
// The content is given in the panel's CSS pixels, as the map draws it in its
// saved view: the legend stays put while a viewer pans or zooms, as the
// compact legend does. A large map has thousands of boxes and lines, so the
// spot isn't looked for among their edges, as the legends keep off each other
// (legendPlacement.ts): the content is drawn once into a coarse grid of the
// panel, each box and line grown by the gap, and every spot on a lattice
// around the legend's own is read from the grid's running totals in constant
// time. The nearest clear one is then moved back toward the legend's own
// spot, against the content itself, until it is the gap from what stops it.
// The grid misses room that is only just enough, so straight up, down, left
// and right are also tried against the content itself, past each thing in
// the legend's way: the nearest straight move is exact, and a diagonal one
// is the nearest to within a cell or two of the grid.
// The grid is worked out once for each content, and a legend's spot once for
// each place it is asked for: a render that changes neither reads the answer.
//
// The corner timestamp keeps the gap from the content too (#722), moving
// only along the bottom edge, or else the top: clearAlongRow, at the end.
import type { Box } from './legendPlacement';

/** A link's line on the panel: from one end to the other, `half` px wide either side. */
export type Line = { x1: number; y1: number; x2: number; y2: number; half: number };

/**
 * What the map draws, in the panel's CSS pixels from its top-left corner:
 * `boxes` for its nodes, value pills, port labels and ✕ badges, `lines` for
 * its links, `nodes` for its nodes alone (their boxes are among `boxes`
 * too), and `turns` for where its links turn, a box the line's width round
 * each (turnsOf): on a small panel a legend that can't keep clear of
 * everything keeps clear of the nodes and of where the links turn (#722).
 * Made again only when the map changes: what is worked out for a content is
 * kept with it.
 */
export type MapContent = { boxes: Box[]; lines: Line[]; nodes?: Box[]; turns?: Box[] };

type Size = { width: number; height: number };
type Rect = { x1: number; y1: number; x2: number; y2: number };
type Point = { x: number; y: number };

// As the legends are placed: within half a pixel of an edge is clear of it.
const SLACK = 0.5;
// Rounding error in a spot worked out to be exactly the gap from something.
const EPS = 1e-6;

/**
 * Where a link's line turns (#722): each point of its path where it changes
 * direction, at a waypoint or along a rounded corner. A legend over a line
 * where it runs straight leaves it to be followed, in on one side and out
 * on the other; over a turn it hides where the line goes. A point the line
 * runs straight through, or one given again, is no turn, and the path's two
 * ends are not either: a line ends at its node, or at a VIA point, which
 * the caller adds.
 */
export const turnsOf = (path: Point[]): Point[] => {
  const points = path.filter((p, i) => i === 0 || Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) > EPS);
  return points.slice(1, -1).filter((at, k) => {
    const from = points[k];
    const to = points[k + 2];
    const ax = at.x - from.x;
    const ay = at.y - from.y;
    const bx = to.x - at.x;
    const by = to.y - at.y;
    // Off the line it came along, or back along it.
    return Math.abs(ax * by - ay * bx) > EPS * Math.hypot(ax, ay) * Math.hypot(bx, by) || ax * bx + ay * by < 0;
  });
};
// The grid has at most about this many cells, and a legend is tried at no
// more spots: its cells are 2 px, or as large as that takes on a big panel.
const MAX_CELLS = 250000;
// How many of a legend's spots are remembered for one content.
const MAX_SPOTS = 64;
// Spots this many cells further than the nearest on the grid are tried too.
const NEAR_CELLS = 3;

const rectOf = (box: Box, grow = 0): Rect => ({
  x1: box.left - grow,
  y1: box.top - grow,
  x2: box.left + box.width + grow,
  y2: box.top + box.height + grow,
});

// How far a point is from a rectangle: 0 inside it.
const pointToRect = (x: number, y: number, r: Rect) =>
  Math.hypot(Math.max(r.x1 - x, 0, x - r.x2), Math.max(r.y1 - y, 0, y - r.y2));

// How far a point is from a line.
const pointToLine = (x: number, y: number, l: Line) => {
  const dx = l.x2 - l.x1;
  const dy = l.y2 - l.y1;
  const length2 = dx * dx + dy * dy;
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - l.x1) * dx + (y - l.y1) * dy) / length2)) : 0;
  return Math.hypot(l.x1 + t * dx - x, l.y1 + t * dy - y);
};

// Whether a line crosses or touches a rectangle (Liang-Barsky).
const lineMeetsRect = (l: Line, r: Rect) => {
  let t0 = 0;
  let t1 = 1;
  const dx = l.x2 - l.x1;
  const dy = l.y2 - l.y1;
  const edges = [
    [-dx, l.x1 - r.x1],
    [dx, r.x2 - l.x1],
    [-dy, l.y1 - r.y1],
    [dy, r.y2 - l.y1],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
      continue;
    }
    const t = q / p;
    if (p < 0) {
      t0 = Math.max(t0, t);
    } else {
      t1 = Math.min(t1, t);
    }
    if (t0 > t1) {
      return false;
    }
  }
  return true;
};

// How far a line's centre is from a rectangle: 0 where they meet. Apart, the
// two are nearest at an end of the line or a corner of the rectangle.
const lineToRect = (l: Line, r: Rect) =>
  r.x1 > r.x2 || r.y1 > r.y2
    ? Infinity
    : lineMeetsRect(l, r)
      ? 0
      : Math.min(
          pointToRect(l.x1, l.y1, r),
          pointToRect(l.x2, l.y2, r),
          pointToLine(r.x1, r.y1, l),
          pointToLine(r.x2, r.y1, l),
          pointToLine(r.x2, r.y2, l),
          pointToLine(r.x1, r.y2, l)
        );

const shows = (box: Box) => box.width > 0 && box.height > 0;

// Whether two boxes share more than the slack: touching isn't covering.
const overlaps = (a: Box, b: Box) =>
  a.left < b.left + b.width - SLACK &&
  b.left < a.left + a.width - SLACK &&
  a.top < b.top + b.height - SLACK &&
  b.top < a.top + a.height - SLACK;

/**
 * Whether a legend at `box` covers any of the map's content: more than half
 * a pixel of a box, or of a line's width.
 */
export const coversContent = (box: Box, content: MapContent): boolean => {
  const within = rectOf(box, -SLACK);
  return (
    content.boxes.some((b) => shows(b) && overlaps(box, b)) ||
    content.lines.some((l) => {
      const apart = lineToRect(l, within);
      return apart === 0 || apart < l.half;
    })
  );
};

// The content drawn into a grid of the room, each box and line grown by the
// gap: `sum` is its running total, how many cells are taken above and left of
// each cell corner, so the cells taken under any box are read in four looks.
type Grid = { key: string; cell: number; cols: number; rows: number; sum: Int32Array };

const gridOf = (content: MapContent, room: Size, gap: number, key: string): Grid => {
  const cell = Math.max(2, Math.ceil(Math.sqrt((room.width * room.height) / MAX_CELLS)));
  const cols = Math.max(1, Math.ceil(room.width / cell));
  const rows = Math.max(1, Math.ceil(room.height / cell));
  const taken = new Uint8Array(cols * rows);
  content.boxes.filter(shows).forEach((box) => {
    const r = rectOf(box, gap);
    const x1 = Math.max(0, Math.floor(r.x1 / cell));
    const x2 = Math.min(cols - 1, Math.ceil(r.x2 / cell) - 1);
    const y1 = Math.max(0, Math.floor(r.y1 / cell));
    const y2 = Math.min(rows - 1, Math.ceil(r.y2 / cell) - 1);
    // Wholly off the room (a saved zoom or offset can put a node there): it
    // takes none of it. Left of it, its last column is below zero, which
    // fill() would count back from the end of the grid.
    if (x2 < x1 || y2 < y1) {
      return;
    }
    for (let y = y1; y <= y2; y++) {
      taken.fill(1, y * cols + x1, y * cols + x2 + 1);
    }
  });
  content.lines.forEach((l) => {
    // Along the axis it runs along most, u, a column of cells at a time: the
    // cells its width reaches there on the other axis, v.
    const reach = l.half + gap;
    const steep = Math.abs(l.y2 - l.y1) > Math.abs(l.x2 - l.x1);
    const ends = steep ? [l.y1, l.x1, l.y2, l.x2] : [l.x1, l.y1, l.x2, l.y2];
    const [ua, va, ub, vb] = ends[0] <= ends[2] ? ends : [ends[2], ends[3], ends[0], ends[1]];
    const slope = ub > ua ? (vb - va) / (ub - ua) : 0;
    const across = reach * Math.sqrt(1 + slope * slope);
    const [nu, nv] = steep ? [rows, cols] : [cols, rows];
    const from = Math.max(0, Math.floor((ua - reach) / cell));
    const to = Math.min(nu - 1, Math.floor((ub + reach) / cell));
    for (let u = from; u <= to; u++) {
      const v1 = va + (Math.min(ub, Math.max(ua, u * cell)) - ua) * slope;
      const v2 = va + (Math.min(ub, Math.max(ua, (u + 1) * cell)) - ua) * slope;
      const lo = Math.max(0, Math.floor((Math.min(v1, v2) - across) / cell));
      const hi = Math.min(nv - 1, Math.floor((Math.max(v1, v2) + across) / cell));
      for (let v = lo; v <= hi; v++) {
        taken[steep ? u * cols + v : v * cols + u] = 1;
      }
    }
  });
  const sum = new Int32Array((cols + 1) * (rows + 1));
  for (let y = 0; y < rows; y++) {
    let row = 0;
    for (let x = 0; x < cols; x++) {
      row += taken[y * cols + x];
      sum[(y + 1) * (cols + 1) + x + 1] = sum[y * (cols + 1) + x + 1] + row;
    }
  }
  return { key, cell, cols, rows, sum };
};

// What is kept with a content: its grid for the room it was last asked for,
// and the spots already worked out (null: the legend is clear where it is).
const kept = new WeakMap<MapContent, { grid?: Grid; covers: Map<string, boolean>; spots: Map<string, Box | null> }>();

// The spots a legend is tried at along one axis: its own, and every `step`
// from it either way, as far as `max`; and the two ends.
const lattice = (own: number, max: number, step: number): number[] => {
  const from = Math.min(Math.max(own, 0), max);
  const out = [0];
  for (let v = from - Math.floor(from / step) * step; v < max; v += step) {
    if (v > 0) {
      out.push(v);
    }
  }
  if (max > 0) {
    out.push(max);
  }
  return out;
};

const clampTo = (v: number, max: number) => Math.min(Math.max(v, 0), max);

const search = (box: Box, others: Box[], room: Size, gap: number, content: MapContent, grid: Grid): Box => {
  const { cell, cols, rows, sum } = grid;
  const lefts = lattice(box.left, room.width - box.width, cell);
  const tops = lattice(box.top, room.height - box.height, cell);
  // The grid's cells under the legend at each spot: from x1 to x2 across,
  // and from y1 to y2 down, as places in the running total.
  const x1 = lefts.map((left) => clampTo(Math.floor(left / cell), cols));
  const x2 = lefts.map((left) => clampTo(Math.ceil((left + box.width) / cell), cols));
  const y1 = tops.map((top) => clampTo(Math.floor(top / cell), rows) * (cols + 1));
  const y2 = tops.map((top) => clampTo(Math.ceil((top + box.height) / cell), rows) * (cols + 1));
  // Less than the gap from another overlay: across, and down.
  const besideX = others.map((o) =>
    lefts.map((left) => left < o.left + o.width + gap - EPS && o.left - gap + EPS < left + box.width)
  );
  const besideY = others.map((o) =>
    tops.map((top) => top < o.top + o.height + gap - EPS && o.top - gap + EPS < top + box.height)
  );
  const clearAtSpot = (i: number, j: number) =>
    sum[y2[j] + x2[i]] - sum[y1[j] + x2[i]] - sum[y2[j] + x1[i]] + sum[y1[j] + x1[i]] === 0 &&
    !others.some((_, k) => besideX[k][i] && besideY[k][j]);
  // How far the nearest clear spot on the lattice is.
  let nearest = Infinity;
  for (let j = 0; j < tops.length; j++) {
    const dy = tops[j] - box.top;
    for (let i = 0; i < lefts.length; i++) {
      const dx = lefts[i] - box.left;
      const far = dx * dx + dy * dy;
      if (far < nearest && clearAtSpot(i, j)) {
        nearest = far;
      }
    }
  }
  // The grid is coarse, and takes a cell that the content only touches: the
  // nearest spot on it can be a few pixels further than one in another
  // direction is. So the nearest in each of 16 directions is kept, of those
  // within a few cells of the nearest of all, and each is moved back toward
  // the legend's own spot before they are compared.
  const furthest = Math.sqrt(nearest) + NEAR_CELLS * cell;
  const ways: Array<{ left: number; top: number; far: number } | undefined> = [];
  for (let j = 0; nearest < Infinity && j < tops.length; j++) {
    const dy = tops[j] - box.top;
    if (Math.abs(dy) > furthest) {
      continue;
    }
    for (let i = 0; i < lefts.length; i++) {
      const dx = lefts[i] - box.left;
      const far = dx * dx + dy * dy;
      if (far > furthest * furthest || !clearAtSpot(i, j)) {
        continue;
      }
      const way = (Math.round(Math.atan2(dy, dx) / (Math.PI / 8)) + 16) % 16;
      if (!ways[way] || far < ways[way].far) {
        ways[way] = { left: lefts[i], top: tops[j], far };
      }
    }
  }
  // Back toward its own spot, against the content itself, grown by the gap:
  // straight back, then along each axis, as far as it stays clear.
  const found = ways.filter((way) => way !== undefined);
  // What the legend can meet on the way: the content within the gap of
  // where it is and where each of those spots is.
  // (With no spot on the grid, anywhere in the room.)
  const span = Math.min(furthest, room.width + room.height);
  const reach = rectOf(
    { left: box.left - span, top: box.top - span, width: box.width + 2 * span, height: box.height + 2 * span },
    gap
  );
  const boxes = content.boxes.filter(
    (b) =>
      shows(b) && b.left < reach.x2 && b.left + b.width > reach.x1 && b.top < reach.y2 && b.top + b.height > reach.y1
  );
  const lines = content.lines.filter((l) => lineToRect(l, reach) < l.half + EPS);
  // Whether the legend at a spot is in the room and the gap from each of
  // these: the overlays and the content's boxes, and its lines.
  type Spot = { left: number; top: number };
  const clearAmong = (solid: Box[], among: Line[]) => (left: number, top: number) => {
    const r = { x1: left, y1: top, x2: left + box.width, y2: top + box.height };
    return (
      left >= -EPS &&
      top >= -EPS &&
      r.x2 <= room.width + EPS &&
      r.y2 <= room.height + EPS &&
      solid.every(
        (b) =>
          r.x1 >= b.left + b.width + gap - EPS ||
          b.left - gap >= r.x2 - EPS ||
          r.y1 >= b.top + b.height + gap - EPS ||
          b.top - gap >= r.y2 - EPS
      ) &&
      among.every((l) => lineToRect(l, r) >= l.half + gap - EPS)
    );
  };
  const solid = [...others, ...boxes];
  const round = (v: number) => Math.round(v * 100) / 100;
  const settle = (way: Spot, clearAt: (left: number, top: number) => boolean) => {
    let at = { left: way.left, top: way.top };
    if (clearAt(at.left, at.top)) {
      const toward = (to: Spot) => {
        if (clearAt(to.left, to.top)) {
          at = to;
          return;
        }
        const from = at;
        let [near, far] = [0, 1];
        for (let k = 0; k < 24; k++) {
          const t = (near + far) / 2;
          if (clearAt(from.left + (to.left - from.left) * t, from.top + (to.top - from.top) * t)) {
            near = t;
          } else {
            far = t;
          }
        }
        at = { left: from.left + (to.left - from.left) * near, top: from.top + (to.top - from.top) * near };
      };
      toward({ left: box.left, top: box.top });
      for (let pass = 0; pass < 2; pass++) {
        toward({ left: box.left, top: at.top });
        toward({ left: at.left, top: box.top });
      }
    }
    const [left, top] = [round(at.left), round(at.top)];
    return { left, top, far: Math.hypot(left - box.left, top - box.top) };
  };
  // On its way back a legend meets only what is between the two spots.
  const settled = found.map((way) => {
    const swept: Rect = {
      x1: Math.min(way.left, box.left) - gap,
      y1: Math.min(way.top, box.top) - gap,
      x2: Math.max(way.left, box.left) + box.width + gap,
      y2: Math.max(way.top, box.top) + box.height + gap,
    };
    return settle(
      way,
      clearAmong(
        solid.filter(
          (b) => b.left < swept.x2 && b.left + b.width > swept.x1 && b.top < swept.y2 && b.top + b.height > swept.y1
        ),
        lines.filter((l) => lineToRect(l, swept) < l.half + EPS)
      )
    );
  });
  // Straight up, down, left and right, the ways a legend most often goes,
  // against the content itself: the grid has no spot where the room is only
  // just enough (a legend 2 px under the panel's edge once it is clear of a
  // node, or between two rows of nodes just its own height apart). Along
  // each way the legend is tried just past each thing in it, the nearest
  // first, no further than the nearest spot found so far. Only what is in
  // its way can stop it there: what is above or below it, going up or down.
  const within = Math.min(...settled.map((spot) => spot.far), Infinity);
  const straight = (upDown: boolean) => {
    const [own, size, max] = upDown
      ? [box.left, box.width, room.height - box.height]
      : [box.top, box.height, room.width - box.width];
    const from = upDown ? box.top : box.left;
    const inWay = (lo: number, hi: number) => lo < own + size - EPS && hi > own + EPS;
    const span = (r: Rect) => (upDown ? [r.x1, r.x2, r.y1, r.y2] : [r.y1, r.y2, r.x1, r.x2]);
    const boxesInWay = solid.filter((b) => inWay(span(rectOf(b, gap))[0], span(rectOf(b, gap))[1]));
    const boundsOf = (l: Line): Rect => ({
      x1: Math.min(l.x1, l.x2) - l.half - gap,
      y1: Math.min(l.y1, l.y2) - l.half - gap,
      x2: Math.max(l.x1, l.x2) + l.half + gap,
      y2: Math.max(l.y1, l.y2) + l.half + gap,
    });
    const linesInWay = lines.filter((l) => inWay(span(boundsOf(l))[0], span(boundsOf(l))[1]));
    const clearAt = clearAmong(boxesInWay, linesInWay);
    const at = (v: number): Spot => (upDown ? { left: box.left, top: v } : { left: v, top: box.top });
    const past = [...boxesInWay.map((b) => rectOf(b, gap)), ...linesInWay.map(boundsOf)].flatMap((r) => [
      span(r)[2] - (upDown ? box.height : box.width),
      span(r)[3],
    ]);
    [true, false].forEach((before) => {
      const clear = [...past, before ? 0 : max]
        .filter(
          (v) => v >= -EPS && v <= max + EPS && (before ? v < from : v > from) && Math.abs(v - from) < within + EPS
        )
        .sort((a, b) => Math.abs(a - from) - Math.abs(b - from))
        .find((v) => clearAt(at(v).left, at(v).top));
      if (clear !== undefined) {
        settled.push(settle(at(clear), clearAt));
      }
    });
  };
  straight(true);
  straight(false);
  if (settled.length === 0) {
    return box;
  }
  // The nearest: of spots as near, the one further up, then further left.
  // As near, as far up: within a twentieth of a pixel, which is more than
  // the rounding of a spot worked out two ways.
  const differ = (a: number, b: number) => (Math.abs(a - b) > 0.05 ? a - b : 0);
  const best = settled.reduce((a, b) =>
    (differ(b.far, a.far) || differ(b.top, a.top) || differ(b.left, a.left)) < 0 ? b : a
  );
  return { ...box, left: best.left, top: best.top };
};

/**
 * Where a legend at `box` goes to be clear of the map's content: `box`
 * itself where it covers none of it. Else the nearest spot inside `room`
 * that is `gap` px from the content and from every one of `others` (the
 * overlays it is clear of already); or, with no such spot, `box`. A legend
 * that doesn't fit the room stays where it is.
 *
 * `ink` is the part of the box that is painted, for a legend with padding
 * and no background: only content under that is covered, so content under
 * the unpainted padding, which hides nothing, moves no legend. Once it
 * moves, its whole box keeps the gap.
 *
 * `others` may be a function: it is called only for a legend that covers
 * content, so a legend clear of the map costs no reading of the page.
 */
export const clearOfContent = (
  box: Box,
  others: Box[] | (() => Box[]),
  room: Size,
  gap: number,
  content: MapContent,
  ink: Box = box
): Box => {
  if (!shows(box) || box.width > room.width + SLACK || box.height > room.height + SLACK) {
    return box;
  }
  let held = kept.get(content);
  if (!held) {
    held = { covers: new Map(), spots: new Map() };
    kept.set(content, held);
  }
  const n = (v: number) => Math.round(v * 100) / 100;
  const of = (b: Box) => `${n(b.left)},${n(b.top)},${n(b.width)},${n(b.height)}`;
  const gridKey = `${n(room.width)},${n(room.height)},${gap}`;
  const own = [of(box), of(ink), gridKey].join('|');
  let covers = held.covers.get(own);
  if (covers === undefined) {
    covers = coversContent(ink, content);
    if (held.covers.size >= MAX_SPOTS) {
      held.covers.clear();
    }
    held.covers.set(own, covers);
  }
  if (!covers) {
    return box;
  }
  const overlays = typeof others === 'function' ? others() : others;
  const key = [own, ...overlays.map(of)].join('|');
  const known = held.spots.get(key);
  if (known !== undefined) {
    return known ?? box;
  }
  if (held.grid?.key !== gridKey) {
    held.grid = gridOf(content, room, gap, gridKey);
  }
  const spot = search(box, overlays, room, gap, content, held.grid);
  if (held.spots.size >= MAX_SPOTS) {
    held.spots.clear();
  }
  held.spots.set(key, spot);
  return spot ?? box;
};

// What is kept with a content for the corner timestamp (#722): where along
// its row it goes, for each place it is asked for (null: clear where it is;
// false: no spot).
const rowSpots = new WeakMap<MapContent, Map<string, number | null | false>>();

// Between a left the box is too near the line at and one it is clear of,
// the left where it is just clear: the line's distance to the box falls and
// then rises as the box slides along, so this is one edge of the lefts it
// is too near at.
const clearEdge = (near: number, clear: number, tooNear: (left: number) => boolean) => {
  let [a, b] = [near, clear];
  for (let k = 0; k < 40; k++) {
    const mid = (a + b) / 2;
    if (tooNear(mid)) {
      a = mid;
    } else {
      b = mid;
    }
  }
  return b;
};

// The lefts on its row at which a box is nearer than the gap to the map's
// content, or to `others`: an open interval for each box and line near the
// row. Slid along the row, a box comes nearer to each, and then goes away.
const tooNearAlong = (box: Box, gap: number, boxes: Box[], lines: Line[]): Array<[number, number]> => {
  const { top, width } = box;
  const bottom = top + box.height;
  const out: Array<[number, number]> = [];
  boxes.forEach((b) => {
    if (shows(b) && b.top - gap < bottom - EPS && b.top + b.height + gap > top + EPS) {
      out.push([b.left - gap - width, b.left + b.width + gap]);
    }
  });
  lines.forEach((l) => {
    const reach = l.half + gap;
    // The point of the line nearest the row: one inside it, where the line
    // crosses it, else its end nearer it. With the box across that point,
    // the line is as near the box as it gets.
    let x: number;
    let apart: number;
    if (Math.max(l.y1, l.y2) >= top && Math.min(l.y1, l.y2) <= bottom) {
      const dy = l.y2 - l.y1;
      const t =
        Math.abs(dy) < EPS
          ? 0.5
          : (Math.max(0, Math.min(1, (top - l.y1) / dy)) + Math.max(0, Math.min(1, (bottom - l.y1) / dy))) / 2;
      x = l.x1 + (l.x2 - l.x1) * t;
      apart = 0;
    } else {
      const from = (y: number) => Math.max(top - y, y - bottom);
      [x, apart] = from(l.y1) <= from(l.y2) ? [l.x1, from(l.y1)] : [l.x2, from(l.y2)];
    }
    if (apart >= reach - EPS) {
      return;
    }
    const tooNear = (left: number) => lineToRect(l, { x1: left, y1: top, x2: left + width, y2: bottom }) < reach - EPS;
    const across = x - width / 2;
    // Past either end of the line by more than its reach, the box is clear of it.
    out.push([
      clearEdge(across, Math.min(l.x1, l.x2) - reach - width - 1, tooNear),
      clearEdge(across, Math.max(l.x1, l.x2) + reach + 1, tooNear),
    ]);
  });
  return out;
};

/** Space round a box, on each side: the timestamp's padding round its text. */
export type Sides = { left: number; top: number; right: number; bottom: number };
export const NO_SIDES: Sides = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * Where the corner timestamp goes to keep clear of the map's content
 * (#722): `box`, the box of its text where it is, if its box, `pad` round
 * its text included, is `gap` px from all of the content (with `stay`, as
 * in its own corner). Else the nearest spot along its row, its text's left
 * from `from` to `to` (where the other corner puts it, and its own), where
 * its box is `gap` px from the content and from each of `others`, the
 * overlays it keeps clear of; or undefined, with no such spot.
 *
 * Nearer than the gap is too near, not only over: the timestamp is no legend
 * a user put there, and with a node or a link just past its padding it reads
 * as touching it. Its padding counts: it is the room the timestamp keeps from
 * the panel's edges, and from a legend beside it on the same line, which
 * would read as one line with it without.
 *
 * `contentPad` is the padding it keeps the gap from the content with, where
 * that is not `pad`: none, when there is no room for it (placeLegends).
 */
export const clearAlongRow = (
  box: Box,
  others: Box[],
  gap: number,
  content: MapContent,
  from: number,
  to: number,
  pad: Sides = NO_SIDES,
  stay = true,
  contentPad: Sides = pad
): Box | undefined => {
  if (!shows(box)) {
    return box;
  }
  let held = rowSpots.get(content);
  if (!held) {
    held = new Map();
    rowSpots.set(content, held);
  }
  const n = (v: number) => Math.round(v * 100) / 100;
  const of = (b: Box) => `${n(b.left)},${n(b.top)},${n(b.width)},${n(b.height)}`;
  const padBy = (by: Sides) => ({
    left: box.left - by.left,
    top: box.top - by.top,
    width: box.width + by.left + by.right,
    height: box.height + by.top + by.bottom,
  });
  const padded = padBy(pad);
  const fromContent = padBy(contentPad);
  const key = [of(box), of(padded), of(fromContent), n(from), n(to), gap, stay, ...others.map(of)].join('|');
  let left = held.get(key);
  if (left === undefined) {
    const clearAt = (x: number, near: Array<[number, number]>) =>
      near.every(([lo, hi]) => x <= lo + EPS || x >= hi - EPS);
    // Worked out for its box, and given for its text's left.
    const ofText = (near: Array<[number, number]>, by: Sides) =>
      near.map(([lo, hi]): [number, number] => [lo + by.left, hi + by.left]);
    const ofContent = ofText(tooNearAlong(fromContent, gap, content.boxes, content.lines), contentPad);
    if (stay && clearAt(box.left, ofContent)) {
      left = null;
    } else {
      const near = [...ofContent, ...ofText(tooNearAlong(padded, gap, others, []), pad)];
      // The nearest clear left is where it is, or where something it is too
      // near ends, or a corner; of two as near, the one nearer its own corner.
      let best: number | undefined;
      let far = Infinity;
      [box.left, from, to, ...near.flat()].forEach((x) => {
        const d = Math.abs(x - box.left);
        if (
          x >= from - EPS &&
          x <= to + EPS &&
          (d < far - EPS || (d <= far + EPS && best !== undefined && x > best)) &&
          clearAt(x, near)
        ) {
          best = Math.min(Math.max(x, from), to);
          far = d;
        }
      });
      left = best ?? false;
    }
    if (held.size >= MAX_SPOTS) {
      held.clear();
    }
    held.set(key, left);
  }
  return left === null ? box : left === false ? undefined : { ...box, left };
};
