// Where the labels of a drawn map are, read back from the panel's svg, for
// the Minimum Label Size tests (#545): every node's box and icon, value
// label pill (its border included) and port label text, in map units, and
// the part of the map the panel shows. With them a test can list the pairs
// of labels that overlap and the labels cut off at the map's edge.
import { TOUCH } from '../labelClearance';
import { GROUP_SPREAD, Shape, shapeInside, shapesOverlap } from '../labelGrowth';
import type { Box } from '../utils';
import { overlapDepth, strokeBox } from './labelBoxes';

/** Text measured as a browser does, about 0.55 em a character, so a larger font makes a wider label. */
export const textWidth = (text: string, fs: number) => text.length * 0.55 * fs;

// Helvetica's advance widths, in thousandths of an em (Arial's are the same),
// of the characters not as wide as a digit (556): the widths Chrome on macOS
// measures the panel's sans-serif text with in Grafana (#722).
const HELVETICA: Record<string, number> = {};
(
  [
    [191, "'"],
    [222, 'ijl'],
    [260, '|'],
    [278, ' !,./:;[\\]Ift'],
    [333, '()-`r'],
    [334, '{}'],
    [350, '\u2022'],
    [355, '"'],
    [389, '*'],
    [400, '\u00b0'],
    [469, '^'],
    [500, 'Jcksvxyz'],
    [584, '+<=>~\u00d7'],
    [611, 'FTZ'],
    [667, '&ABEKPSVXY'],
    [722, 'CDHNRUw'],
    [778, 'GOQ'],
    [833, 'Mm'],
    [889, '%'],
    [944, 'W'],
    [1015, '@'],
  ] as Array<[number, string]>
).forEach(([width, chars]) => chars.split('').forEach((c) => (HELVETICA[c] = width)));

/** Text measured in Helvetica's widths, as Chrome measures the panel's text in Grafana: most labels narrower than textWidth makes them. */
export const helveticaWidth = (text: string, fs: number) =>
  (text.split('').reduce((sum, c) => sum + (HELVETICA[c] ?? 556), 0) * fs) / 1000;

// The widths the labels are read back with: those the panel measured them with.
let measuredWidth = textWidth;

// jsdom's canvas mock measures 1 px a character at any size. utils keeps one
// canvas context, made on first use, so this goes in before anything renders
// (call it at the top of a test file). `width` and `ascent` are how the
// browser measures (textWidth and 0.7 em unless given).
export const measureTextLikeABrowser = (width = textWidth, ascent = 0.7) => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  beforeAll(() => {
    measuredWidth = width;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const ctx = (originalGetContext as (...a: unknown[]) => unknown).apply(
        this,
        args
      ) as CanvasRenderingContext2D | null;
      if (ctx && args[0] === '2d') {
        ctx.measureText = (text: string) => {
          const fs = parseFloat(ctx.font);
          return { width: width(text, fs), actualBoundingBoxAscent: ascent * fs } as TextMetrics;
        };
      }
      return ctx;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterAll(() => {
    measuredWidth = textWidth;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  });
};

export interface DrawnLabel {
  /** node:<n>, value:<n> or port:<n>, numbered in drawing order. */
  key: string;
  text: string;
  /** The font size it is drawn in, in map units. */
  fs: number;
  shapes: Shape[];
}

const num = (el: Element, attr: string) => parseFloat(el.getAttribute(attr) ?? 'NaN');
const translateOf = (el: Element): { x: number; y: number } => {
  const m = /translate\(\s*(-?[\d.e+-]+)[\s,]+(-?[\d.e+-]+)\s*\)/.exec(el.getAttribute('transform') ?? '');
  return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : { x: 0, y: 0 };
};
const level = (x1: number, y1: number, x2: number, y2: number): Shape => ({
  cx: (x1 + x2) / 2,
  cy: (y1 + y2) / 2,
  hw: (x2 - x1) / 2,
  hh: (y2 - y1) / 2,
  ux: 1,
  uy: 0,
});

/** Every node, value label and port label drawn in the map's svg. */
export const drawnLabels = (svg: SVGSVGElement): DrawnLabel[] => {
  const labels: DrawnLabel[] = [];
  // Nodes (MapNode): a box (not a VIA's, which is transparent) and an icon.
  Array.from(svg.querySelectorAll('g[display="inline"][cursor]')).forEach((g, n) => {
    const at = translateOf(g);
    const shapes: Shape[] = [];
    const rect = g.querySelector(':scope > rect:not([data-testid])');
    if (rect && rect.getAttribute('fill') !== 'transparent') {
      const [x, y] = [at.x + num(rect, 'x'), at.y + num(rect, 'y')];
      shapes.push(level(x, y, x + num(rect, 'width'), y + num(rect, 'height')));
    }
    const icon = g.querySelector(':scope > image');
    if (icon) {
      const [x, y] = [at.x + num(icon, 'x'), at.y + num(icon, 'y')];
      shapes.push(level(x, y, x + num(icon, 'width'), y + num(icon, 'height')));
    }
    const text = g.querySelector(':scope > text');
    if (shapes.length > 0) {
      labels.push({ key: `node:${n}`, text: text?.textContent ?? '', fs: num(text ?? g, 'font-size'), shapes });
    }
  });
  // Value labels: the pill, and its 2 px border.
  Array.from(svg.querySelectorAll('[data-testid="link-value-label"]')).forEach((g, n) => {
    const at = translateOf(g);
    const rect = g.querySelector('rect')!;
    const [x, y] = [at.x + num(rect, 'x'), at.y + num(rect, 'y')];
    const text = g.querySelector('text');
    labels.push({
      key: `value:${n}`,
      text: text?.textContent ?? '',
      fs: num(text!, 'font-size'),
      shapes: [level(x - 1, y - 1, x + num(rect, 'width') + 1, y + num(rect, 'height') + 1)],
    });
  });
  // Port labels: text turned with its link, centred on its point, about
  // 1 em tall with its middle 0.3 em above the baseline.
  const turned = Array.from(svg.querySelectorAll('g[transform] > text[text-anchor="middle"]')).filter((t) =>
    /^translate\([^)]*\)\s*rotate\(/.test(t.parentElement!.getAttribute('transform') ?? '')
  );
  turned.forEach((t, n) => {
    const g = t.parentElement!;
    const at = translateOf(g);
    const angle = parseFloat(/rotate\(\s*(-?[\d.e+-]+)/.exec(g.getAttribute('transform')!)![1]);
    const fs = num(t, 'font-size');
    const text = t.textContent ?? '';
    const cos = Math.cos((angle * Math.PI) / 180);
    const sin = Math.sin((angle * Math.PI) / 180);
    const across = num(t, 'y') - 0.3 * fs;
    labels.push({
      key: `port:${n}`,
      text,
      fs,
      shapes: [
        {
          cx: at.x - across * sin,
          cy: at.y + across * cos,
          hw: measuredWidth(text, fs) / 2 + 1,
          hh: fs / 2,
          ux: cos,
          uy: sin,
        },
      ],
    });
  });
  return labels;
};

/** The part of the map the svg shows, in map units: its viewBox fitted whole and centred, less the map group's move. */
export const shownRegion = (svg: SVGSVGElement): Box => {
  const [, , vw, vh] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(parseFloat);
  const [w, h] = [num(svg, 'width'), num(svg, 'height')];
  const fit = Math.min(w / vw, h / vh);
  const [mx, my] = [(w - vw * fit) / 2, (h - vh * fit) / 2];
  const group = Array.from(svg.children).find(
    (c) => c.tagName === 'g' && /translate/.test(c.getAttribute('transform') ?? '')
  );
  const shift = group ? translateOf(group) : { x: 0, y: 0 };
  return {
    x1: -mx / fit - shift.x,
    y1: -my / fit - shift.y,
    x2: (w - mx) / fit - shift.x,
    y2: (h - my) / fit - shift.y,
  };
};

/** The pairs of labels that overlap ("a|b", in key order), and the labels not wholly shown. */
export const overlapsAndClips = (svg: SVGSVGElement): { overlaps: string[]; clipped: string[] } => {
  const labels = drawnLabels(svg);
  const region = shownRegion(svg);
  const overlaps: string[] = [];
  labels.forEach((a, i) =>
    labels.slice(i + 1).forEach((b) => {
      if (a.shapes.some((s) => b.shapes.some((o) => shapesOverlap(s, o)))) {
        overlaps.push([a.key, b.key].sort().join('|'));
      }
    })
  );
  const clipped = labels.filter((l) => !l.shapes.every((s) => shapeInside(s, region))).map((l) => l.key);
  return { overlaps: overlaps.sort(), clipped: clipped.sort() };
};

// What Minimum Label Size must leave showing on a link (#722): its
// arrowheads, the point where its two colours meet, and its ends.

export interface Point {
  x: number;
  y: number;
}

export interface DrawnLinkMarks {
  /** Its lines: the A half and, on a two-way link, the Z half, each from its node. */
  lines: Point[][];
  /** The box around each arrowhead. */
  arrows: Box[];
  /** Each arrowhead, tip first. */
  heads: Point[][];
  /** The box around the two arrowheads' tips, where the two colours meet; null on a link with one arrowhead or none. */
  split: Box | null;
}

const pointsOf = (el: Element): Point[] => {
  const v = (el.getAttribute('points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return Array.from({ length: Math.floor(v.length / 2) }, (_, k) => ({ x: v[2 * k], y: v[2 * k + 1] }));
};
const around = (points: Point[]): Box => ({
  x1: Math.min(...points.map((p) => p.x)),
  y1: Math.min(...points.map((p) => p.y)),
  x2: Math.max(...points.map((p) => p.x)),
  y2: Math.max(...points.map((p) => p.y)),
});

/** Every drawn link's lines, arrowheads and colour split, in drawing order. */
export const drawnLinkMarks = (svg: SVGSVGElement): DrawnLinkMarks[] =>
  Array.from(svg.querySelectorAll('g[data-testid="link"]')).map((g) => {
    const lines = Array.from(g.querySelectorAll(':scope > polyline'))
      .map(pointsOf)
      .filter((l) => l.length > 1);
    // An arrowhead is drawn tip first.
    const heads = Array.from(g.querySelectorAll(':scope > polygon'))
      .map(pointsOf)
      .filter((p) => p.length === 3 && p.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)));
    return {
      lines,
      arrows: heads.map(around),
      heads,
      split: heads.length === 2 ? around([heads[0][0], heads[1][0]]) : null,
    };
  });

/**
 * How far apart two level boxes are: the larger of the room between them
 * along x and along y. Negative when they overlap (a box with no width or
 * height, a line or a point, included), 0 when they touch.
 */
export const apart = (a: Box, b: Box): number =>
  Math.max(Math.max(a.x1 - b.x2, b.x1 - a.x2), Math.max(a.y1 - b.y2, b.y1 - a.y2));

/** Map units per screen pixel: the room a label that grows or moves keeps from everything else. */
export const screenPixel = (svg: SVGSVGElement): number => {
  const [, , vw, vh] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(parseFloat);
  return 1 / Math.min(num(svg, 'width') / vw, num(svg, 'height') / vh);
};

const boundsOf = (s: Shape): Box => {
  const rx = s.hw * Math.abs(s.ux) + s.hh * Math.abs(s.uy);
  const ry = s.hw * Math.abs(s.uy) + s.hh * Math.abs(s.ux);
  return { x1: s.cx - rx, y1: s.cy - ry, x2: s.cx + rx, y2: s.cy + ry };
};
const distanceToLine = (p: Point, line: Point[]): number => {
  let best = Infinity;
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2)) : 0;
    best = Math.min(best, Math.hypot(a.x + t * (b.x - a.x) - p.x, a.y + t * (b.y - a.y) - p.y));
  }
  return best;
};
const distanceToBox = (p: Point, b: Box): number =>
  Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2));

// How far a value label's middle is from each link's line.
const linesFrom = (l: DrawnLabel, links: DrawnLinkMarks[]): number[] => {
  const at = { x: l.shapes[0].cx, y: l.shapes[0].cy };
  return links.map((link) => Math.min(Infinity, ...link.lines.map((line) => distanceToLine(at, line))));
};
// The link a value label is on (a pill is centred on its link's line): the
// one with the line nearest its middle.
const linkOf = (l: DrawnLabel, links: DrawnLinkMarks[]): number => {
  const far = linesFrom(l, links);
  return far.indexOf(Math.min(...far));
};
// The links a value label may be on: the clearance step moves a pill off
// its line by up to its height, and there another link's line can be as
// near (two links can share a line): any link as near as the nearest, to
// within half the pill's height.
const linksOf = (l: DrawnLabel, links: DrawnLinkMarks[]): number[] => {
  const far = linesFrom(l, links);
  const least = Math.min(...far);
  return far.flatMap((d, k) => (d <= least + l.shapes[0].hh + 1e-6 ? [k] : []));
};

/** How far apart two outlines are, or, as a negative number, how deep they overlap. */
export const roomBetween = (a: Point[], b: Point[]): number => {
  const deep = overlapDepth(a, b);
  if (deep > 0) {
    return -deep;
  }
  const toSegment = (p: Point, q: Point, r: Point) => {
    const len2 = (r.x - q.x) ** 2 + (r.y - q.y) ** 2;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - q.x) * (r.x - q.x) + (p.y - q.y) * (r.y - q.y)) / len2)) : 0;
    return Math.hypot(q.x + t * (r.x - q.x) - p.x, q.y + t * (r.y - q.y) - p.y);
  };
  return Math.min(
    ...a.flatMap((p) => b.map((q, k) => toSegment(p, q, b[(k + 1) % b.length]))),
    ...b.flatMap((p) => a.map((q, k) => toSegment(p, q, a[(k + 1) % a.length])))
  );
};

/** The value labels on each drawn link, by link, in drawing order. */
export const valueLabelsByLink = (svg: SVGSVGElement): DrawnLabel[][] => {
  const links = drawnLinkMarks(svg);
  const byLink: DrawnLabel[][] = links.map(() => []);
  drawnLabels(svg)
    .filter((l) => l.key.startsWith('value:'))
    .forEach((l) => {
      const nearest = linkOf(l, links);
      if (nearest >= 0) {
        byLink[nearest].push(l);
      }
    });
  return byLink;
};

/** A shape's corners. */
export const cornersOf = (s: Shape): Point[] =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => ({ x: s.cx + a * s.hw * s.ux - b * s.hh * s.uy, y: s.cy + a * s.hw * s.uy + b * s.hh * s.ux }));

/** The half of an arrowhead (tip first) by its tip (#722). */
export const tipHalf = (head: Point[]): Point[] => {
  const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  return [head[0], mid(head[0], head[1]), mid(head[0], head[2])];
};

/** Whether a shape covers all of an arrowhead: its tip and both corners of its base. */
export const coversAll = (s: Shape, head: Point[]): boolean =>
  head.every(
    (p) =>
      Math.abs((p.x - s.cx) * s.ux + (p.y - s.cy) * s.uy) <= s.hw + 1e-6 &&
      Math.abs((p.y - s.cy) * s.ux - (p.x - s.cx) * s.uy) <= s.hh + 1e-6
  );

const inside = (p: Point, s: Shape) =>
  Math.abs((p.x - s.cx) * s.ux + (p.y - s.cy) * s.uy) < s.hw &&
  Math.abs((p.y - s.cy) * s.ux - (p.x - s.cx) * s.uy) < s.hh;

/** How much of a triangle a shape covers, 0 to 1, on a grid of points. */
export const shareCovered = ([t, p, q]: Point[], s: Shape): number => {
  const n = 20;
  let [all, under] = [0, 0];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n - i; j++) {
      const [u, v] = [(i + 1 / 3) / n, (j + 1 / 3) / n];
      const at = { x: t.x + (p.x - t.x) * u + (q.x - t.x) * v, y: t.y + (p.y - t.y) * u + (q.y - t.y) * v };
      all++;
      under += Number(inside(at, s));
    }
  }
  return under / all;
};

/**
 * The longest piece of a link's line, from node to node through its
 * arrowheads, that none of `over` covers: walked in steps of `step`. It
 * goes by the arrowheads' tips: where they are at a bend, straight from one
 * half's end to the other's would cut the corner.
 */
export const lineShowing = (link: DrawnLinkMarks, over: Shape[], step: number): number => {
  const path = [
    ...(link.lines[0] ?? []),
    ...link.heads.map((h) => h[0]),
    ...(link.lines[1] ? [...link.lines[1]].reverse() : []),
  ];
  let [run, longest] = [0, 0];
  for (let p = 1; p < path.length; p++) {
    const [a, b] = [path[p - 1], path[p]];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
    for (let k = 0; k < n; k++) {
      const at = { x: a.x + ((b.x - a.x) * (k + 0.5)) / n, y: a.y + ((b.y - a.y) * (k + 0.5)) / n };
      run = over.some((s) => inside(at, s)) ? 0 : run + Math.hypot(b.x - a.x, b.y - a.y) / n;
      longest = Math.max(longest, run);
    }
  }
  return longest;
};

/**
 * What grown value labels hide of their own link in `on`, given `off`, the
 * same map drawn without Minimum Label Size (#722). Empty when all is well:
 * a link's value labels, where one of them grew, and its two nodes leave a
 * piece of its line showing as long as an arrowhead, or 6 screen pixels
 * where that is more, wherever they leave that much with the option off: a
 * link whose labels cover all of it hides its colour, what a weathermap is
 * for. Links with no arrowheads (a piece that ends at a VIA point) are not
 * looked at. A label may cover its own link's arrowheads, as on main, but of
 * the one arrowhead of a one-way link it leaves the half by the tip showing,
 * or as much of it as with the option off: the rest does not say which way
 * the traffic runs.
 */
export const hiddenOwnMarks = (on: SVGSVGElement, off: SVGSVGElement): string[] => {
  const problems: string[] = [];
  const pixel = screenPixel(on);
  const [labels, before] = [drawnLabels(on), drawnLabels(off)];
  const [links, linksOff] = [drawnLinkMarks(on), drawnLinkMarks(off)];
  const [pills, pillsOff] = [valueLabelsByLink(on), valueLabelsByLink(off)];
  links.forEach((link, k) => {
    if (link.heads.length === 1 && linksOff[k]?.heads.length === 1) {
      pills[k].forEach((p) => {
        const was = pillsOff[k].find((q) => q.key === p.key);
        // A pill no deeper over it than a touch (TOUCH) only touches it.
        const past = (l: DrawnLabel) => ({ ...l.shapes[0], hw: l.shapes[0].hw - TOUCH, hh: l.shapes[0].hh - TOUCH });
        const over = shareCovered(tipHalf(link.heads[0]), past(p));
        const overOff = was ? shareCovered(tipHalf(linksOff[k].heads[0]), past(was)) : 0;
        if (over > overOff + 0.02 && !(was && coversAll(was.shapes[0], linksOff[k].heads[0]))) {
          problems.push(
            `link ${k}: its value label ${JSON.stringify(p.text)} covers ${Math.round(over * 100)}% of the tip of its one arrowhead (${Math.round(overOff * 100)}% with the option off)`
          );
        }
      });
    }
    // Only where a value label of the link grew: pills at their own size,
    // moved by a node that grew, are laid out as before Minimum Label Size.
    const grew = pills[k].some((p) => {
      const was = pillsOff[k]?.find((q) => q.key === p.key);
      return !was || p.fs > was.fs + 1e-6;
    });
    if (link.heads.length === 0 || !grew || !linksOff[k]) {
      return;
    }
    // The nodes at its ends.
    const ends = (drawn: DrawnLabel[], at: DrawnLinkMarks) => {
      const points = [at.lines[0]?.[0], at.lines[1]?.[0] ?? at.heads[0]?.[0]];
      return drawn
        .filter((n) => n.key.startsWith('node:'))
        .flatMap((n) => n.shapes)
        .filter((s) => points.some((p) => p && inside(p, { ...s, hw: s.hw + pixel, hh: s.hh + pixel })));
    };
    const head = link.heads[0];
    const want = Math.max(
      6 * pixel,
      Math.hypot(head[0].x - (head[1].x + head[2].x) / 2, head[0].y - (head[1].y + head[2].y) / 2)
    );
    const laidOut = lineShowing(
      linksOff[k],
      [...pillsOff[k].map((p) => p.shapes[0]), ...ends(before, linksOff[k])],
      pixel / 10
    );
    const shows = lineShowing(link, [...pills[k].map((p) => p.shapes[0]), ...ends(labels, link)], pixel / 10);
    if (laidOut >= want && shows < want - pixel / 2) {
      problems.push(
        `link ${k}: its value labels ${pills[k].map((p) => JSON.stringify(p.text)).join(' and ')} leave ${(shows / pixel).toFixed(1)} px of its line showing (${(laidOut / pixel).toFixed(1)} with the option off)`
      );
    }
  });
  return problems;
};

/**
 * What Minimum Label Size got wrong in `on`, the map drawn with it, given
 * `off`, the same map and panel drawn without (#722). Empty when all is well:
 *
 * - a value label that grew or moved is a screen pixel or more from every
 *   arrowhead and colour split of every other link, and from every node box
 *   and icon (one left as it is with the option off is not looked at: the
 *   map is laid out that way). Of its own link's arrowheads, one moved at its
 *   own size, by its node, covers none of them whole. One that grew may
 *   cover its own link's arrowheads and colour split, as on main: what it
 *   covers there and its size are checked against main's drawing
 *   (WeathermapPanel.minLabelSize.mainSizes.test.tsx), not here. Its own
 *   link is any as near it as the nearest, to within half its height
 *   (linksOf);
 * - the value labels on one link read as one size: none is drawn under
 *   1 / GROUP_SPREAD (0.85) of another;
 * - a value label is on the side of its link's colour split it is on with
 *   the option off: it still reads as that direction's value, and a link's
 *   two labels have not changed places;
 * - no port label's end by its node has moved along its link, away from the
 *   node, by more than it takes to move it off that node as it grew: twice
 *   what the node's box grew by, a screen pixel, and the 2 units the
 *   option-off layout keeps a label from its node; and, as it grew taller,
 *   twice that too: a taller label beside a node meets more of its side,
 *   and moves out past its corner.
 */
export const growthProblems = (on: SVGSVGElement, off: SVGSVGElement): string[] => {
  const problems: string[] = [];
  const pixel = screenPixel(on);
  const [labels, before] = [drawnLabels(on), drawnLabels(off)];
  const links = drawnLinkMarks(on);
  const nodes = (drawn: DrawnLabel[]) => drawn.filter((l) => l.key.startsWith('node:'));
  const say = (l: DrawnLabel) => `${l.key} ${JSON.stringify(l.text)} (${l.fs})`;
  const near = (room: number) => (room < 0 ? `covers` : `is ${room.toFixed(2)} from`);

  labels
    .filter((l) => l.key.startsWith('value:'))
    .forEach((l) => {
      const was = before.find((b) => b.key === l.key)?.shapes[0];
      const [is, box] = [l.shapes[0], boundsOf(l.shapes[0])];
      if (was && was.hh === is.hh && Math.hypot(was.cx - is.cx, was.cy - is.cy) < 1e-6) {
        return;
      }
      const grown = !was || is.hh > was.hh + 1e-6;
      const ownLinks = linksOf(l, links);
      // A screen pixel round it.
      const round = cornersOf({ ...is, hw: is.hw + pixel, hh: is.hh + pixel });
      links.forEach((link, k) => {
        const tips = link.heads.length === 2 ? strokeBox(link.heads[0][0], link.heads[1][0], 1e-3) : null;
        if (ownLinks.includes(k)) {
          link.heads.forEach((head) => {
            if (!grown && coversAll(is, head) && !(was && coversAll(was, head))) {
              problems.push(`${say(l)} covers all of an arrowhead of its link`);
            }
          });
          return;
        }
        link.heads.forEach((head) => {
          if (overlapDepth(round, head) > 1e-6) {
            problems.push(`${say(l)} is within a screen pixel of an arrowhead of link ${k}`);
          }
        });
        if (tips && overlapDepth(round, tips) > 1e-6) {
          problems.push(`${say(l)} is within a screen pixel of the colour split of link ${k}`);
        }
      });
      nodes(labels).forEach((n) =>
        n.shapes.forEach((s) => {
          if (apart(box, boundsOf(s)) < pixel - 1e-6) {
            problems.push(`${say(l)} ${near(apart(box, boundsOf(s)))} ${n.key} ${JSON.stringify(n.text)}`);
          }
        })
      );
    });

  valueLabelsByLink(on).forEach((pills, k) => {
    const sizes = pills.map((l) => l.fs);
    if (Math.max(...sizes) > Math.min(...sizes) * GROUP_SPREAD + 1e-9) {
      problems.push(`link ${k}: value labels at ${sizes.join(' and ')}`);
    }
  });

  valueLabelsByLink(on).forEach((pills, k) => {
    const { split, lines } = links[k];
    const [from, to] = [lines[0]?.[0], lines[0]?.[lines[0].length - 1]];
    const length = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    if (!split || !(length > 0)) {
      return;
    }
    // How far past the split a label's middle is, the way the A line runs.
    const past = (s: Shape) =>
      ((s.cx - (split.x1 + split.x2) / 2) * (to.x - from.x) + (s.cy - (split.y1 + split.y2) / 2) * (to.y - from.y)) /
      length;
    pills.forEach((l) => {
      const was = before.find((b) => b.key === l.key)?.shapes[0];
      if (was && Math.abs(past(was)) > 1e-6 && past(was) * past(l.shapes[0]) <= 0) {
        problems.push(`${say(l)} is on the other side of the colour split of link ${k}`);
      }
    });
  });

  labels
    .filter((l) => l.key.startsWith('port:'))
    .forEach((l) => {
      const was = before.find((b) => b.key === l.key)?.shapes[0];
      if (!was) {
        return;
      }
      const is = l.shapes[0];
      const end = (s: Shape, sign: number): Point => ({ x: s.cx + sign * s.hw * s.ux, y: s.cy + sign * s.hw * s.uy });
      // The end by its node, and the node: the nearest, with the option off.
      let best = { sign: 1, node: '', far: Infinity };
      for (const sign of [-1, 1]) {
        for (const n of nodes(before)) {
          const far = Math.min(...n.shapes.map((s) => distanceToBox(end(was, sign), boundsOf(s))));
          if (far < best.far) {
            best = { sign, node: n.key, far };
          }
        }
      }
      const [node, nodeWas] = [labels, before].map((drawn) => nodes(drawn).find((n) => n.key === best.node)?.shapes[0]);
      if (!node || !nodeWas) {
        return;
      }
      const grew = Math.max(0, node.hw - nodeWas.hw, node.hh - nodeWas.hh);
      const [from, to] = [end(was, best.sign), end(is, best.sign)];
      const slid = -best.sign * ((to.x - from.x) * was.ux + (to.y - from.y) * was.uy);
      if (slid > 2 * grew + 2 * Math.max(0, is.hh - was.hh) + pixel + 2 + 1e-6) {
        problems.push(
          `${say(l)} moved ${slid.toFixed(1)} along its link from ${best.node}, whose box grew by ${grew.toFixed(1)}`
        );
      }
    });
  return problems;
};
