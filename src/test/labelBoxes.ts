// The text labels a rendered map shows, as boxes in the svg's viewBox units,
// and where they overlap each other or run past the viewBox (#722). Read from
// the panel's own markup, so they are the labels as its placement code put
// them, sized with the same rules it places them by:
//
// - value label: its pill, the <rect> under the text, plus half its 2 px
//   border (valueLabelPills in WeathermapPanel.tsx);
// - port label: the text, measured with measureText, 1 px either side, 1 em
//   tall with its middle 0.3 em above the baseline, turned with the link
//   (portLabelShape in WeathermapPanel.tsx, the #480 clearance rule);
// - node: the box its label is drawn in, and its icon (MapNode), as the
//   panel's #476 rule keeps link labels clear of them.
//
// The same rules as src/test/labelGeometry.ts of the #545 work (not on main
// yet), including measureTextLikeABrowser; the two are to become one module.
//
// Boxes keep their rotation: two port labels on a diagonal link can pass
// close by without touching, which an axis-aligned box would call an overlap.
//
// A label is also read against the links (#722): the line or an arrowhead of
// a link that is not the label's own, drawn through a port label or under a
// value pill, is a problem as an overlap is (`link "A–Z" × value "1.2 Gb/s"`).
// A port label is bare text: any line through it counts. A pill is opaque
// and drawn over the lines, so a line that just crosses under it hides
// nothing of the value, and in a mesh every pill has one: for a pill a line
// counts only when it runs along the pill's own link (within ALONG_DEGREES of
// it, a parallel neighbour the pill would seem to sit on), and an arrowhead
// always. A port label's own link is the one drawn nearest its point: it
// hangs off a point on it. A pill's is found by the order they are drawn in
// (ownLinks): a pill may sit beside its line (labelClearance.ts), nearer the
// line of a link that crosses there. To a label, as to the panel (linkChains
// in WeathermapPanel.tsx), the segments of a VIA chain are one link, whatever
// anchors they use at the VIA point, and so are links drawn on one and the
// same line: on its own it is on the others too.
import { measureText } from 'utils';
import { ALONG_DEGREES } from '../labelClearance';

/** Text measured as a browser does, about 0.55 em a character, so a larger font makes a wider label. */
export const textWidth = (text: string, fs: number) => text.length * 0.55 * fs;

// jsdom's canvas mock measures 1 px a character at any size. utils keeps one
// canvas context, made on first use, so this goes in before anything renders
// (call it at the top of a test file). The panel then places its labels with
// the same widths this module sizes them by.
export const measureTextLikeABrowser = () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  beforeAll(() => {
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const ctx = (originalGetContext as (...a: unknown[]) => unknown).apply(
        this,
        args
      ) as CanvasRenderingContext2D | null;
      if (ctx && args[0] === '2d') {
        ctx.measureText = (text: string) => {
          const fs = parseFloat(ctx.font);
          return { width: textWidth(text, fs), actualBoundingBoxAscent: 0.7 * fs } as TextMetrics;
        };
      }
      return ctx;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterAll(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  });
};

export type LabelKind = 'value' | 'port' | 'node' | 'icon' | 'background';

export interface Point {
  x: number;
  y: number;
}

export interface LabelBox {
  kind: LabelKind;
  text: string;
  // unique within the map: `value "1.2 Gb/s"`, then `value "1.2 Gb/s" #2`...
  key: string;
  // corners in order, in viewBox units
  corners: Point[];
  // a node's box and icon share one: they are one thing, not an overlap
  node?: number;
  // a value or port label's point: the pill's centre, or the point on its
  // link a port label is drawn from.
  at?: Point;
  // a value label: which group of them it is drawn in (the A sides', then
  // the Z sides'). Each group is drawn in link order: see ownLinks.
  group?: number;
}

export type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

// An SVG transform attribute (translate, rotate, scale, matrix) as a matrix.
export const parseTransform = (value: string | null): Matrix => {
  let m = IDENTITY;
  for (const [, op, args] of (value ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    let n: Matrix;
    switch (op) {
      case 'translate':
        n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
        break;
      case 'scale':
        n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
        break;
      case 'rotate': {
        const r = ((a[0] ?? 0) * Math.PI) / 180;
        const [cx, cy] = [a[1] ?? 0, a[2] ?? 0];
        n = multiply(multiply([1, 0, 0, 1, cx, cy], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [
          1,
          0,
          0,
          1,
          -cx,
          -cy,
        ]);
        break;
      }
      case 'matrix':
        n = a.slice(0, 6) as Matrix;
        break;
      default:
        throw new Error(`labelBoxes: unsupported transform ${op}(${args})`);
    }
    m = multiply(m, n);
  }
  return m;
};

export const apply = (m: Matrix, p: Point): Point => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});

// The element's transform and every ancestor's up to the svg, or null when
// the element or an ancestor is not drawn.
export const toViewBox = (el: Element, svg: Element): Matrix | null => {
  let m = IDENTITY;
  for (let e: Element | null = el; e && e !== svg; e = e.parentElement) {
    if (e.getAttribute('display') === 'none' || e.getAttribute('visibility') === 'hidden') {
      return null;
    }
    if (e.getAttribute('opacity') === '0') {
      return null;
    }
    m = multiply(parseTransform(e.getAttribute('transform')), m);
  }
  return m;
};

const num = (el: Element, attr: string) => parseFloat(el.getAttribute(attr) ?? '0') || 0;

// A rectangle in an element's own units, as viewBox corners.
const corners = (m: Matrix, x1: number, y1: number, x2: number, y2: number): Point[] =>
  [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ].map((p) => apply(m, p));

/** The map's svg: the one with the map's viewBox. */
export const mapSvg = (root: Element): SVGSVGElement | null => root.querySelector<SVGSVGElement>('svg[id^="nw-"]');

/** Every value, port and node label the map shows, in drawing order. */
export const labelBoxes = (svg: Element): LabelBox[] => {
  const out: Array<Omit<LabelBox, 'key'>> = [];

  const groups: Array<Element | null> = [];
  svg.querySelectorAll('g[data-testid="link-value-label"]').forEach((g) => {
    const rect = g.querySelector(':scope > rect');
    const m = toViewBox(g, svg);
    if (!rect || !m) {
      return;
    }
    if (!groups.includes(g.parentElement)) {
      groups.push(g.parentElement);
    }
    const half = num(rect, 'stroke-width') / 2;
    const [x, y] = [num(rect, 'x'), num(rect, 'y')];
    const [w, h] = [num(rect, 'width'), num(rect, 'height')];
    out.push({
      kind: 'value',
      text: (g.textContent ?? '').trim(),
      corners: corners(m, x - half, y - half, x + w + half, y + h + half),
      at: apply(m, { x: x + w / 2, y: y + h / 2 }),
      group: groups.indexOf(g.parentElement),
    });
  });

  // Port labels: the only text the map sets on the baseline, in a group
  // turned with its link.
  svg.querySelectorAll('text[dominant-baseline="auto"]').forEach((t) => {
    const text = (t.textContent ?? '').trim();
    const m = toViewBox(t, svg);
    if (!m || text === '') {
      return;
    }
    const fs = parseFloat(t.getAttribute('font-size') ?? '') || 0;
    const hw = measureText(text, fs).width / 2 + 1;
    const mid = num(t, 'y') - 0.3 * fs;
    out.push({
      kind: 'port',
      text,
      corners: corners(m, -hw, mid - fs / 2, hw, mid + fs / 2),
      at: apply(m, { x: 0, y: 0 }),
    });
  });

  // Nodes (MapNode's root <g>, the one that sets display and cursor): the
  // box the label is drawn in, unless it's a VIA's (transparent), and the
  // icon. The panel keeps link labels out of both (#476), and draws nodes
  // over links, so a label under either is hidden.
  svg.querySelectorAll('g[display][cursor]').forEach((g, node) => {
    const m = toViewBox(g, svg);
    if (!m) {
      return;
    }
    const text = (g.querySelector(':scope > text')?.textContent ?? '').trim();
    const rect = g.querySelector(':scope > rect:not([data-testid])');
    if (rect && rect.getAttribute('fill') !== 'transparent') {
      const [x, y] = [num(rect, 'x'), num(rect, 'y')];
      out.push({
        kind: 'node',
        text,
        node,
        corners: corners(m, x, y, x + num(rect, 'width'), y + num(rect, 'height')),
      });
    }
    const icon = g.querySelector(':scope > image');
    if (icon) {
      const [x, y] = [num(icon, 'x'), num(icon, 'y')];
      out.push({
        kind: 'icon',
        text,
        node,
        corners: corners(m, x, y, x + num(icon, 'width'), y + num(icon, 'height')),
      });
    }
  });

  const seen = new Map<string, number>();
  return out.map((b) => {
    const base = `${b.kind} ${JSON.stringify(b.text)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...b, key: n === 1 ? base : `${base} #${n}` };
  });
};

const project = (pts: Point[], axis: Point): [number, number] => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) {
    const d = p.x * axis.x + p.y * axis.y;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  return [lo, hi];
};

/**
 * How far two boxes overlap, in px: the shortest move that pulls them apart
 * (separating axis theorem; both are convex). 0 when they only touch or are
 * apart.
 */
export const overlapDepth = (a: Point[], b: Point[]): number => {
  let depth = Infinity;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len === 0) {
        continue;
      }
      const axis = { x: -(q.y - p.y) / len, y: (q.x - p.x) / len };
      const [a1, a2] = project(a, axis);
      const [b1, b2] = project(b, axis);
      const d = Math.min(a2, b2) - Math.max(a1, b1);
      if (d <= 0) {
        return 0;
      }
      depth = Math.min(depth, d);
    }
  }
  return depth === Infinity ? 0 : depth;
};

/** How far a box runs past the viewBox, in px (0 when it is inside). */
export const clippedBy = (box: Point[], view: { width: number; height: number }): number =>
  Math.max(0, ...box.flatMap((p) => [-p.x, -p.y, p.x - view.width, p.y - view.height]));

export const viewBoxOf = (svg: Element): { width: number; height: number } => {
  const [, , width, height] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  return { width, height };
};

const centre = (pts: Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

/** A drawn link: its lines with their widths, its arrowheads, and its path from A to Z. */
export interface LinkInk {
  // `link "A–Z"`: the nodes nearest its two ends
  name: string;
  lines: Array<{ points: Point[]; width: number }>;
  arrows: Point[][];
  // from where it leaves A to where it leaves Z, across the arrowheads
  path: Point[];
  // links joined at a VIA point share one: they are one link
  chain: number;
}

const pointsOf = (el: Element): Point[] => {
  const n = (el.getAttribute('points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const out: Point[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) {
    out.push({ x: n[i], y: n[i + 1] });
  }
  return out;
};

const inPolygon = (p: Point, poly: Point[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
};

const distanceToSegment = (c: Point, p: Point, q: Point): number => {
  const l2 = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((c.x - p.x) * (q.x - p.x) + (c.y - p.y) * (q.y - p.y)) / l2));
  return Math.hypot(c.x - (p.x + t * (q.x - p.x)), c.y - (p.y + t * (q.y - p.y)));
};

/** How far a point is from a path, and the direction of the path's piece nearest it. */
export const nearestOnPath = (c: Point, path: Point[]): { distance: number; dir: Point } => {
  let distance = path.length === 1 ? Math.hypot(c.x - path[0].x, c.y - path[0].y) : Infinity;
  let dir = { x: 1, y: 0 };
  for (let i = 1; i < path.length; i++) {
    const len = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    const d = distanceToSegment(c, path[i - 1], path[i]);
    if (d < distance && len > 0) {
      distance = d;
      dir = { x: (path[i].x - path[i - 1].x) / len, y: (path[i].y - path[i - 1].y) / len };
    }
  }
  return { distance, dir };
};

/** A line within this many degrees of a pill's own link runs along the pill: the panel's own number. */
export { ALONG_DEGREES };

// A line's stroke between two points, as a box.
export const strokeBox = (p: Point, q: Point, width: number): Point[] | null => {
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  if (!(len > 0) || !(width > 0)) {
    return null;
  }
  const n = { x: (-(q.y - p.y) / len) * (width / 2), y: ((q.x - p.x) / len) * (width / 2) };
  return [
    { x: p.x + n.x, y: p.y + n.y },
    { x: q.x + n.x, y: q.y + n.y },
    { x: q.x - n.x, y: q.y - n.y },
    { x: p.x - n.x, y: p.y - n.y },
  ];
};

/** Every drawn link's lines and arrowheads (the halo and outline of a link state left out). */
export const linkInks = (svg: Element, boxes: LabelBox[] = labelBoxes(svg)): LinkInk[] => {
  const nodes = new Map<number, { text: string; centre: Point }>();
  const solid = boxes.filter((b) => b.kind === 'node' || b.kind === 'icon');
  solid.forEach((b) => {
    if (b.node !== undefined && !nodes.has(b.node)) {
      nodes.set(b.node, { text: b.text, centre: centre(b.corners) });
    }
  });
  const nearest = (p: Point) => {
    let best = '?';
    let d = Infinity;
    nodes.forEach((n) => {
      const dn = Math.hypot(n.centre.x - p.x, n.centre.y - p.y);
      if (dn < d) {
        d = dn;
        best = n.text || '?';
      }
    });
    return best;
  };
  // The VIA points: the nodes that draw no solid box and no icon (one with
  // no label, which is not drawn at all, too), each as its centre or, when it
  // has a label, the box round it. A link ends at one of a VIA point's
  // anchors, so at the VIA point nearest that end.
  const vias: Point[][] = [];
  svg.querySelectorAll('g[display][cursor]').forEach((g, node) => {
    const map = g.parentElement && toViewBox(g.parentElement, svg);
    if (!map || nodes.has(node)) {
      return;
    }
    const m = multiply(map, parseTransform(g.getAttribute('transform')));
    const rect = g.querySelector(':scope > rect:not([data-testid])');
    const [x, y] = rect ? [num(rect, 'x'), num(rect, 'y')] : [0, 0];
    vias.push(rect ? corners(m, x, y, x + num(rect, 'width'), y + num(rect, 'height')) : [apply(m, { x: 0, y: 0 })]);
  });
  const off = (p: Point, via: Point[]) =>
    via.length === 1
      ? Math.hypot(via[0].x - p.x, via[0].y - p.y)
      : inPolygon(p, via)
        ? 0
        : nearestOnPath(p, [...via, via[0]]).distance;
  const viaAt = (p: Point) => vias.reduce((best, via, k) => (off(p, via) < off(p, vias[best]) ? k : best), 0);
  // the VIA points each link has an end at, in `out`'s order
  const viaEnds: number[][] = [];
  const out: LinkInk[] = [];
  svg.querySelectorAll('g[data-testid="link"]').forEach((g) => {
    const m = toViewBox(g, svg);
    if (!m) {
      return;
    }
    const lines = Array.from(g.querySelectorAll(':scope > polyline:not([data-testid])'))
      .map((pl) => ({
        points: pointsOf(pl).map((p) => apply(m, p)),
        width: parseFloat(pl.getAttribute('stroke-width') ?? '') || 0,
      }))
      .filter((l) => l.points.length > 1);
    if (lines.length === 0) {
      return;
    }
    const arrows = Array.from(g.querySelectorAll(':scope > polygon'))
      .map((pg) => pointsOf(pg).map((p) => apply(m, p)))
      .filter((a) => a.length > 2);
    // The A half runs from A; the Z half, when drawn, from Z.
    const path = lines.length > 1 ? [...lines[0].points, ...[...lines[1].points].reverse()] : lines[0].points;
    // The panel says which ends are at a VIA point: a link that leaves one
    // draws the junction dot there, and one that ends at one no arrowhead.
    const junction = g.querySelector(':scope > circle:not([data-testid])');
    const from = junction ? [apply(m, { x: num(junction, 'cx'), y: num(junction, 'cy') })] : [];
    const to = g.querySelector(':scope > polygon') ? [] : [path[path.length - 1]];
    viaEnds.push(vias.length > 0 ? [...from, ...to].map(viaAt) : []);
    out.push({
      name: `link "${nearest(path[0])}–${nearest(path[path.length - 1])}"`,
      lines,
      arrows,
      path,
      chain: out.length,
    });
  });
  // Links with an end at the same VIA point are the segments of one, at
  // whichever of its anchors they end: on its left and its right, 12 px apart.
  const meet = (i: number, j: number) => viaEnds[i].some((v) => viaEnds[j].includes(v));
  for (let pass = 0, joined = true; joined && pass < out.length; pass++) {
    joined = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (out[i].chain !== out[j].chain && meet(i, j)) {
          const [keep, drop] = [Math.min(out[i].chain, out[j].chain), Math.max(out[i].chain, out[j].chain)];
          out.forEach((l) => {
            if (l.chain === drop) {
              l.chain = keep;
            }
          });
          joined = true;
        }
      }
    }
  }
  const seen = new Map<string, number>();
  return out.map((l) => {
    const n = (seen.get(l.name) ?? 0) + 1;
    seen.set(l.name, n);
    return n === 1 ? l : { ...l, name: `${l.name} #${n}` };
  });
};

/**
 * Whether two links (by their place in `inks`) are one link to a label, as
 * they are to the panel (linkChains in WeathermapPanel.tsx): segments joined
 * at a VIA point, and links drawn on one and the same line.
 */
export const oneLink = (inks: LinkInk[]): ((a: number, b: number) => boolean) => {
  const course = (l: LinkInk) => {
    const points = l.path.map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`);
    return (points[0] < points[points.length - 1] ? points : [...points].reverse()).join(' ');
  };
  const line = new Map<string, number>();
  const chainOf = inks.map((l) => {
    const key = course(l);
    if (!line.has(key)) {
      line.set(key, l.chain);
    }
    return line.get(key)!;
  });
  return (a, b) => chainOf[a] === chainOf[b] || inks[a].chain === inks[b].chain;
};

/**
 * The link each label is drawn for, by its place in `inks` (-1: none). A port
 * label hangs off a point on its link: the link drawn nearest that point. A
 * value label may sit beside its line, nearer another link's that crosses
 * there, so the nearest is not always its own. The panel draws the value
 * labels a group at a time (the A sides', then the Z sides'), each group in
 * link order, as it draws the links: each label's link comes after the link
 * of the label before it, and a Z side's label is of a link that draws its Z
 * half. Of the ways to pair a group's labels with those links in that order,
 * this is the one with the labels nearest their links (the only way, when
 * each of the links has its label). A group with more labels than links is
 * paired by nearness alone.
 */
export const ownLinks = (boxes: LabelBox[], inks: LinkInk[]): number[] => {
  const nearest = (at: Point) =>
    inks.reduce(
      (best, l, k) => {
        const { distance } = nearestOnPath(at, l.path);
        return distance < best.distance ? { k, distance } : best;
      },
      { k: -1, distance: Infinity }
    ).k;
  const own = boxes.map((b) => (b.at && (b.kind === 'value' || b.kind === 'port') ? nearest(b.at) : -1));
  const groups = new Map<number, number[]>();
  boxes.forEach((b, i) => {
    if (b.kind === 'value' && b.at && b.group !== undefined) {
      groups.set(b.group, [...(groups.get(b.group) ?? []), i]);
    }
  });
  groups.forEach((labels, group) => {
    const links = inks.map((_, k) => k).filter((k) => group === 0 || inks[k].lines.length > 1);
    const [n, m] = [labels.length, links.length];
    if (n > m) {
      return;
    }
    // total[j]: the least the labels so far are from their links in all, with the last of them on links[j]
    let total: number[] = [];
    const before: number[][] = [];
    labels.forEach((i, k) => {
      const next = new Array<number>(m).fill(Infinity);
      const from = new Array<number>(m).fill(-1);
      let best = -1;
      for (let j = k; j <= m - (n - k); j++) {
        if (k > 0 && (best < 0 || total[j - 1] < total[best])) {
          best = j - 1;
        }
        next[j] = (k > 0 ? total[best] : 0) + nearestOnPath(boxes[i].at!, inks[links[j]].path).distance;
        from[j] = best;
      }
      total = next;
      before.push(from);
    });
    let j = total.reduce((best, t, k) => (t < total[best] ? k : best), n - 1);
    for (let k = n - 1; k >= 0; k--) {
      own[labels[k]] = links[j];
      j = before[k][j];
    }
  });
  return own;
};

/** A port label as it stands to the links: see portLabelLines. */
export interface PortLabelLine {
  key: string;
  corners: Point[];
  // its own link, by its place among the links drawn
  link: number;
  // how far the middle of its text is from the line of its own link
  own: number;
  // and from the nearest line of any other link (Infinity when there is none)
  other: number;
  // how deep a value label of another link reaches into the gap between its text and its own line (0: none does)
  between: number;
  // and one of its own link
  betweenOwn: number;
  // that gap: from the edge of its text nearest its line, straight to the line
  gap: Point[];
}

/**
 * Every port label with how it stands to the links (#722): a port label is
 * read as the label of the line it is nearest, and with whatever lies between
 * it and its line: a value label there takes it for its own, another link's
 * the more so. A label's own link is the one its point is on or nearest;
 * links joined at a VIA point, and links drawn on one and the same line, are
 * one link. `linkOf` gives the link of a label by its key, where the same map
 * drawn another way shows it better: a label that grew can slide along its
 * line past a bend, to where its point is nearest another link's line while
 * its text is still nearest its own.
 */
export const portLabelLines = (svg: Element, linkOf?: ReadonlyMap<string, number>): PortLabelLine[] => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  // Links drawn on one and the same line are one line to a label.
  const same = oneLink(inks);
  const inkOf = (at: Point) => {
    let nearest = 0;
    let least = Infinity;
    inks.forEach((l, k) => {
      const { distance } = nearestOnPath(at, l.path);
      if (distance < least) {
        least = distance;
        nearest = k;
      }
    });
    return nearest;
  };
  const values = boxes
    .filter((b) => b.kind === 'value' && inks.length > 0)
    .map((b) => ({ corners: b.corners, ink: b.at ? inkOf(b.at) : -1 }));
  const out: PortLabelLine[] = [];
  boxes.forEach((b) => {
    if (b.kind !== 'port' || !b.at || inks.length === 0) {
      return;
    }
    const at = b.at;
    const ownInk = linkOf?.get(b.key) ?? inkOf(at);
    const middle = centre(b.corners);
    let own = Infinity;
    let other = Infinity;
    let dir = { x: 1, y: 0 };
    inks.forEach((l, k) => {
      const near = nearestOnPath(middle, l.path);
      if (same(k, ownInk)) {
        if (near.distance < own) {
          own = near.distance;
          dir = near.dir;
        }
      } else {
        other = Math.min(other, near.distance);
      }
    });
    // The gap: from the edge of its text nearest the line, straight to the line.
    const across = { x: -dir.y, y: dir.x };
    const side = (middle.x - at.x) * across.x + (middle.y - at.y) * across.y < 0 ? -1 : 1;
    const off = (p: Point) => ((p.x - at.x) * across.x + (p.y - at.y) * across.y) * side;
    const nearEdge = [...b.corners].sort((p, q) => off(p) - off(q)).slice(0, 2);
    const onLine = nearEdge.map((p) => ({
      x: p.x - across.x * side * off(p),
      y: p.y - across.y * side * off(p),
    }));
    const gap = [nearEdge[0], nearEdge[1], onLine[1], onLine[0]];
    const deepest = (ofOwnLink: boolean) =>
      Math.max(
        0,
        ...values
          .filter((v) => (v.ink >= 0 && same(v.ink, ownInk)) === ofOwnLink)
          .map((v) => overlapDepth(gap, v.corners))
      );
    out.push({
      key: b.key,
      corners: b.corners,
      link: ownInk,
      own,
      other,
      between: deepest(false),
      betweenOwn: deepest(true),
      gap,
    });
  });
  return out;
};

export interface LabelProblem {
  // `a × b` for an overlap (keys sorted), `a clipped` for a clip
  key: string;
  px: number;
  // where it is, for the failure message
  at: Point;
}

// Less than this is a touch, not an overlap: the panel moves a label until
// its box only meets the other's edge, and float error does the rest.
export const TOLERANCE_PX = 0.5;

/**
 * Every overlap between two labels, every label the viewBox clips, and every
 * value or port label another link's line or arrowhead passes through.
 */
export const labelProblems = (svg: Element): LabelProblem[] => {
  const boxes = labelBoxes(svg);
  const view = viewBoxOf(svg);
  const out: LabelProblem[] = [];
  // Cheap reject on axis-aligned bounds first: a 400-node map has thousands.
  const bounds = boxes.map((b) => ({
    x1: Math.min(...b.corners.map((p) => p.x)),
    x2: Math.max(...b.corners.map((p) => p.x)),
    y1: Math.min(...b.corners.map((p) => p.y)),
    y2: Math.max(...b.corners.map((p) => p.y)),
  }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [p, q] = [bounds[i], bounds[j]];
      if (boxes[i].node !== undefined && boxes[i].node === boxes[j].node) {
        continue;
      }
      if (p.x2 <= q.x1 || q.x2 <= p.x1 || p.y2 <= q.y1 || q.y2 <= p.y1) {
        continue;
      }
      const px = overlapDepth(boxes[i].corners, boxes[j].corners);
      if (px > TOLERANCE_PX) {
        const [a, b] = [boxes[i].key, boxes[j].key].sort();
        const [ca, cb] = [centre(boxes[i].corners), centre(boxes[j].corners)];
        out.push({ key: `${a} × ${b}`, px, at: { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 } });
      }
    }
    const px = clippedBy(boxes[i].corners, view);
    if (px > TOLERANCE_PX) {
      out.push({ key: `${boxes[i].key} clipped`, px, at: centre(boxes[i].corners) });
    }
  }
  // Another link's line or arrowhead through a value or port label.
  const inks = linkInks(svg, boxes);
  const inkBounds = inks.map((l) => {
    const pts = [...l.lines.flatMap((ln) => ln.points), ...l.arrows.flat()];
    const reach = Math.max(0, ...l.lines.map((ln) => ln.width / 2));
    return {
      x1: Math.min(...pts.map((p) => p.x)) - reach,
      x2: Math.max(...pts.map((p) => p.x)) + reach,
      y1: Math.min(...pts.map((p) => p.y)) - reach,
      y2: Math.max(...pts.map((p) => p.y)) + reach,
    };
  });
  const owns = ownLinks(boxes, inks);
  const same = oneLink(inks);
  boxes.forEach((b, i) => {
    if ((b.kind !== 'value' && b.kind !== 'port') || !b.at || inks.length === 0) {
      return;
    }
    const own = owns[i];
    // The direction of its own link where the label is.
    const along = nearestOnPath(b.at, inks[own].path).dir;
    const runsAlong = (p: Point, q: Point) => {
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      return (
        len > 0 &&
        Math.abs(((q.x - p.x) * along.x + (q.y - p.y) * along.y) / len) >=
          Math.cos((ALONG_DEGREES * Math.PI) / 180) - 1e-9
      );
    };
    inks.forEach((l, k) => {
      const [p, q] = [bounds[i], inkBounds[k]];
      if (same(k, own) || p.x2 <= q.x1 || q.x2 <= p.x1 || p.y2 <= q.y1 || q.y2 <= p.y1) {
        return;
      }
      let px = 0;
      l.lines.forEach((ln) => {
        for (let s = 1; s < ln.points.length; s++) {
          if (b.kind === 'value' && !runsAlong(ln.points[s - 1], ln.points[s])) {
            continue;
          }
          const stroke = strokeBox(ln.points[s - 1], ln.points[s], ln.width);
          px = Math.max(px, stroke ? overlapDepth(b.corners, stroke) : 0);
        }
      });
      l.arrows.forEach((arrow) => {
        px = Math.max(px, overlapDepth(b.corners, arrow));
      });
      if (px > TOLERANCE_PX) {
        out.push({ key: [l.name, b.key].sort().join(' × '), px, at: centre(b.corners) });
      }
    });
  });
  return out.sort((a, b) => a.key.localeCompare(b.key));
};

/** A value label as it stands to its own link's arrowheads: see ownArrowheads. */
export interface OwnArrowheads {
  key: string;
  corners: Point[];
  at: Point;
  // The links its point is on: its own, and any drawn on the same line there.
  links: LinkInk[];
  // Whether its link is seen to be drawn through a VIA point (its chain has
  // another link) or to bend through waypoints. A chain is only seen where
  // its pieces meet in one point: not at a VIA point whose links are bound
  // to its side anchors, which end a few px apart.
  routed: boolean;
  // How deep it lies in an arrowhead of its own link, or over the line
  // between the tips of its two arrowheads (a unit either side of it), where
  // the link's two colours meet (px): the least over the links its point is
  // on, and the most.
  depth: number;
  deepest: number;
}

/**
 * Every value label with how it stands to the arrowheads of its own link
 * (#722). A pill is opaque: on its link's own arrowhead, or on the point
 * between the arrowheads, it hides which way the traffic runs and where each
 * side's colour ends. labelProblems leaves a label's own link out; this is
 * the other half.
 */
export const ownArrowheads = (svg: Element): OwnArrowheads[] => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const chained = (l: LinkInk) => inks.some((o) => o !== l && o.chain === l.chain);
  // The line between two arrowheads' tips, a unit either side of it. An arrowhead's first point is its tip.
  const between = (l: LinkInk): Point[] | null => {
    const [p, q] = l.arrows.length > 1 ? [l.arrows[0][0], l.arrows[1][0]] : [];
    return p && q ? strokeBox(p, q, 2) : null;
  };
  const depthIn = (corners: Point[], l: LinkInk) => {
    const split = between(l);
    return Math.max(0, ...l.arrows.map((a) => overlapDepth(corners, a)), split ? overlapDepth(corners, split) : 0);
  };
  return boxes
    .filter((b) => b.kind === 'value' && b.at)
    .map((b) => {
      const far = inks.map((l) => nearestOnPath(b.at!, l.path).distance);
      const least = Math.min(Infinity, ...far);
      const links = inks.filter((_, k) => far[k] <= least + 0.01);
      const depths = links.map((l) => depthIn(b.corners, l));
      return {
        key: b.key,
        corners: b.corners,
        at: b.at!,
        links,
        routed: links.some((l) => chained(l) || l.lines.some((ln) => ln.points.length > 2)),
        depth: Math.min(Infinity, ...depths) === Infinity ? 0 : Math.min(...depths),
        deepest: Math.max(0, ...depths),
      };
    });
};

// The line a link is drawn on, either way round: links on one and the same
// line are one segment, to the panel as to oneLink (above).
const course = (l: LinkInk) => {
  const points = l.path.map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`);
  return (points[0] < points[points.length - 1] ? points : [...points].reverse()).join(' ');
};

/**
 * Every port label the line or an arrowhead of another segment of its own
 * link runs through, and how deep (px): a link joined to its own at a VIA
 * point (linkInks' `chain`), not drawn on the same line as it. A port
 * label's own segment is the link drawn nearest its point. And how many
 * port labels are on a link with more than one segment (`onChains`).
 */
export const crossedByOwnLink = (
  svg: Element
): { crossed: Record<string, number>; through: Record<string, number>; onChains: number } => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const out: Record<string, number> = {};
  const through: Record<string, number> = {};
  const add = (key: string, px: number) => px > TOLERANCE_PX && (through[key] = (through[key] ?? 0) + px);
  let onChains = 0;
  boxes.forEach((b) => {
    if (b.kind !== 'port' || !b.at || inks.length === 0) {
      return;
    }
    let own = 0;
    let least = Infinity;
    inks.forEach((l, k) => {
      const { distance } = nearestOnPath(b.at!, l.path);
      if (distance < least) {
        least = distance;
        own = k;
      }
    });
    const others = inks.filter((l, k) => k !== own && l.chain === inks[own].chain && course(l) !== course(inks[own]));
    onChains += others.length > 0 ? 1 : 0;
    others.forEach((l) => {
      let px = 0;
      l.lines.forEach((line) => {
        for (let s = 1; s < line.points.length; s++) {
          const stroke = strokeBox(line.points[s - 1], line.points[s], line.width);
          const depth = stroke ? overlapDepth(b.corners, stroke) : 0;
          px = Math.max(px, depth);
          add(b.key, depth);
        }
      });
      l.arrows.forEach((arrow) => {
        const depth = overlapDepth(b.corners, arrow);
        px = Math.max(px, depth);
        add(b.key, depth);
      });
      if (px > TOLERANCE_PX) {
        out[b.key] = Math.max(out[b.key] ?? 0, px);
      }
    });
  });
  return { crossed: out, through, onChains };
};

/**
 * Every port label read with another segment of its own link: one whose
 * middle is as near that segment's line as its own (#722), as with
 * portLabelLines for other links. A port label's own segment is the link
 * drawn nearest its point.
 */
export const strayOnOwnLink = (svg: Element): string[] => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const out: string[] = [];
  boxes.forEach((b) => {
    if (b.kind !== 'port' || !b.at || inks.length === 0) {
      return;
    }
    const far = inks.map((l) => nearestOnPath(b.at!, l.path).distance);
    const own = far.indexOf(Math.min(...far));
    const mid = {
      x: b.corners.reduce((sum, p) => sum + p.x, 0) / b.corners.length,
      y: b.corners.reduce((sum, p) => sum + p.y, 0) / b.corners.length,
    };
    const fromOwn = nearestOnPath(mid, inks[own].path).distance;
    const nearer = inks.some(
      (l, k) =>
        k !== own &&
        l.chain === inks[own].chain &&
        course(l) !== course(inks[own]) &&
        nearestOnPath(mid, l.path).distance <= fromOwn
    );
    if (nearer) {
      out.push(b.key);
    }
  });
  return out;
};
