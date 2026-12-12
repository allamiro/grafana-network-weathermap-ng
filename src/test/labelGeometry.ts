// Where the labels of a drawn map are, read back from the panel's svg, for
// the Minimum Label Size tests (#545): every node's box and icon, value
// label pill (its border included) and port label text, in map units, and
// the part of the map the panel shows. With them a test can list the pairs
// of labels that overlap and the labels cut off at the map's edge.
import { Shape, shapeInside, shapesOverlap } from '../labelGrowth';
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
