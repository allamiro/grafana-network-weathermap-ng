import { Link, Node, PanelOptions, Threshold, Weathermap } from 'types';
import { fromOklab, mixOklab, Oklab, sameColor, shiftLightness, toOklab } from './scaleColor';
import { collectQueryBindings, finitePosition } from 'utils';

// What a new map, node or link starts with. Only things the editor creates
// use these: a saved map, node or link is never changed by them.

/** A new map's color scale: the five steps the demo dashboards use. */
export const DEFAULT_SCALE: Threshold[] = [
  { percent: 0, color: '#73BF69' },
  { percent: 40, color: '#FADE2A' },
  { percent: 60, color: '#FF9830' },
  { percent: 80, color: '#F2495C' },
  { percent: 95, color: '#C4162A' },
];

// The color of a new value on an empty scale: the default scale's first.
export const FIRST_SCALE_COLOR = '#73BF69';

// How far (OKLab lightness) a new value past the top of the scale is darker
// than the top value, and a new value below the bottom one lighter.
const PAST_END_STEP = 0.1;
// How far a blend that came out the same as a neighbour is moved, so its band
// shows.
const NUDGE = 0.08;

// Halfway from a to b, as a whole number when one lies strictly between them.
const between = (a: number, b: number) => {
  const mid = (a + b) / 2;
  const whole = Math.round(mid);
  return whole > a && whole < b ? whole : mid;
};

/**
 * The value Add Scale Value adds to a scale (#722). It goes between the two
 * highest values, so it splits the top band instead of adding one above the
 * top, where a percent scale runs past 100. With one value it goes halfway
 * to 100 on a percent scale (or halfway down, from 100 or more).
 *
 * Its color lies between its two neighbours', blended in OKLab at its place
 * between them, so a scale that runs from cool to hot still does: on the
 * default scale 88, 92 and 94 come out as reds between 80's and 95's. Past
 * the last value it is the last color darkened, below the first the first
 * lightened. A blend that draws the same as a neighbour is made lighter (or
 * darker) by a step, so no two bands next to each other look alike.
 * `resolve` turns a named color ("dark-red") into one it can read.
 */
export function newScaleValue(
  thresholds: Threshold[],
  mode: 'percent' | 'value',
  resolve: (color: string) => string = (c) => c
): Threshold {
  const entries = thresholds
    .filter((t) => typeof t?.percent === 'number' && Number.isFinite(t.percent))
    .map((t) => ({ percent: t.percent, color: String(t.color ?? '') }))
    .sort((a, b) => a.percent - b.percent);
  const values = entries.map((e) => e.percent);
  const top = values[values.length - 1];
  let percent = 0;
  if (values.length >= 2) {
    percent = between(values[values.length - 2], top);
  } else if (values.length === 1 && mode === 'percent') {
    percent = top < 100 ? between(top, 100) : between(0, top);
  } else if (values.length === 1) {
    percent = top + 10;
  }
  return { percent, color: blendedColor(entries, percent, resolve) };
}

function blendedColor(
  entries: Array<{ percent: number; color: string }>,
  percent: number,
  resolve: (color: string) => string
): string {
  if (entries.length === 0) {
    return FIRST_SCALE_COLOR;
  }
  // The values either side of the new one; the first of equal values above.
  const upperIndex = entries.findIndex((e) => e.percent > percent);
  const lower = upperIndex === 0 ? undefined : entries[(upperIndex < 0 ? entries.length : upperIndex) - 1];
  const upper = upperIndex < 0 ? undefined : entries[upperIndex];
  const read = (e: { color: string } | undefined) => (e ? toOklab(resolve(e.color)) : undefined);
  const [lo, hi] = [read(lower), read(upper)];
  let mixed: Oklab | undefined;
  if (lo && hi) {
    const span = upper!.percent - lower!.percent;
    mixed = mixOklab(lo, hi, span > 0 ? (percent - lower!.percent) / span : 0.5);
  } else if (lo) {
    mixed = shiftLightness(lo, -PAST_END_STEP);
  } else if (hi) {
    mixed = shiftLightness(hi, PAST_END_STEP);
  }
  if (!mixed) {
    // Neither neighbour's color can be read: the default scale's first.
    return FIRST_SCALE_COLOR;
  }
  const neighbours = [lower, upper].filter((e): e is { percent: number; color: string } => !!e);
  const clashes = (color: string) => neighbours.some((e) => sameColor(color, resolve(e.color)));
  let color = fromOklab(mixed);
  for (const step of [NUDGE, -NUDGE, 2 * NUDGE, -2 * NUDGE]) {
    if (!clashes(color)) {
      break;
    }
    color = fromOklab(shiftLightness(mixed, step));
  }
  return color;
}

/**
 * A new map's Viewbox: the shape of a new Grafana panel (#720), so the
 * panel draws it at full size or larger. A new panel is 12 x 8 grid units:
 * its map area is 238 to 246 px high on any screen, and at 1440 px wide,
 * with Grafana's menu docked as it is by default, 494 (Grafana 13) to
 * 532 px wide. The old 600 x 600 was drawn there at 0.4, with labels 3 to
 * 5 px high. 220 high leaves room to place a node 70 above or below the
 * middle line (newNodePosition), far enough that the line from Node A to
 * a node below Node B clears Node B, so Add Link can join them. A fixed
 * size, not one read from the panel: the editor's preview, where a map is
 * made, is larger than the dashboard panel it is then shown in.
 */
export const NEW_MAP_VIEWBOX = { width: 450, height: 220 };

/**
 * A new map's tooltip text size (#722): Grafana's small text size, 12 px.
 * It was 9. Saved maps keep their own; a saved map without one is given 9
 * by its migration, as before.
 */
export const NEW_MAP_TOOLTIP_FONT_SIZE = 12;

/**
 * Where a new map's Node A and Node B go, on the middle line. 230 apart, so
 * the starter link shows its line between its two n/a pills when labels are
 * drawn at the 9 px minimum (at a third of the way in from each side, the
 * pills covered the link and touched its arrowheads). Node A stays clear of
 * the color scale a new panel draws over the left of the map. Node B stays
 * 90 inside the right edge, so a new node placed from it can still go right
 * or diagonally (newNodePosition) instead of onto the starter link.
 */
export const STARTER_NODE_POSITIONS: [[number, number], [number, number]] = [
  [130, NEW_MAP_VIEWBOX.height / 2],
  [360, NEW_MAP_VIEWBOX.height / 2],
];

/**
 * What the panel says, in the editor only, while a new panel still shows the
 * starter map with nothing bound (#557): its n/a values said nothing about
 * how to start.
 */
// A no-break space keeps "A Side" and "Z Side" whole when the notice wraps.
export const STARTER_HINT =
  'Bind a link to a query: open the link under Links and pick its A\u00a0Side and Z\u00a0Side queries.';

/**
 * Whether `wm` is still the starter map a new panel gets: Node A and Node B
 * where they start, the one link between them, and no query bound anywhere.
 * A saved map with nodes or links of its own never is.
 */
export function isUntouchedStarterMap(wm: Weathermap | undefined | null): boolean {
  const nodes: unknown = wm?.nodes;
  const links: unknown = wm?.links;
  if (!wm || !Array.isArray(nodes) || !Array.isArray(links) || nodes.length !== 2 || links.length !== 1) {
    return false;
  }
  const [a, b] = nodes as Node[];
  const at = (n: Node | undefined, [x, y]: [number, number]) =>
    Array.isArray(n?.position) && n.position[0] === x && n.position[1] === y;
  if (
    a?.label !== 'Node A' ||
    b?.label !== 'Node B' ||
    !at(a, STARTER_NODE_POSITIONS[0]) ||
    !at(b, STARTER_NODE_POSITIONS[1])
  ) {
    return false;
  }
  const [link] = links as Link[];
  if (link?.nodes?.[0]?.id !== a.id || link?.nodes?.[1]?.id !== b.id) {
    return false;
  }
  return collectQueryBindings(wm).every((q) => typeof q !== 'string' || q.trim() === '');
}

/**
 * A new link's arrowheads: twice as wide as its line (8), so each end reads
 * as an arrow and the map shows its direction. At the line's own width a
 * head was only a pointed line end. A saved link without arrows of its own
 * still gets that old size (generateBasicLink, the migration's default).
 */
export const NEW_LINK_ARROWS: Link['arrows'] = { width: 16, height: 10, offset: 2 };

/** "Node 3" on a map with two nodes, or the next number no node uses yet. */
export function nextNodeLabel(nodes: Node[]): string {
  const taken = new Set(nodes.map((n) => n.label));
  let n = nodes.length + 1;
  while (taken.has(`Node ${n}`)) {
    n++;
  }
  return `Node ${n}`;
}

// A new node goes RADIUS from the node it is placed from, and no closer than
// MIN_GAP to any node; nor does a link drawn to a node pass closer than
// MIN_GAP to another node.
const RADIUS = 100;
const MIN_GAP = 60;
// Keep a new node this far inside the edge of the view.
const VIEW_MARGIN = 40;
// The directions tried around the source, in degrees (y grows downwards):
// right, below, above, left, then the diagonals. Ties go to the first.
const ANGLES = [0, 90, 270, 180, 45, 135, 315, 225];

type Point = [number, number];
// Where the panel draws a node. A saved position that can't be read (null,
// missing, not a number) stays as saved (#339, #654) and is drawn at its
// finite copy, so placement reads that copy and never writes it back.
const at = (n: Node): Point => finitePosition(n.position);
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** How close point p comes to the segment from a to b. */
const distanceToSegment = (p: Point, a: Point, b: Point) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2));
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
};
/** No node other than the two ends sits within MIN_GAP of the line between them. */
const clearLine = (nodes: Node[], a: Point, b: Point, ends: Node[]) =>
  nodes.every((n) => ends.includes(n) || distanceToSegment(at(n), a, b) >= MIN_GAP);

/**
 * Where a new node goes: RADIUS from `from` (the node it is placed from), in
 * the direction that keeps it furthest from every other node, so successive
 * nodes spread round the source instead of stacking in a column. The spot
 * stays in view (a step that would leave it stops at its edge), at least
 * MIN_GAP from every node, and with a clear line back to the source. The
 * first node of a map, or one with no free spot nearby,
 * goes to the middle of the view, as before.
 */
export function newNodePosition(nodes: Node[], from: Node | undefined, panel: PanelOptions): Point {
  const width = panel.panelSize.width;
  const height = panel.panelSize.height;
  const scale = Math.pow(1.2, panel.zoomScale || 0);
  const center: Point = [-panel.offset.x + width / 2, -panel.offset.y + height / 2];
  if (!from) {
    return center;
  }
  const snap = (v: number) =>
    panel.grid?.enabled && panel.grid.size > 0 ? Math.round(v / panel.grid.size) * panel.grid.size : Math.round(v);
  const half: Point = [(width * scale) / 2 - VIEW_MARGIN, (height * scale) / 2 - VIEW_MARGIN];
  const inView = ([x, y]: Point) => Math.abs(x - center[0]) <= half[0] && Math.abs(y - center[1]) <= half[1];
  const others = nodes.filter((n) => n !== from);
  const origin = at(from);
  // How far a step from the source along `unit` can go and stay in view. In
  // a short view, such as a new map's 200 units (#720), a full step up,
  // down or diagonally leaves it: the step stops at the edge instead, if
  // that still leaves MIN_GAP from the source (checked below).
  const reach = (unit: Point) =>
    Math.max(
      0,
      Math.min(
        ...[0, 1].map((k) =>
          Math.abs(unit[k]) < 1e-9 ? Infinity : (center[k] + Math.sign(unit[k]) * half[k] - origin[k]) / unit[k]
        )
      )
    );

  for (let ring = 1; ring <= 3; ring++) {
    let best: { spot: Point; room: number } | undefined;
    for (const angle of ANGLES) {
      const rad = (angle * Math.PI) / 180;
      const unit: Point = [Math.cos(rad), Math.sin(rad)];
      const step = Math.min(RADIUS * ring, reach(unit));
      const spot: Point = [snap(origin[0] + unit[0] * step), snap(origin[1] + unit[1] * step)];
      const room = Math.min(Infinity, ...others.map((n) => distance(at(n), spot)));
      // A clear line back to the source also keeps the spot MIN_GAP from
      // every other node: a node near the spot is near the line's end.
      if (
        inView(spot) &&
        distance(origin, spot) >= MIN_GAP &&
        clearLine(others, origin, spot, []) &&
        (!best || room > best.room)
      ) {
        best = { spot, room };
      }
    }
    if (best) {
      return best.spot;
    }
  }
  return center;
}

/**
 * The node a new node or link starts from when none is selected: the last
 * one, skipping connection (VIA) nodes, which are bends in a link rather than
 * devices.
 */
export function lastPlacedNode(nodes: Node[]): Node | undefined {
  return [...nodes].reverse().find((n) => !n.isConnection) ?? nodes[nodes.length - 1];
}

/**
 * The two ends of a new link: from the selected node (else lastPlacedNode) to
 * the nearest node it is not linked to yet whose straight line passes no
 * other node, which is usually the node a new node was placed from. Failing
 * that, the nearest clear node (a parallel link), then the nearest node.
 *
 * A connection (VIA) node takes one link in and one link out, so one that
 * already has its outgoing link does not start a link (the nearest node that
 * can start does), and one that already has its incoming link is not an end.
 * Never a self-link: with fewer than two nodes, or no allowed pair, there is
 * no link to add.
 */
export function newLinkEnds(nodes: Node[], links: Link[], selectedNodeId?: string): [Node, Node] | undefined {
  if (nodes.length < 2) {
    return undefined;
  }
  const canStart = (n: Node) => !n.isConnection || !links.some((l) => l.nodes?.[0]?.id === n.id);
  const canEnd = (n: Node) => !n.isConnection || !links.some((l) => l.nodes?.[1]?.id === n.id);
  const linked = (a: Node, b: Node) =>
    links.some((l) => {
      const ends = [l.nodes?.[0]?.id, l.nodes?.[1]?.id];
      return ends.includes(a.id) && ends.includes(b.id);
    });
  const byDistanceFrom = (origin: Node) => (a: Node, b: Node) =>
    distance(at(a), at(origin)) - distance(at(b), at(origin));

  const preferred = nodes.find((n) => n.id === selectedNodeId) ?? lastPlacedNode(nodes)!;
  const starts = [preferred, ...nodes.filter((n) => n !== preferred).sort(byDistanceFrom(preferred))];
  for (const from of starts) {
    if (!canStart(from)) {
      continue;
    }
    const ends = nodes.filter((n) => n !== from && n.id !== from.id && canEnd(n)).sort(byDistanceFrom(from));
    const clear = (to: Node) => clearLine(nodes, at(from), at(to), [from, to]);
    const to =
      ends.find((n) => !linked(from, n) && clear(n)) ??
      ends.find(clear) ??
      ends.find((n) => !linked(from, n)) ??
      ends[0];
    if (to) {
      return [from, to];
    }
  }
  return undefined;
}
