// Where a rendered map's legends sit over its content, and what they cover
// (#722). The legends are HTML laid over the map's svg (ColorScale,
// CompactColorScale, the status and animation legends in WeathermapPanel),
// placed at a saved position, a percentage of the panel, at their own pixel
// size, so on a smaller panel a legend covers more of the map. The panel
// keeps the color scale, the status legend and the animation legend off its
// nodes, links, value pills and port labels where it finds a clear spot
// (#557, legendContent.ts), and docks the narrow-panel legend off nodes only
// (compactLegend.ts); this checks what every legend covers, whatever placed
// it, and what the panel doesn't know of: the text of a background picture.
//
// jsdom has no layout, so each legend's box is worked out the way the
// browser lays it out, from the rendered markup and the styles jsdom resolves
// for it (padding, borders, font sizes, line heights, flex direction and gap,
// set widths and heights), with text as wide as labelBoxes.textWidth makes it
// (0.55 em a character). Then it is placed as the panel places it: at its
// saved percentage of the panel, moved by legendPlacement.placeLegends as the
// panel moves it (into the panel, above the timeline bar, off the timestamp
// and the other legends, and off what the map draws, #557: `content`, the
// content the panel itself gives its legend placement, see panelContent).
// The corner timestamp's text is placed and checked the same way (#722).
// The compact legend docks itself in its own inline style, so its box is
// read as it is.
//
// The map's content comes from the markup: value pills, port labels, node
// boxes (where node labels are drawn) and icons from labelBoxes, each
// link's line (the centre line of the polylines of its two halves), and the
// text of a background picture the demo exporter serves (backgroundTexts:
// the floor plan's room names, the racks' U numbers). Legends are turned into the
// viewBox's units by the fit the panel draws the map with (mapOnScreen: the
// viewBox fitted whole and centred in the svg, which is the panel above the
// timeline bar), so a legend and the map content are compared where they
// show on screen. Overlaps are in screen px.
import { createTheme } from '@grafana/data';
import { Box, placeLegends } from 'legendPlacement';
import { MapContent as PanelContent } from 'legendContent';
import {
  apply,
  LabelBox,
  labelBoxes,
  Matrix,
  overlapDepth,
  parseTransform,
  Point,
  textWidth,
  TOLERANCE_PX,
  toViewBox,
  viewBoxOf,
} from './labelBoxes';

// The pictures the demo exporter serves as map backgrounds (floor plan,
// racks): their text is part of the map a legend mustn't cover.
const { pictures } = require('../../testing/exporter/svg') as { pictures: Record<string, Buffer> };

const THEME = createTheme({ colors: { mode: 'dark' } });
const REM = THEME.typography.htmlFontSize ?? 14;
// Grafana's body text, which the panel inherits.
const BODY = { fontSize: THEME.typography.fontSize, lineHeight: Number(THEME.typography.body.lineHeight) };
// The gap the panel keeps around the stack of legend blocks (LEGEND_GAP in
// WeathermapPanel.tsx).
const LEGEND_GAP = 8;
// The gap it places the legends with (useLegendSpots in WeathermapPanel.tsx):
// between them, and from what the map draws.
const PLACING_GAP = THEME.spacing.gridSize / 2;
// The timeline bar's height before it is measured, as the panel takes it
// (theme.spacing.gridSize * 6), and about what it measures.
const TIMELINE_HEIGHT = THEME.spacing.gridSize * 6;

// ---------------------------------------------------------------------------
// Panel size from a dashboard's gridPos

/**
 * The size of a panel's content, in px, on a dashboard shown in a browser
 * window `browserWidth` px wide, as Grafana lays the dashboard out
 * (react-grid-layout as Grafana sets it up, and PanelChrome):
 *
 *   grid width   = browserWidth - 2 * 16          (the page's side padding;
 *                  kiosk or the menu undocked, as the screenshot review is taken)
 *   column       = (grid width - 23 * 8) / 24     (24 columns, 8 px apart)
 *   panel width  = w * column + (w - 1) * 8
 *   panel height = h * 30 + (h - 1) * 8           (30 px rows, 8 px apart)
 *   content      = panel width  - 2 * 8 - 2       (8 px padding, 1 px border)
 *                  panel height - 32 - 2 * 8 - 2  (a 32 px title bar; none
 *                  without a title, which Grafana then shows on hover)
 *
 * Widths from 769 px up: narrower, Grafana stacks every panel full width.
 * A panel saved without a gridPos (the corpus maps) is taken as full width,
 * 20 rows high.
 */
export const panelSizeAt = (
  browserWidth: number,
  gridPos: { w?: number; h?: number } | undefined,
  hasTitle: boolean
): { width: number; height: number } => {
  const w = gridPos?.w ?? 24;
  const h = gridPos?.h ?? 20;
  const grid = browserWidth - 2 * 16;
  const column = (grid - 23 * 8) / 24;
  const width = w * column + (w - 1) * 8;
  const height = h * 30 + (h - 1) * 8;
  return {
    width: Math.floor(width - 2 * 8 - 2),
    height: Math.floor(height - (hasTitle ? 32 : 0) - 2 * 8 - 2),
  };
};

// ---------------------------------------------------------------------------
// A small layout of an element's box from its resolved styles

interface Inherited {
  fontSize: number;
  // a unitless line height scales with each element's font size; px doesn't
  lineHeight: { factor: number } | { px: number };
  nowrap: boolean;
}

const length = (value: string | undefined, fontSize: number): number | undefined => {
  const m = /^(-?[\d.]+)(px|rem|em)?$/.exec((value ?? '').trim());
  if (!m) {
    return undefined;
  }
  const n = parseFloat(m[1]);
  return m[2] === 'rem' ? n * REM : m[2] === 'em' ? n * fontSize : n;
};

const inherit = (el: Element, from: Inherited): Inherited => {
  const cs = getComputedStyle(el);
  const fontSize = length(cs.fontSize, from.fontSize) ?? from.fontSize;
  const lh = (cs.lineHeight ?? '').trim();
  let lineHeight = from.lineHeight;
  if (lh === 'normal') {
    lineHeight = { factor: 1.2 };
  } else if (/^[\d.]+$/.test(lh)) {
    lineHeight = { factor: parseFloat(lh) };
  } else if (lh !== '') {
    lineHeight = { px: length(lh, fontSize) ?? 0 };
  }
  const ws = (cs.whiteSpace ?? '').trim();
  return { fontSize, lineHeight, nowrap: ws === '' ? from.nowrap : ws === 'nowrap' || ws === 'pre' };
};

const lineOf = (i: Inherited) => ('px' in i.lineHeight ? i.lineHeight.px : i.lineHeight.factor * i.fontSize);

type Size = { width: number; height: number };

const sides = (el: Element, fontSize: number, prop: 'padding' | 'margin' | 'border') => {
  const cs = getComputedStyle(el) as unknown as Record<string, string>;
  const get = (side: string) =>
    length(prop === 'border' ? cs[`border${side}Width`] : cs[`${prop}${side}`], fontSize) ?? 0;
  return { top: get('Top'), right: get('Right'), bottom: get('Bottom'), left: get('Left') };
};

const INLINE = new Set(['span', 'a', 'b', 'strong', 'em', 'i', 'small', 'label']);

// A text run `avail` px wide: its width, and its height in lines.
const textSize = (text: string, i: Inherited, avail: number): Size => {
  const w = textWidth(text, i.fontSize);
  const lines = i.nowrap || w <= avail || avail <= 0 ? 1 : Math.ceil(w / avail);
  return { width: lines > 1 ? avail : w, height: lines * lineOf(i) };
};

const visibleText = (n: Node) => (n.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * An element's border box as the browser would lay it out, given `avail` px
 * of width: block children stacked, flex rows and columns with their gaps,
 * text runs wrapped (unless nowrap) at the width left for them. Margins
 * of children count in their parent's size.
 */
export const layoutSize = (el: Element, parent: Inherited, avail: number): Size => {
  const cs = getComputedStyle(el);
  if (cs.display === 'none') {
    return { width: 0, height: 0 };
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'svg') {
    return { width: Number(el.getAttribute('width')) || 0, height: Number(el.getAttribute('height')) || 0 };
  }
  const own = inherit(el, parent);
  const pad = sides(el, own.fontSize, 'padding');
  const border = sides(el, own.fontSize, 'border');
  const chromeX = pad.left + pad.right + border.left + border.right;
  const chromeY = pad.top + pad.bottom + border.top + border.bottom;
  const borderBox = cs.boxSizing === 'border-box';
  const setW = length(cs.width, own.fontSize);
  const setH = length(cs.height, own.fontSize);
  const maxW = length(cs.maxWidth, own.fontSize);
  let inner = (setW !== undefined ? (borderBox ? setW - chromeX : setW) : avail - chromeX) as number;
  if (maxW !== undefined) {
    inner = Math.min(inner, borderBox ? maxW - chromeX : maxW);
  }
  const display = cs.display || (INLINE.has(tag) ? 'inline' : 'block');
  const flex = display === 'flex' || display === 'inline-flex';
  const column = flex && cs.flexDirection === 'column';
  const gap = length(cs.columnGap || cs.gap, own.fontSize) ?? 0;
  const rowGap = length(cs.rowGap || cs.gap, own.fontSize) ?? 0;

  const children = Array.from(el.childNodes).filter(
    (n) => (n.nodeType === Node.TEXT_NODE && visibleText(n) !== '') || n.nodeType === Node.ELEMENT_NODE
  );
  type Item = Size & { text?: string; margin: { top: number; right: number; bottom: number; left: number } };
  const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
  const items: Item[] = children.map((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      return { ...textSize(visibleText(n), own, inner), text: visibleText(n), margin: NONE };
    }
    const child = n as Element;
    const margin = sides(child, inherit(child, own).fontSize, 'margin');
    // An inline element of text alone, outside a flex box, is part of its
    // parent's line: as wide as its text.
    const childDisplay = getComputedStyle(child).display || (INLINE.has(child.tagName.toLowerCase()) ? 'inline' : '');
    if (!flex && childDisplay === 'inline' && child.children.length === 0) {
      return { ...textSize(visibleText(child), inherit(child, own), inner), text: visibleText(child), margin };
    }
    return { ...layoutSize(child, own, inner - margin.left - margin.right), margin };
  });

  let content: Size;
  if (flex && !column) {
    // A row: text items shrink into what the others leave, and wrap there.
    const fixed = items
      .filter((it) => it.text === undefined)
      .reduce((a, it) => a + it.width + it.margin.left + it.margin.right, 0);
    const gaps = gap * Math.max(0, items.length - 1);
    const texts = items.filter((it) => it.text !== undefined);
    const textAvail = texts.length > 0 ? Math.max(1, (inner - fixed - gaps) / texts.length) : 0;
    const sized = items.map((it) => (it.text !== undefined ? { ...it, ...textSize(it.text, own, textAvail) } : it));
    content = {
      width: sized.reduce((a, it) => a + it.width + it.margin.left + it.margin.right, 0) + gaps,
      height: Math.max(0, ...sized.map((it) => it.height + it.margin.top + it.margin.bottom)),
    };
  } else if (column || items.some((it) => it.text === undefined)) {
    content = {
      width: Math.max(0, ...items.map((it) => it.width + it.margin.left + it.margin.right)),
      height:
        items.reduce((a, it) => a + it.height + it.margin.top + it.margin.bottom, 0) +
        (column ? rowGap * Math.max(0, items.length - 1) : 0),
    };
  } else {
    // Text only: one run, wrapped at the width there is.
    content = textSize(items.map((it) => it.text).join(' '), own, inner);
  }
  const width = setW !== undefined ? (borderBox ? setW : setW + chromeX) : Math.min(content.width, inner) + chromeX;
  const height = setH !== undefined ? (borderBox ? setH : setH + chromeY) : content.height + chromeY;
  return { width, height };
};

const ROOT: Inherited = { fontSize: BODY.fontSize, lineHeight: { factor: BODY.lineHeight }, nowrap: false };

// ---------------------------------------------------------------------------
// The legends, placed as the panel places them

export interface LegendBox {
  // `color scale`, `color scale stack`, `compact color scale`,
  // `status legend`, `animation legend`, `timestamp` (its text)
  name: string;
  // in panel px, from the panel's top-left corner
  box: Box;
}

const DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * Every legend the panel draws over the map, where it shows on a panel
 * `panel.width` × `panel.height` px. `wrapper` is the panel's root element;
 * `content` is what the map draws there, as the panel gives it to its
 * legend placement (panelContent): the legends keep clear of it (#557).
 */
export const legendBoxes = (wrapper: Element, panel: Size, content?: PanelContent): LegendBox[] => {
  const { width: W, height: H } = panel;
  const child = (testId: string) => wrapper.querySelector<HTMLElement>(`:scope > [data-testid="${testId}"]`);
  const timeline = wrapper.querySelector('[data-testid="weathermap-timeline"]') !== null;
  const room = { width: W, height: H - (timeline ? TIMELINE_HEIGHT : 0) };
  const percent = (el: HTMLElement, side: 'top' | 'left', total: number) => {
    // The saved position, written into the legend's class as a percentage.
    const v = getComputedStyle(el)[side];
    return v.endsWith('%') ? (parseFloat(v) / 100) * total : (length(v, ROOT.fontSize) ?? 0);
  };
  const out: LegendBox[] = [];

  const scaleEl = child('color-scale');
  const stackEl = child('color-scale-stack');
  // The compact legend (#545) docks itself: its inline style is its box.
  const compactEl = [scaleEl, stackEl].find((el) => el?.style.width && el.style.height && el.style.top);
  let colorScale: Box | undefined;
  let colorScalePadding = 0;
  let scaleStack: Box | undefined;
  if (compactEl) {
    scaleStack = {
      left: parseFloat(compactEl.style.left),
      top: parseFloat(compactEl.style.top),
      width: parseFloat(compactEl.style.width),
      height: parseFloat(compactEl.style.height),
    };
    out.push({ name: 'compact color scale', box: scaleStack });
  } else if (stackEl) {
    // Scale profile blocks (#469): fitted into the panel (fitLegendStack),
    // ending 8 px before the right edge and above the timeline bar.
    const left = percent(stackEl, 'left', W);
    const top = percent(stackEl, 'top', H);
    const size = layoutSize(stackEl, ROOT, W);
    scaleStack = {
      left,
      top,
      width: Math.min(size.width, W - left - LEGEND_GAP),
      height: Math.min(size.height, room.height - top - LEGEND_GAP),
    };
  } else if (scaleEl) {
    colorScale = {
      left: percent(scaleEl, 'left', W),
      top: percent(scaleEl, 'top', H),
      ...layoutSize(scaleEl, ROOT, W),
    };
    // With no background (it then has a border, too) its padding is not
    // painted: the panel moves it only for content under what is (#557).
    const cs = getComputedStyle(scaleEl);
    const bare =
      !(parseFloat(cs.borderTopWidth) > 0) && ['', 'transparent', 'rgba(0, 0, 0, 0)'].includes(cs.backgroundColor);
    colorScalePadding = bare ? parseFloat(cs.paddingTop) || 0 : 0;
  }

  const statusEl = child('status-legend');
  let statusLegend: Box | undefined;
  if (statusEl) {
    const left = percent(statusEl, 'left', W);
    // Absolutely placed with no width: as wide as its content, up to the
    // panel's width (legendPlacement.ownSize).
    statusLegend = { left, top: percent(statusEl, 'top', H), ...layoutSize(statusEl, ROOT, W) };
  }

  const animationEl = child('animation-legend');
  let animationLegend: Box | undefined;
  if (animationEl) {
    // bottom: 1%, left: 1%; above the timeline bar when there is one (#677).
    const size = layoutSize(animationEl, ROOT, W * 0.99);
    animationLegend = { left: W * 0.01, top: room.height - H * 0.01 - size.height, ...size };
  }

  // The corner timestamp's text, bottom right (above the timeline bar).
  const stampEl = Array.from(wrapper.querySelectorAll('div, span')).find(
    (el) => el.children.length === 0 && DATE.test((el.textContent ?? '').trim())
  );
  let timestamp: Box | undefined;
  let timestampPadding: ReturnType<typeof sides> | undefined;
  if (stampEl) {
    const i = inherit(stampEl, ROOT);
    const pad = sides(stampEl, i.fontSize, 'padding');
    timestampPadding = pad;
    const text = textSize((stampEl.textContent ?? '').trim(), i, W);
    timestamp = {
      left: W - pad.right - text.width,
      top: room.height - pad.bottom - text.height,
      ...text,
    };
  }

  // The data notice, centred at the top: the animation legend keeps off it,
  // and so does a legend moved off the map's content.
  const noticeEl = child('weathermap-data-notice');
  let notice: Box | undefined;
  let noticeHome: Box | undefined;
  if (noticeEl) {
    const size = layoutSize(noticeEl, ROOT, W * 0.9);
    noticeHome = { left: (W - size.width) / 2, top: 8, ...size };
    notice = animationLegend ? noticeHome : undefined;
  }

  const spots = placeLegends(
    room,
    { colorScale, colorScalePadding, statusLegend, animationLegend, timestamp, timestampPadding, notice, noticeHome },
    PLACING_GAP,
    scaleStack,
    content
  );
  if (colorScale) {
    out.push({ name: 'color scale', box: { ...colorScale, ...spots.colorScale } });
  }
  if (stackEl && !compactEl && scaleStack) {
    out.push({ name: 'color scale stack', box: scaleStack });
  }
  if (statusLegend) {
    out.push({ name: 'status legend', box: { ...statusLegend, ...spots.statusLegend } });
  }
  if (animationLegend) {
    const shift = spots.animationLegend ?? { x: 0, y: 0 };
    out.push({
      name: 'animation legend',
      box: { ...animationLegend, left: animationLegend.left + shift.x, top: animationLegend.top + shift.y },
    });
  }
  // The corner timestamp's text, where it is moved to (#722): it keeps the
  // gap from the map's content as well as from the legends.
  if (timestamp) {
    const shift = spots.timestamp ?? { x: 0, y: 0 };
    out.push({
      name: 'timestamp',
      box: { ...timestamp, left: timestamp.left + shift.x, top: timestamp.top + shift.y },
    });
  }
  return out.filter((l) => l.box.width > 0 && l.box.height > 0);
};

// ---------------------------------------------------------------------------
// What the legends cover

/** How the map is fitted into the svg: panel px = margin + fit * viewBox units. */
export interface MapFit {
  fit: number;
  marginX: number;
  marginY: number;
}

/** The viewBox fitted whole and centred into the map's area: the panel above the timeline bar. */
export const mapFit = (svg: Element, panel: Size, timeline: boolean): MapFit => {
  const view = viewBoxOf(svg);
  const height = panel.height - (timeline ? TIMELINE_HEIGHT : 0);
  const fit = Math.min(panel.width / view.width, height / view.height);
  return { fit, marginX: (panel.width - view.width * fit) / 2, marginY: (height - view.height * fit) / 2 };
};

/**
 * What the map draws, as the panel gives it to its legend placement
 * (legendContent in WeathermapPanel.tsx), where it shows on the panel.
 * `drawn` is what the panel worked out under jsdom, which measures no
 * timeline bar: the map fitted into the panel's whole height (`from`). In a
 * browser the map is fitted above the bar (`to`), so each box and line is
 * moved from the one fit to the other. Without a bar the two are the same.
 */
export const panelContent = (drawn: PanelContent, from: MapFit, to: MapFit): PanelContent => {
  const k = to.fit / from.fit;
  const x = (v: number) => (v - from.marginX) * k + to.marginX;
  const y = (v: number) => (v - from.marginY) * k + to.marginY;
  return {
    boxes: drawn.boxes.map((b) => ({ left: x(b.left), top: y(b.top), width: b.width * k, height: b.height * k })),
    lines: drawn.lines.map((l) => ({ x1: x(l.x1), y1: y(l.y1), x2: x(l.x2), y2: y(l.y2), half: l.half * k })),
  };
};

/** A box in panel px as viewBox corners. */
export const toMapUnits = (b: Box, f: MapFit): Point[] => {
  const x1 = (b.left - f.marginX) / f.fit;
  const y1 = (b.top - f.marginY) / f.fit;
  const x2 = (b.left + b.width - f.marginX) / f.fit;
  const y2 = (b.top + b.height - f.marginY) / f.fit;
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
};

// The part of segment p→q inside an axis-aligned box (Liang-Barsky), or null.
const clipSegment = (p: Point, q: Point, b: { x1: number; y1: number; x2: number; y2: number }) => {
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const edges: Array<[number, number]> = [
    [-dx, p.x - b.x1],
    [dx, b.x2 - p.x],
    [-dy, p.y - b.y1],
    [dy, b.y2 - p.y],
  ];
  for (const [pe, qe] of edges) {
    if (pe === 0) {
      if (qe < 0) {
        return null;
      }
      continue;
    }
    const t = qe / pe;
    if (pe < 0) {
      t0 = Math.max(t0, t);
    } else {
      t1 = Math.min(t1, t);
    }
    if (t0 > t1) {
      return null;
    }
  }
  return [
    { x: p.x + t0 * dx, y: p.y + t0 * dy },
    { x: p.x + t1 * dx, y: p.y + t1 * dy },
  ];
};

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

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * The text drawn in the map's background picture, when it is one the demo
 * exporter serves (testing/exporter/svg.js: the floor plan's room names, the
 * racks' U numbers and faceplate text), as boxes in viewBox units: the
 * picture fitted into its <image> as its preserveAspectRatio says, each text
 * 0.55 em a character wide, from 0.8 em above its baseline to 0.2 em below.
 * Pictures from anywhere else are opaque to the test.
 */
export const backgroundTexts = (svg: Element): LabelBox[] => {
  const out: LabelBox[] = [];
  svg.querySelectorAll('image').forEach((image) => {
    const href = image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? '';
    let picture: Buffer | undefined;
    try {
      picture = pictures[new URL(href, 'http://localhost').pathname];
    } catch {
      picture = undefined;
    }
    const m = toViewBox(image, svg);
    if (!picture || !m) {
      return;
    }
    const doc = new DOMParser().parseFromString(picture.toString(), 'image/svg+xml');
    const root = doc.documentElement;
    const [, , vw, vh] = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    const num = (attr: string) => parseFloat(image.getAttribute(attr) ?? '0') || 0;
    const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
    const par = image.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet';
    let sx = w / vw;
    let sy = h / vh;
    if (par !== 'none') {
      sx = sy = par.includes('slice') ? Math.max(sx, sy) : Math.min(sx, sy);
    }
    const fitted: Matrix = [sx, 0, 0, sy, x + (w - vw * sx) / 2, y + (h - vh * sy) / 2];
    const inherited = (el: Element, attr: string) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const v = e.getAttribute(attr);
        if (v !== null) {
          return v;
        }
      }
      return null;
    };
    doc.querySelectorAll('text').forEach((t) => {
      const text = (t.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text === '') {
        return;
      }
      let tm: Matrix = [1, 0, 0, 1, 0, 0];
      for (let e: Element | null = t; e && e !== root; e = e.parentElement) {
        tm = multiply(parseTransform(e.getAttribute('transform')), tm);
      }
      const all = multiply(m, multiply(fitted, tm));
      const fs = parseFloat(inherited(t, 'font-size') ?? '16') || 16;
      const width = textWidth(text, fs);
      const anchor = inherited(t, 'text-anchor');
      const tx =
        (parseFloat(t.getAttribute('x') ?? '0') || 0) -
        (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0);
      const ty = parseFloat(t.getAttribute('y') ?? '0') || 0;
      out.push({
        kind: 'background',
        text,
        key: '',
        corners: [
          { x: tx, y: ty - 0.8 * fs },
          { x: tx + width, y: ty - 0.8 * fs },
          { x: tx + width, y: ty + 0.2 * fs },
          { x: tx, y: ty + 0.2 * fs },
        ].map((p) => apply(all, p)),
      });
    });
  });
  const seen = new Map<string, number>();
  return out.map((b) => {
    const base = `background ${JSON.stringify(b.text)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...b, key: n === 1 ? base : `${base} #${n}` };
  });
};

export interface MapLink {
  // `link "A–Z"`: the nodes nearest its two ends
  name: string;
  // its line, in viewBox units: the A half then the Z half
  lines: Point[][];
}

/** Each drawn link's line, named by the nodes at its ends. */
export const mapLinks = (svg: Element): MapLink[] => {
  const nodes = new Map<number, { text: string; centre: Point }>();
  labelBoxes(svg).forEach((b) => {
    if ((b.kind === 'node' || b.kind === 'icon') && b.node !== undefined && !nodes.has(b.node)) {
      const c = b.corners;
      nodes.set(b.node, {
        text: b.text,
        centre: { x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 },
      });
    }
  });
  const nearest = (p: Point | undefined) => {
    let best = '?';
    let d = Infinity;
    nodes.forEach((n) => {
      const dn = p ? Math.hypot(n.centre.x - p.x, n.centre.y - p.y) : Infinity;
      if (dn < d) {
        d = dn;
        best = n.text || '?';
      }
    });
    return best;
  };
  const out: MapLink[] = [];
  svg.querySelectorAll('g[data-testid="link"]').forEach((g) => {
    const lines = Array.from(g.querySelectorAll(':scope > polyline'))
      .map((pl) => {
        const m = toViewBox(pl, svg);
        return m ? pointsOf(pl).map((p) => apply(m, p)) : [];
      })
      .filter((l) => l.length > 1);
    if (lines.length === 0) {
      return;
    }
    // The A half starts at A; the Z half, when drawn, starts at Z.
    const a = nearest(lines[0][0]);
    const z = nearest(lines.length > 1 ? lines[1][0] : lines[0][lines[0].length - 1]);
    out.push({ name: `link "${a}–${z}"`, lines });
  });
  const seen = new Map<string, number>();
  return out.map((l) => {
    const n = (seen.get(l.name) ?? 0) + 1;
    seen.set(l.name, n);
    return n === 1 ? l : { ...l, name: `${l.name} #${n}` };
  });
};

export interface LegendProblem {
  // `<legend> × <what it covers>`
  key: string;
  // the overlap in screen px: depth for a box, length of line for a link
  px: number;
  // where, in the map's viewBox units
  at: Point;
}

/**
 * Every node box (and so node label), icon, value pill, port label and link
 * line a legend covers by more than half a pixel on screen.
 */
/** What a legend mustn't cover, read from the map's markup once. */
export interface MapContent {
  boxes: LabelBox[];
  links: MapLink[];
}

export const mapContent = (svg: Element): MapContent => ({
  boxes: [...labelBoxes(svg), ...backgroundTexts(svg)],
  links: mapLinks(svg),
});

export const legendProblems = (
  { boxes: content, links }: MapContent,
  legends: LegendBox[],
  fit: MapFit
): LegendProblem[] => {
  const out: LegendProblem[] = [];
  legends.forEach((legend) => {
    const corners = toMapUnits(legend.box, fit);
    const b = { x1: corners[0].x, y1: corners[0].y, x2: corners[2].x, y2: corners[2].y };
    content.forEach((c) => {
      const depth = overlapDepth(corners, c.corners) * fit.fit;
      if (depth > TOLERANCE_PX) {
        const xs = c.corners.map((p) => p.x);
        const ys = c.corners.map((p) => p.y);
        out.push({
          key: `${legend.name} × ${c.key}`,
          px: depth,
          at: {
            x: (Math.max(b.x1, Math.min(...xs)) + Math.min(b.x2, Math.max(...xs))) / 2,
            y: (Math.max(b.y1, Math.min(...ys)) + Math.min(b.y2, Math.max(...ys))) / 2,
          },
        });
      }
    });
    links.forEach((link) => {
      let inside = 0;
      let at: Point | undefined;
      link.lines.forEach((line) =>
        line.slice(1).forEach((q, i) => {
          const part = clipSegment(line[i], q, b);
          if (part) {
            const len = Math.hypot(part[1].x - part[0].x, part[1].y - part[0].y) * fit.fit;
            at = at ?? { x: (part[0].x + part[1].x) / 2, y: (part[0].y + part[1].y) / 2 };
            inside += len;
          }
        })
      );
      if (inside > TOLERANCE_PX && at) {
        out.push({ key: `${legend.name} × ${link.name}`, px: inside, at });
      }
    });
  });
  return out.sort((x, y) => x.key.localeCompare(y.key));
};
