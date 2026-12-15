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
import { measureText } from 'utils';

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

  svg.querySelectorAll('g[data-testid="link-value-label"]').forEach((g) => {
    const rect = g.querySelector(':scope > rect');
    const m = toViewBox(g, svg);
    if (!rect || !m) {
      return;
    }
    const half = num(rect, 'stroke-width') / 2;
    const [x, y] = [num(rect, 'x'), num(rect, 'y')];
    const [w, h] = [num(rect, 'width'), num(rect, 'height')];
    out.push({
      kind: 'value',
      text: (g.textContent ?? '').trim(),
      corners: corners(m, x - half, y - half, x + w + half, y + h + half),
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
    out.push({ kind: 'port', text, corners: corners(m, -hw, mid - fs / 2, hw, mid + fs / 2) });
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

export interface LabelProblem {
  // `a × b` for an overlap (keys sorted), `a clipped` for a clip
  key: string;
  px: number;
  // where it is, for the failure message
  at: Point;
}

const centre = (pts: Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

// Less than this is a touch, not an overlap: the panel moves a label until
// its box only meets the other's edge, and float error does the rest.
export const TOLERANCE_PX = 0.5;

/** Every overlap between two labels, and every label the viewBox clips. */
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
  return out.sort((a, b) => a.key.localeCompare(b.key));
};
