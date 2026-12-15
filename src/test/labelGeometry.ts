// Where the labels of a drawn map are, read back from the panel's svg, for
// the Minimum Label Size tests (#545): every node's box and icon, value
// label pill (its border included) and port label text, in map units, and
// the part of the map the panel shows. With them a test can list the pairs
// of labels that overlap and the labels cut off at the map's edge.
import { EVEN_SPREAD, Shape, shapeInside, shapesOverlap } from '../labelGrowth';
import type { Box } from '../utils';

/** Text measured as a browser does, about 0.55 em a character, so a larger font makes a wider label. */
export const textWidth = (text: string, fs: number) => text.length * 0.55 * fs;

// jsdom's canvas mock measures 1 px a character at any size. utils keeps one
// canvas context, made on first use, so this goes in before anything renders
// (call it at the top of a test file).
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
          hw: textWidth(text, fs) / 2 + 1,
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

/** The value labels on each drawn link (a pill is centred on its link's line), by link, in drawing order. */
export const valueLabelsByLink = (svg: SVGSVGElement): DrawnLabel[][] => {
  const links = drawnLinkMarks(svg);
  const byLink: DrawnLabel[][] = links.map(() => []);
  drawnLabels(svg)
    .filter((l) => l.key.startsWith('value:'))
    .forEach((l) => {
      const at = { x: l.shapes[0].cx, y: l.shapes[0].cy };
      const far = links.map((link) => Math.min(Infinity, ...link.lines.map((line) => distanceToLine(at, line))));
      const nearest = far.indexOf(Math.min(...far));
      if (nearest >= 0) {
        byLink[nearest].push(l);
      }
    });
  return byLink;
};

/**
 * What Minimum Label Size got wrong in `on`, the map drawn with it, given
 * `off`, the same map and panel drawn without (#722). Empty when all is well:
 *
 * - a value label that grew or moved is a screen pixel or more from every
 *   arrowhead, every link's colour split and every node box and icon (one
 *   left as it is with the option off is not looked at: the map is laid out
 *   that way);
 * - the value labels on one link read as one size: none is drawn at more
 *   than EVEN_SPREAD times another;
 * - a value label is on the side of its link's colour split it is on with
 *   the option off: it still reads as that direction's value, and a link's
 *   two labels have not changed places;
 * - no port label's end by its node has moved along its link, away from the
 *   node, by more than it takes to move it off that node as it grew: twice
 *   what the node's box grew by, a screen pixel, and the 2 units the
 *   option-off layout keeps a label from its node.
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
      links.forEach((link, k) => {
        link.arrows.forEach((arrow) => {
          if (apart(box, arrow) < pixel - 1e-6) {
            problems.push(`${say(l)} ${near(apart(box, arrow))} an arrowhead of link ${k}`);
          }
        });
        if (link.split && apart(box, link.split) < pixel - 1e-6) {
          problems.push(`${say(l)} ${near(apart(box, link.split))} the colour split of link ${k}`);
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
    if (Math.max(...sizes) > Math.min(...sizes) * EVEN_SPREAD + 1e-9) {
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
      if (slid > 2 * grew + pixel + 2 + 1e-6) {
        problems.push(
          `${say(l)} moved ${slid.toFixed(1)} along its link from ${best.node}, whose box grew by ${grew.toFixed(1)}`
        );
      }
    });
  return problems;
};
