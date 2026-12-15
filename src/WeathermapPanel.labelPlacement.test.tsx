import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from 'types';
import {
  generateBasicLink,
  generateBasicNode,
  handleVersionedStateUpdates,
  measureText,
  pointAtPathPercent,
} from 'utils';
import { getData, theme } from 'testData';

// #476: a link's labels must never be drawn inside its own node's box (the
// node's rectangle plus its icon), because nodes are painted over links and
// the label disappears. Found on an FTTx map whose links attach at node
// centers: port labels sat at most 30 px from the center, inside the node at
// any link length, and value labels on short links slid under the icon.

// Text as the canvas measures it. jsdom's canvas mock gives 1 px per
// character at any font size; a test can switch to real-font widths. utils
// creates its canvas context once, on first use, so wrap getContext before
// any test renders.
let realFontWidths = false;
const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const ctx = (originalGetContext as (...a: unknown[]) => unknown).apply(
      this,
      args
    ) as CanvasRenderingContext2D | null;
    if (ctx && args[0] === '2d') {
      const measure = ctx.measureText.bind(ctx);
      ctx.measureText = (text: string) => {
        if (!realFontWidths) {
          return measure(text);
        }
        // About 0.55 em per character, and a value label as wide as "2.4 Gb/s".
        const fs = parseFloat(ctx.font);
        return {
          width: text === 'n/a' ? 40 : text.length * 0.55 * fs,
          actualBoundingBoxAscent: 0.7 * fs,
        } as TextMetrics;
      };
    }
    return ctx;
  } as typeof HTMLCanvasElement.prototype.getContext;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

const panelProps = (weathermap: Weathermap, width = 800, height = 600) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    transparent: false,
    width,
    height,
    fieldConfig: {},
    renderCounter: 1,
    title: 'labels',
    eventBus: {},
    onOptionsChange: () => {},
  }) as unknown as PanelProps<SimpleOptions>;

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const ICON = 'public/plugins/tamirsuliman-weathermap-panel/icons/optical/olt.svg';

const withIcon = (n: Node): Node => ({
  ...n,
  nodeIcon: {
    src: ICON,
    name: 'optical/olt',
    size: { width: 36, height: 36 },
    padding: { vertical: 0, horizontal: 0 },
    drawInside: false,
  },
});

// Builds a map from node positions and [from, to, anchorA, anchorZ] links.
// Every link carries port labels named after its ends, so each label can be
// found and checked against its own node.
const buildMap = (
  positions: Record<string, [number, number]>,
  links: Array<[string, string, Anchor?, Anchor?]>
): Weathermap => {
  const base = getData(theme);
  const nodes: Record<string, Node> = {};
  for (const [label, pos] of Object.entries(positions)) {
    nodes[label] = withIcon(generateBasicNode(label, pos, theme));
  }
  const built: Link[] = links.map(([a, z, anchorA = Anchor.Center, anchorZ = Anchor.Center], i) => {
    const l = generateBasicLink([nodes[a], nodes[z]]);
    l.id = `lp-${i}`;
    l.sides.A.anchor = anchorA;
    l.sides.Z.anchor = anchorZ;
    l.sides.A.portLabel = `${a}>${z}`;
    l.sides.Z.portLabel = `${z}<${a}`;
    nodes[a].anchors[anchorA].numLinks++;
    nodes[z].anchors[anchorZ].numLinks++;
    return l;
  });
  for (const l of built) {
    l.nodes = [nodes[l.nodes[0].label!], nodes[l.nodes[1].label!]];
  }
  return handleVersionedStateUpdates({ ...base, nodes: Object.values(nodes), links: built }, theme);
};

const translate = (el: Element | null): [number, number] => {
  const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(el?.getAttribute('transform') ?? '');
  if (!m) {
    throw new Error(`no translate on ${el?.outerHTML.slice(0, 80)}`);
  }
  return [parseFloat(m[1]), parseFloat(m[2])];
};

const num = (el: Element, attr: string) => parseFloat(el.getAttribute(attr) ?? 'NaN');

// The boxes a node covers, read from what was actually drawn.
const nodeBoxes = (label: string, count = 2): Box[] => {
  const g = screen.getByText(label, { selector: 'text' }).closest('g')!;
  const [x, y] = translate(g);
  const boxes: Box[] = [];
  for (const el of Array.from(g.querySelectorAll(':scope > rect, :scope > image'))) {
    const bx = x + num(el, 'x');
    const by = y + num(el, 'y');
    boxes.push({ x1: bx, y1: by, x2: bx + num(el, 'width'), y2: by + num(el, 'height') });
  }
  expect(boxes).toHaveLength(count); // the rectangle and the icon: the guard against a vacuous pass
  return boxes;
};

const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

interface Point {
  x: number;
  y: number;
}

// The corners of a port label's text as drawn: rotated along the link and
// centered on its point, with its baseline `y` px across the link. Its glyphs
// are about 1 em tall with their middle 0.3 em above the baseline. (jsdom
// measures text at 1 px per character, so test labels are short.)
const portLabelCorners = (text: string, fontSize: number): Point[] => {
  const t = screen.getByText(text);
  const g = t.closest('g')!;
  const [gx, gy] = translate(g);
  const angle = (parseFloat(/rotate\(\s*([-0-9.e]+)/.exec(g.getAttribute('transform')!)![1]) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const across = num(t, 'y') - 0.3 * fontSize;
  const cx = gx - across * sin;
  const cy = gy + across * cos;
  const halfW = measureText(text, fontSize).width / 2 + 1;
  const halfH = fontSize / 2;
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => ({
    x: cx + sx * halfW * cos - sy * halfH * sin,
    y: cy + sx * halfW * sin + sy * halfH * cos,
  }));
};

// Two rectangles overlap unless the direction of some edge of either one
// separates their projections.
const textHitsBox = (corners: Point[], b: Box): boolean => {
  const box = [
    { x: b.x1, y: b.y1 },
    { x: b.x2, y: b.y1 },
    { x: b.x2, y: b.y2 },
    { x: b.x1, y: b.y2 },
  ];
  const axes = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: corners[1].x - corners[0].x, y: corners[1].y - corners[0].y },
    { x: corners[2].x - corners[1].x, y: corners[2].y - corners[1].y },
  ];
  return axes.every((a) => {
    const p = corners.map((c) => c.x * a.x + c.y * a.y);
    const q = box.map((c) => c.x * a.x + c.y * a.y);
    return Math.max(...p) > Math.min(...q) && Math.max(...q) > Math.min(...p);
  });
};

// Two rotated rectangles (corner lists) overlap unless an edge direction of
// either separates them.
const quadsOverlap = (a: Point[], b: Point[]): boolean =>
  [a, b]
    .flatMap((q) => [0, 1].map((i) => ({ x: q[i + 1].x - q[i].x, y: q[i + 1].y - q[i].y })))
    .every((ax) => {
      const p = a.map((c) => c.x * ax.x + c.y * ax.y);
      const q = b.map((c) => c.x * ax.x + c.y * ax.y);
      return Math.max(...p) > Math.min(...q) && Math.max(...q) > Math.min(...p);
    });

// Value labels in DOM order: all A-side labels, then all Z-side labels.
const valueLabelBoxes = (): Box[] =>
  screen.getAllByTestId('link-value-label').map((g) => {
    const [x, y] = translate(g);
    const r = g.querySelector('rect')!;
    return {
      x1: x + num(r, 'x'),
      y1: y + num(r, 'y'),
      x2: x + num(r, 'x') + num(r, 'width'),
      y2: y + num(r, 'y') + num(r, 'height'),
    };
  });

const shapes: Array<{ name: string; positions: Record<string, [number, number]>; links: Array<[string, string]> }> = [
  // The repro: one node 120 px above another, joined at their centers.
  { name: 'vertical, short', positions: { UP: [300, 100], LOW: [300, 220] }, links: [['UP', 'LOW']] },
  // The same link drawn from the lower node: now the A side leaves through
  // its own icon and needs more than half the link to clear it.
  { name: 'vertical, short, A below', positions: { LOW: [300, 220], UP: [300, 100] }, links: [['LOW', 'UP']] },
  // Reaching the lower node from above runs into its icon.
  { name: 'diagonal, short', positions: { UP: [260, 100], LOW: [340, 230] }, links: [['UP', 'LOW']] },
  // An OLT-like hub with links leaving in five directions.
  {
    name: 'hub with five links',
    positions: { HUB: [400, 300], N: [400, 120], E: [620, 300], S: [400, 470], W: [180, 300], NE: [560, 150] },
    links: [
      ['HUB', 'N'],
      ['HUB', 'E'],
      ['HUB', 'S'],
      ['HUB', 'W'],
      ['HUB', 'NE'],
    ],
  },
];

describe('link labels stay clear of their own node (#476)', () => {
  test.each(shapes)('$name: port labels are not drawn inside their node', ({ positions, links }) => {
    const wm = buildMap(positions, links);
    const fs = wm.settings.fontSizing.link;
    render(<WeathermapPanel {...panelProps(wm)} />);
    for (const [a, z] of links) {
      expect(nodeBoxes(a).filter((b) => textHitsBox(portLabelCorners(`${a}>${z}`, fs), b))).toEqual([]);
      expect(nodeBoxes(z).filter((b) => textHitsBox(portLabelCorners(`${z}<${a}`, fs), b))).toEqual([]);
    }
  });

  // A 90 px link is too short for a port label to clear the icon of the lower
  // node within its own half (value labels, one per half, stop at the middle):
  // the port label goes past the middle rather than stay hidden. Drawn both
  // ways, so the A side and the Z side each have to.
  test.each([
    { name: 'A below', link: ['LOW', 'UP'] },
    { name: 'Z below', link: ['UP', 'LOW'] },
  ])('$name: a port label passes the middle of a short link to clear its node', ({ link: [a, z] }) => {
    const wm = buildMap({ UP: [300, 100], LOW: [300, 190] }, [[a, z]]);
    const fs = wm.settings.fontSizing.link;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(nodeBoxes(a).filter((b) => textHitsBox(portLabelCorners(`${a}>${z}`, fs), b))).toEqual([]);
    expect(nodeBoxes(z).filter((b) => textHitsBox(portLabelCorners(`${z}<${a}`, fs), b))).toEqual([]);
    const [, lowY] = translate(screen.getByText(a === 'LOW' ? 'LOW>UP' : 'LOW<UP').closest('g'));
    expect(lowY).toBeLessThan(145);
  });

  test.each(shapes)('$name: value labels are not drawn inside their node', ({ positions, links }) => {
    render(<WeathermapPanel {...panelProps(buildMap(positions, links))} />);
    const labels = valueLabelBoxes();
    expect(labels).toHaveLength(links.length * 2);
    links.forEach(([a, z], i) => {
      expect(nodeBoxes(a).filter((b) => overlaps(labels[i], b))).toEqual([]);
      expect(nodeBoxes(z).filter((b) => overlaps(labels[links.length + i], b))).toEqual([]);
    });
  });

  // Control: labels that were already clear of their node keep exactly the
  // position they had before, so maps without the problem do not change.
  test('labels already clear of the node do not move', () => {
    const wm = buildMap({ L: [100, 300], R: [600, 300] }, [['L', 'R', Anchor.Right, Anchor.Left]]);
    render(<WeathermapPanel {...panelProps(wm)} />);
    const [lx, ly] = translate(screen.getByText('L', { selector: 'text' }).closest('g'));
    const [rx] = translate(screen.getByText('R', { selector: 'text' }).closest('g'));
    const halfL = (nodeBoxes('L')[0].x2 - nodeBoxes('L')[0].x1) / 2;
    const halfR = (nodeBoxes('R')[0].x2 - nodeBoxes('R')[0].x1) / 2;
    const stroke = wm.links[0].stroke;
    // Right/Left anchors start the link at the rectangle's edge.
    const startA = lx + halfL - stroke / 2;
    const startZ = rx - halfR + stroke / 2;

    // Port labels: 30 px out from the link's start, as before.
    const [pax] = translate(screen.getByText('L>R').closest('g'));
    const [pzx] = translate(screen.getByText('R<L').closest('g'));
    expect(pax).toBeCloseTo(startA + 30, 5);
    expect(pzx).toBeCloseTo(startZ - 30, 5);

    // Value labels: 27.5 % of the way along the link from each end, as before.
    const [va, vz] = screen.getAllByTestId('link-value-label').map((g) => translate(g));
    expect(va[0]).toBeCloseTo(startA + 0.275 * (startZ - startA), 5);
    expect(vz[0]).toBeCloseTo(startZ - 0.275 * (startZ - startA), 5);
    expect(va[1]).toBeCloseTo(ly, 5);
  });

  // A port label is moved only to a spot where all of its text is clear of
  // every node. With no room on the link it keeps its default distance along
  // it rather than run under another node, where it would lose the end of
  // its name or read as that node's port. (A long name: jsdom measures 1 px
  // per character.) There it lay on its own node, or on the node the link
  // passes under; since #722 it steps off the line, or to the line's other
  // side, just far enough for all of its text to be clear of every node.
  test.each([
    // 60 px apart: clearing LOW's icon would take the label into UP itself.
    {
      name: 'short link, the far node is next',
      positions: { LOW: [300, 160], UP: [300, 100] } as Record<string, [number, number]>,
      expected: [300, 155.5],
    },
    // M sits on the link from A to Z, just past A's icon.
    {
      name: 'link passing under another node',
      positions: { A: [100, 300], M: [140, 300], Z: [400, 300] } as Record<string, [number, number]>,
      expected: [130, 300],
    },
    // Clearing LOW's icon would put the end of the name under UP's
    // rectangle (the WAN demo's CORE-B to INET link): the last characters
    // are the ones that tell ports apart.
    {
      name: 'the far node would cover the end of the name',
      positions: { LOW: [300, 200], UP: [300, 120] } as Record<string, [number, number]>,
      expected: [300, 193],
    },
  ])('$name: a port label is not moved where another node covers it', (c) => {
    const [a, z] = Object.keys(c.positions).filter((n) => n !== 'M');
    const wm = buildMap(c.positions, [[a, z]]);
    wm.links[0].sides.A.portLabel = 'TenGigabitEthernet0/0/0/1';
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(translate(screen.getByText('TenGigabitEthernet0/0/0/1').closest('g'))).toEqual(c.expected);
    const { stroke } = wm.links[0];
    const fs = wm.settings.fontSizing.link;
    const corners = portLabelCorners('TenGigabitEthernet0/0/0/1', fs);
    Object.keys(c.positions).forEach((node) =>
      expect([node, nodeBoxes(node).filter((b) => textHitsBox(corners, b))]).toEqual([node, []])
    );
    // Off the line, and no further than it may go: four text sizes.
    const lifted = Math.abs(num(screen.getByText('TenGigabitEthernet0/0/0/1'), 'y') - 0.3 * fs);
    expect(lifted).toBeGreaterThan(stroke / 2 + fs / 2 + 2);
    expect(lifted).toBeLessThanOrEqual(stroke / 2 + fs / 2 + 2 + 4 * fs);
  });

  // Control: a port label the user moved off the link with portLabelDistance
  // is judged where it is drawn. Its point is still inside the node, but the
  // text is clear, so it keeps its default distance along the link: a quarter
  // of its half, which ends 12 px short of the middle for the arrowhead.
  test.each([
    {
      name: 'A side, link drawn downwards',
      positions: { UP: [300, 100], LOW: [300, 220] } as Record<string, [number, number]>,
      side: 'A' as const,
      distance: 60,
      expected: [300, 112],
    },
    // Drawn right to left, the labels are turned to stay upright and the Z
    // label is mirrored to below the line. Read from above the line, the same
    // label would run into W's icon and be moved.
    {
      name: 'Z side, link drawn right to left',
      positions: { E: [500, 300], W: [300, 300] } as Record<string, [number, number]>,
      side: 'Z' as const,
      distance: 20,
      expected: [322, 300],
    },
  ])('$name: a port label set off the link by portLabelDistance stays where it was put', (c) => {
    const [a, z] = Object.keys(c.positions);
    const wm = buildMap(c.positions, [[a, z]]);
    const fs = wm.settings.fontSizing.link;
    const label = c.side === 'A' ? `${a}>${z}` : 'GigabitEthernet0/1';
    wm.links[0].sides[c.side].portLabel = label;
    wm.links[0].sides[c.side].portLabelDistance = c.distance;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(translate(screen.getByText(label).closest('g'))).toEqual(c.expected);
    expect(nodeBoxes(c.side === 'A' ? a : z).filter((b) => textHitsBox(portLabelCorners(label, fs), b))).toEqual([]);
  });
});

// #618: a polyline link (waypoints, #332) placed its port labels without the
// #476 check, so a label on a link leaving its node upwards, through the
// node's icon, was drawn under it. Found on the IX demo's interconnects from
// NW-BR1, which climb to a bend above the exchange fabric. A label is moved
// along its own straight piece of the path, as a straight link's is along
// the link, and never round a bend.
describe('port labels on a polyline stay clear of their own node (#618)', () => {
  const shapes: Array<{
    name: string;
    positions: Record<string, [number, number]>;
    link: [string, string];
    waypoints: Array<{ x: number; y: number }>;
  }> = [
    {
      name: 'A side leaves upwards',
      positions: { LOW: [300, 300], FAR: [650, 60] },
      link: ['LOW', 'FAR'],
      waypoints: [{ x: 360, y: 60 }],
    },
    // The same path drawn from the far node: the Z label is measured on the
    // reversed path, and its text is turned to stay upright.
    {
      name: 'Z side leaves upwards',
      positions: { FAR: [650, 60], LOW: [300, 300] },
      link: ['FAR', 'LOW'],
      waypoints: [{ x: 360, y: 60 }],
    },
    // Straight up: the text runs along the icon's whole height.
    {
      name: 'straight up to the bend',
      positions: { LOW: [300, 300], FAR: [600, 60] },
      link: ['LOW', 'FAR'],
      waypoints: [{ x: 300, y: 60 }],
    },
    // Two bends: the label's segment is the first one.
    {
      name: 'up, across and down',
      positions: { LOW: [300, 300], FAR: [600, 300] },
      link: ['LOW', 'FAR'],
      waypoints: [
        { x: 320, y: 120 },
        { x: 580, y: 120 },
      ],
    },
  ];

  test.each(shapes)('$name: the port labels are not drawn inside their node', ({ positions, link, waypoints }) => {
    const [a, z] = link;
    const wm = buildMap(positions, [link]);
    wm.links[0].waypoints = waypoints;
    const fs = wm.settings.fontSizing.link;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(nodeBoxes(a).filter((b) => textHitsBox(portLabelCorners(`${a}>${z}`, fs), b))).toEqual([]);
    expect(nodeBoxes(z).filter((b) => textHitsBox(portLabelCorners(`${z}<${a}`, fs), b))).toEqual([]);
  });

  // The IX demo's two parallel interconnects (#557), set apart with Link
  // Offset, the second label moved to the outer side of its line with a
  // negative Port Label Distance: neither label is hidden by NW-BR1, and they
  // don't land on each other.
  test('parallel interconnects leaving upwards, as on the IX demo', () => {
    const wm = buildMap({ BR1: [130, 450], PEER: [750, 250] }, [
      ['BR1', 'PEER'],
      ['BR1', 'PEER'],
    ]);
    const fs = wm.settings.fontSizing.link;
    const names = ['PNI-1', 'PNI-2'];
    wm.links.forEach((l, k) => {
      l.waypoints = [
        { x: 190, y: 222 },
        { x: 660, y: 222 },
      ];
      l.linkOffset = k === 0 ? -13 : 13;
      l.sides.A.portLabel = names[k];
      delete l.sides.Z.portLabel;
    });
    wm.links[1].sides.A.portLabelDistance = -22;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const corners = names.map((n) => portLabelCorners(n, fs));
    corners.forEach((c) => expect(nodeBoxes('BR1').filter((b) => textHitsBox(c, b))).toEqual([]));
    expect(quadsOverlap(corners[0], corners[1])).toBe(false);
  });

  // Control: port labels already clear of their node keep exactly the spot
  // they had before: 30 px along the first and the last segment.
  test('port labels already clear of their node do not move', () => {
    const wm = buildMap({ L: [100, 300], R: [500, 450] }, [['L', 'R', Anchor.Right, Anchor.Left]]);
    wm.links[0].waypoints = [
      { x: 300, y: 300 },
      { x: 300, y: 450 },
    ];
    render(<WeathermapPanel {...panelProps(wm)} />);
    const [lx] = translate(screen.getByText('L', { selector: 'text' }).closest('g'));
    const [rx] = translate(screen.getByText('R', { selector: 'text' }).closest('g'));
    const halfL = (nodeBoxes('L')[0].x2 - nodeBoxes('L')[0].x1) / 2;
    const halfR = (nodeBoxes('R')[0].x2 - nodeBoxes('R')[0].x1) / 2;
    const stroke = wm.links[0].stroke;
    expect(translate(screen.getByText('L>R').closest('g'))).toEqual([lx + halfL - stroke / 2 + 30, 300]);
    expect(translate(screen.getByText('R<L').closest('g'))).toEqual([rx - halfR + stroke / 2 - 30, 450]);
  });

  // A label is only checked on its own straight piece of the path. Here the
  // bend is 30 px above LOW's centre, inside its icon, and the label could
  // only clear the icon past it, somewhere it was never checked: it stays
  // where it was, at the bend and turned along the first piece, as a straight
  // link's label with no room does.
  test('a port label is not moved round a bend to clear its node', () => {
    const wm = buildMap({ LOW: [300, 300], FAR: [600, 270] }, [['LOW', 'FAR']]);
    wm.links[0].waypoints = [{ x: 300, y: 270 }];
    delete wm.links[0].sides.Z.portLabel;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(screen.getByText('LOW>FAR').closest('g')!.getAttribute('transform')).toBe('translate(300,270) rotate(-90)');
  });
});

// Opt-in label collision avoidance (#179) spaces value labels apart along
// their links. It must measure each label from its own node, as it is drawn,
// and keep it clear of that node: moving a label off its node afterwards
// could push it back into a label the solver had just moved away.
describe('label collision avoidance keeps labels apart and off their node (#179, #476)', () => {
  const valueLabelsClear = (wm: Weathermap, links: Array<[string, string]>) => {
    const labels = valueLabelBoxes();
    expect(labels).toHaveLength(links.length * 2);
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        expect([i, j, overlaps(labels[i], labels[j])]).toEqual([i, j, false]);
      }
    }
    links.forEach(([a, z], i) => {
      expect(nodeBoxes(a).filter((b) => overlaps(labels[i], b))).toEqual([]);
      expect(nodeBoxes(z).filter((b) => overlaps(labels[links.length + i], b))).toEqual([]);
    });
  };

  // Three 200 px links drawn on top of each other from a node 120 px wide:
  // the preferred spot (55 px out) is under the node. The solver spaces the A
  // labels apart; with the spots further out taken, the third would fall back
  // towards the node, and must not land on it.
  test('coincident links leaving a wide node', () => {
    const wide = 'W'.repeat(100);
    const links: Array<[string, string]> = [
      [wide, 'R'],
      [wide, 'R'],
      [wide, 'R'],
    ];
    const wm = buildMap({ [wide]: [200, 300], R: [400, 300] }, links);
    wm.settings.link.labelCollision = true;
    render(<WeathermapPanel {...panelProps(wm)} />);
    valueLabelsClear(wm, links);
  });

  // Ten such links: there are not enough spots for every label, and a label
  // the solver cannot place keeps where it started, which must be clear of
  // its node rather than the preferred spot under it.
  test('a label with no free spot still stays off its node', () => {
    const wide = 'W'.repeat(100);
    const links = Array.from({ length: 10 }, (): [string, string] => [wide, 'R']);
    const wm = buildMap({ [wide]: [200, 300], R: [400, 300] }, links);
    wm.settings.link.labelCollision = true;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const labels = valueLabelBoxes();
    expect(labels).toHaveLength(20);
    labels.slice(0, 10).forEach((l) => expect(nodeBoxes(wide).filter((b) => overlaps(l, b))).toEqual([]));
  });

  // A vertical link crossing a horizontal one: both A labels land on the
  // crossing (265, 300), clear of every node. Measured from the wrong end of
  // each link, the solver would look for them at (535, 300) and (265, 390),
  // see no overlap and leave them on top of each other.
  test('labels that overlap near one end of a link are moved apart', () => {
    const links: Array<[string, string]> = [
      ['H1', 'H2'],
      ['V1', 'V2'],
    ];
    const wm = buildMap({ H1: [100, 300], H2: [700, 300], V1: [265, 245], V2: [265, 445] }, links);
    wm.settings.link.labelCollision = true;
    render(<WeathermapPanel {...panelProps(wm)} />);
    valueLabelsClear(wm, links);
  });
});

// #625: a value label on a link with waypoints (#332) was placed without the
// #476 check, so near its node it could be drawn under the node's icon. It
// now moves along the drawn path, round a bend if it has to, only as far as
// it takes to clear its node, and never past the middle of the path, as on a
// straight link. With Label Collision on, the solver starts from that spot
// and never puts the label back over its node.
describe('value labels on a polyline stay clear of their own node (#625)', () => {
  const iconOf = (label: string) => nodeBoxes(label).find((b) => b.x2 - b.x1 === 36 && b.y2 - b.y1 === 36)!;
  // A value label's pill: its text plus 0.75 em each side, 2 em tall.
  const halfWidth = (text: string, fs: number) => (measureText(text, fs).width + fs * 1.5) / 2;
  const bent = (
    positions: Record<string, [number, number]>,
    link: [string, string],
    waypoints: Array<{ x: number; y: number }>,
    extra: Partial<Link> = {}
  ) => {
    const wm = buildMap(positions, [link]);
    Object.assign(wm.links[0], { waypoints }, extra);
    return wm;
  };
  // The value label next to LOW: the A label when the link starts there,
  // otherwise the Z label.
  const lowLabel = (link: [string, string]) => (link[0] === 'LOW' ? 0 : 1);

  // The issue's repro: from LOW's centre the path climbs 70 px, through
  // LOW's icon, then turns right to FAR. Drawn both ways, so the A label and
  // the Z label (measured on the reversed path) each have to clear it.
  const climb = { LOW: [300, 300], FAR: [380, 230] } as Record<string, [number, number]>;
  test.each([
    { side: 'A', link: ['LOW', 'FAR'], labelCollision: false },
    { side: 'A', link: ['LOW', 'FAR'], labelCollision: true },
    { side: 'Z', link: ['FAR', 'LOW'], labelCollision: false },
    { side: 'Z', link: ['FAR', 'LOW'], labelCollision: true },
  ] as Array<{ side: string; link: [string, string]; labelCollision: boolean }>)(
    '$side label, Label Collision $labelCollision: the label clears the icon, moved only that far',
    ({ link, labelCollision }) => {
      const wm = bent(climb, link, [{ x: 300, y: 230 }]);
      wm.settings.link.labelCollision = labelCollision;
      const fs = wm.settings.fontSizing.link;
      render(<WeathermapPanel {...panelProps(wm)} />);
      const i = lowLabel(link);
      expect(nodeBoxes('LOW').filter((b) => overlaps(valueLabelBoxes()[i], b))).toEqual([]);
      // Still on the first piece of the path, its pill 2 px above the icon.
      const [x, y] = translate(screen.getAllByTestId('link-value-label')[i]);
      expect(x).toBe(300);
      expect(y).toBeCloseTo(iconOf('LOW').y1 - fs - 2, 9);
    }
  );

  // The bend is 38 px above LOW's centre, still inside its icon, and the
  // label's spot (27.5 % of 138 px) just before it: the label clears the
  // icon only past the bend, along the second piece.
  test('a label clears its node round a bend', () => {
    const wm = bent({ LOW: [300, 300], FAR: [400, 262] }, ['LOW', 'FAR'], [{ x: 300, y: 262 }]);
    const fs = wm.settings.fontSizing.link;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(nodeBoxes('LOW').filter((b) => overlaps(valueLabelBoxes()[0], b))).toEqual([]);
    const label = screen.getAllByTestId('link-value-label')[0];
    const [x, y] = translate(label);
    expect(y).toBeCloseTo(262, 9);
    expect(x).toBeCloseTo(iconOf('LOW').x2 + halfWidth(label.textContent!, fs) + 2, 9);
  });

  // Rounded corners (#336) turn the bend into many short pieces: the label
  // goes on round them until it is clear, and stays on the drawn line.
  test('a label clears its node on a rounded bend', () => {
    const wm = bent(climb, ['LOW', 'FAR'], [{ x: 300, y: 230 }], { cornerRadius: 30 });
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(nodeBoxes('LOW').filter((b) => overlaps(valueLabelBoxes()[0], b))).toEqual([]);
    const [x, y] = translate(screen.getAllByTestId('link-value-label')[0]);
    const line = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    const pts = line
      .getAttribute('points')!
      .trim()
      .split(/\s+/)
      .map((p) => p.split(',').map(Number));
    const onLine = pts.slice(1).some(([x2, y2], k) => {
      const [x1, y1] = pts[k];
      const cross = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
      const within = (x - x1) * (x - x2) <= 1e-9 && (y - y1) * (y - y2) <= 1e-9;
      return within && Math.abs(cross) < 1e-6 * Math.hypot(x2 - x1, y2 - y1);
    });
    expect([x, y, onLine]).toEqual([x, y, true]);
    // Past the straight piece: the arc starts 30 px before the bend.
    expect(y).toBeLessThan(260);
  });

  // As on a straight link, a label never passes the middle of the path: with
  // FAR this close it stops at the middle rather than run into FAR's half of
  // the link. The middle is under LOW's icon, so since #722 it steps
  // sideways there, off the line, to where it is clear of both nodes.
  test('a label with no room before the middle stops at the middle', () => {
    const wm = bent({ LOW: [300, 300], FAR: [330, 262] }, ['LOW', 'FAR'], [{ x: 300, y: 262 }]);
    render(<WeathermapPanel {...panelProps(wm)} />);
    const [x, y] = translate(screen.getAllByTestId('link-value-label')[0]);
    // 38 px up and 30 px across: the middle is 34 px up.
    expect(y).toBeCloseTo(266, 9);
    expect(x).not.toBe(300);
    valueLabelBoxes().forEach((label, k) =>
      ['LOW', 'FAR'].forEach((node) =>
        expect([k, node, nodeBoxes(node).filter((b) => overlaps(label, b))]).toEqual([k, node, []])
      )
    );
  });

  // A waypoint on the line makes the link a polyline without changing where
  // it is drawn, so every value label must be drawn where the straight link
  // draws it: the #476 shapes, and labels the collision solver spaces apart.
  const withMidpoints = (wm: Weathermap) => {
    for (const l of wm.links) {
      const [a, z] = l.nodes.map((n) => wm.nodes.find((m) => m.id === n.id)!.position);
      l.waypoints = [{ x: (a[0] + z[0]) / 2 + 0.25 * (z[0] - a[0]), y: (a[1] + z[1]) / 2 + 0.25 * (z[1] - a[1]) }];
    }
    return wm;
  };
  const drawnSpots = () => screen.getAllByTestId('link-value-label').map((g) => translate(g));
  const wide = 'W'.repeat(100);
  test.each([
    ...shapes.map((s) => ({ ...s, labelCollision: false })),
    {
      name: 'three coincident links leaving a wide node',
      positions: { [wide]: [200, 300], R: [400, 300] } as Record<string, [number, number]>,
      links: Array.from({ length: 3 }, (): [string, string] => [wide, 'R']),
      labelCollision: true,
    },
    {
      name: 'ten coincident links leaving a wide node',
      positions: { [wide]: [200, 300], R: [400, 300] } as Record<string, [number, number]>,
      links: Array.from({ length: 10 }, (): [string, string] => [wide, 'R']),
      labelCollision: true,
    },
    // The same drawn the other way: the Z labels are the ones by the node.
    {
      name: 'three coincident links into a wide node',
      positions: { R: [400, 300], [wide]: [200, 300] } as Record<string, [number, number]>,
      links: Array.from({ length: 3 }, (): [string, string] => ['R', wide]),
      labelCollision: true,
    },
    {
      name: 'ten coincident links into a wide node',
      positions: { R: [400, 300], [wide]: [200, 300] } as Record<string, [number, number]>,
      links: Array.from({ length: 10 }, (): [string, string] => ['R', wide]),
      labelCollision: true,
    },
  ])('$name: a waypoint on the line leaves every value label where it was', ({ positions, links, labelCollision }) => {
    // The crowded cases are drawn without port labels. A polyline's port
    // labels are placed by other code than a straight link's, and not always
    // at the same spot (here: under the wide node); since #722 a value label
    // only moves where no port label is the worse for it, so the two maps
    // would differ in their value labels for their port labels' sake.
    const withoutPorts = (wm: Weathermap) => {
      if (labelCollision) {
        wm.links.forEach((l) => {
          delete l.sides.A.portLabel;
          delete l.sides.Z.portLabel;
        });
      }
      return wm;
    };
    const straight = withoutPorts(buildMap(positions, links));
    straight.settings.link.labelCollision = labelCollision;
    const { unmount } = render(<WeathermapPanel {...panelProps(straight)} />);
    const want = drawnSpots();
    unmount();
    const polyline = withoutPorts(withMidpoints(buildMap(positions, links)));
    polyline.settings.link.labelCollision = labelCollision;
    render(<WeathermapPanel {...panelProps(polyline)} />);
    const got = drawnSpots();
    expect(got).toHaveLength(want.length);
    got.forEach(([x, y], k) => {
      expect([k, x]).toEqual([k, expect.closeTo(want[k][0], 6)]);
      expect([k, y]).toEqual([k, expect.closeTo(want[k][1], 6)]);
    });
  });

  // Control: a label already clear of its node is drawn exactly where it was,
  // at its percent of the path: 27.5 % from each end.
  test('labels already clear of their node do not move', () => {
    const wm = bent(
      { L: [100, 300], R: [500, 450] },
      ['L', 'R'],
      [
        { x: 300, y: 300 },
        { x: 300, y: 450 },
      ]
    );
    wm.links[0].sides.A.anchor = Anchor.Right;
    wm.links[0].sides.Z.anchor = Anchor.Left;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const [lx] = translate(screen.getByText('L', { selector: 'text' }).closest('g'));
    const [rx] = translate(screen.getByText('R', { selector: 'text' }).closest('g'));
    const halfL = (nodeBoxes('L')[0].x2 - nodeBoxes('L')[0].x1) / 2;
    const halfR = (nodeBoxes('R')[0].x2 - nodeBoxes('R')[0].x1) / 2;
    const stroke = wm.links[0].stroke;
    const path = [
      { x: lx + halfL - stroke / 2, y: 300 },
      { x: 300, y: 300 },
      { x: 300, y: 450 },
      { x: rx - halfR + stroke / 2, y: 450 },
    ];
    const [a, z] = screen.getAllByTestId('link-value-label');
    const at = (p: { x: number; y: number }) => `translate(${p.x},${p.y})`;
    expect(a.getAttribute('transform')).toBe(at(pointAtPathPercent(path, 0.275)));
    expect(z.getAttribute('transform')).toBe(at(pointAtPathPercent(path, 1 - 0.275)));
  });
});

// While a node is dragged with the grid on, it is drawn snapped to the grid,
// and so are its links. Its labels must clear it where it is drawn.
describe('labels clear a node dragged on the grid (#476)', () => {
  let getSearchSpy: jest.SpyInstance | undefined;
  afterEach(() => getSearchSpy?.mockRestore());

  test('port and value labels clear the snapped node', () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    const wm = buildMap({ UP: [300, 100], LOW: [300, 230] }, [['UP', 'LOW']]);
    wm.settings.panel.grid = { enabled: true, size: 40, guidesEnabled: false };
    const fs = wm.settings.fontSizing.link;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const low = screen.getByText('LOW', { selector: 'text' }).closest('g')!;
    fireEvent.mouseDown(low, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: 1, clientY: 1 });
    // Snapped to (320, 240), away from where it is held (about 301, 231).
    expect(translate(screen.getByText('LOW', { selector: 'text' }).closest('g'))).toEqual([320, 240]);
    expect(nodeBoxes('LOW').filter((b) => textHitsBox(portLabelCorners('LOW<UP', fs), b))).toEqual([]);
    expect(nodeBoxes('LOW').filter((b) => overlaps(valueLabelBoxes()[1], b))).toEqual([]);
    fireEvent.mouseUp(document);
  });
});

// #480: a port label is drawn beside its link and a value label on it, each
// placed without knowing where the other is. With the WAN demo's settings
// (link font 8 px, stroke 6) the port label's glyphs reached 1.6 px into the
// value label's pill wherever the two met along the link. Port labels are
// long here (jsdom measures 1 px per character) so they reach the pill.
describe('port labels stay clear of value labels (#480)', () => {
  const withDemoSizes = (wm: Weathermap, stroke = 6): Weathermap => {
    wm.settings.fontSizing.link = 8;
    wm.links.forEach((l) => (l.stroke = stroke));
    return wm;
  };
  const longName = (name: string) => `${name}${'-'.repeat(60)}`;
  // The pill as seen: its rectangle plus half of its 2 px border.
  const pills = () => valueLabelBoxes().map((b) => ({ x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 }));
  const portLabelsCovering = (names: string[], fs: number) =>
    names.flatMap((n) =>
      pills()
        .filter((p) => textHitsBox(portLabelCorners(n, fs), p))
        .map(() => n)
    );

  const cases: Array<{
    name: string;
    positions: Record<string, [number, number]>;
    anchors?: [Anchor, Anchor];
    stroke?: number;
    distance?: number;
  }> = [
    { name: 'left to right', positions: { L: [100, 300], R: [400, 300] }, anchors: [Anchor.Right, Anchor.Left] },
    // Turned to stay upright: the Z label is mirrored to below the line.
    { name: 'right to left', positions: { R: [400, 300], L: [100, 300] }, anchors: [Anchor.Left, Anchor.Right] },
    { name: 'diagonal', positions: { UP: [100, 100], LOW: [380, 330] } },
    { name: 'vertical', positions: { UP: [300, 80], LOW: [300, 420] } },
    // A thin line brings the label even closer to the pill.
    {
      name: 'thin line',
      positions: { L: [100, 300], R: [400, 300] },
      anchors: [Anchor.Right, Anchor.Left],
      stroke: 2,
    },
    // Moved onto the line with a negative portLabelDistance.
    {
      name: 'label set across the line',
      positions: { L: [100, 300], R: [400, 300] },
      anchors: [Anchor.Right, Anchor.Left],
      distance: -10,
    },
  ];

  test.each(cases)('$name: no port label covers a value label', (c) => {
    const [a, z] = Object.keys(c.positions);
    const wm = withDemoSizes(buildMap(c.positions, [[a, z, ...(c.anchors ?? [])]]), c.stroke);
    const names = [longName(`${a}>${z}`), longName(`${z}<${a}`)];
    wm.links[0].sides.A.portLabel = names[0];
    wm.links[0].sides.Z.portLabel = names[1];
    if (c.distance !== undefined) {
      wm.links[0].sides.A.portLabelDistance = c.distance;
      wm.links[0].sides.Z.portLabelDistance = c.distance;
    }
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(pills()).toHaveLength(2);
    expect(portLabelsCovering(names, 8)).toEqual([]);
    // Still clear of both nodes.
    for (const [n, node] of [
      [names[0], a],
      [names[1], z],
    ]) {
      expect(nodeBoxes(node).filter((b) => textHitsBox(portLabelCorners(n, 8), b))).toEqual([]);
    }
  });

  // The first move is the smallest: the label keeps its point on the link
  // (which keeps it clear of its node) and only its baseline moves, further
  // from the line on the side it was drawn. The reference is the same map with
  // the value labels at the middle of the link, out of the port labels' way.
  test('a port label is lifted away from the line, keeping its point', () => {
    const draw = (labelOffset?: number) => {
      const wm = withDemoSizes(buildMap({ L: [100, 300], R: [400, 300] }, [['L', 'R', Anchor.Right, Anchor.Left]]));
      wm.links[0].sides.A.portLabel = longName('L>R');
      wm.links[0].sides.Z.portLabel = longName('R<L');
      if (labelOffset !== undefined) {
        wm.links[0].sides.A.labelOffset = labelOffset;
        wm.links[0].sides.Z.labelOffset = labelOffset;
      }
      const { unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      const drawn = [longName('L>R'), longName('R<L')].map((n) => ({
        at: translate(screen.getByText(n).closest('g')),
        y: num(screen.getByText(n), 'y'),
      }));
      expect(portLabelsCovering([longName('L>R'), longName('R<L')], 8)).toEqual([]);
      unmount();
      return drawn;
    };
    const apart = draw(100);
    const lifted = draw();
    lifted.forEach((l, i) => {
      expect(apart[i].y).toBe(-(3 + 4 + 2));
      expect(l.at).toEqual(apart[i].at);
      expect(l.y).toBeLessThan(apart[i].y);
    });
  });

  // Control: a port label that does not reach the value label keeps its
  // default baseline, (stroke / 2 + font / 2 + 2) px from the line.
  test('a port label clear of the value label does not move', () => {
    const wm = withDemoSizes(buildMap({ L: [100, 300], R: [600, 300] }, [['L', 'R', Anchor.Right, Anchor.Left]]));
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(num(screen.getByText('L>R'), 'y')).toBe(-(3 + 4 + 2));
    expect(num(screen.getByText('R<L'), 'y')).toBe(-(3 + 4 + 2));
    expect(portLabelsCovering(['L>R', 'R<L'], 8)).toEqual([]);
  });

  // Lifting the label off the pill would put it under the node M, whose box
  // ends 1.6 px above the label. It goes to the other side of the line
  // instead, keeping its point on the link. With a node N below as well
  // (its icon starts just under the pill), neither lift is free and it slides
  // along the link past the pill, keeping its baseline.
  test.each([
    {
      name: 'a node above: the label goes below the line',
      positions: { L: [100, 300], R: [400, 300], M: [175, 274] } as Record<string, [number, number]>,
      below: true,
    },
    {
      name: 'nodes above and below: the label slides along the link',
      positions: { L: [100, 300], R: [400, 300], M: [175, 274], N: [175, 356] } as Record<string, [number, number]>,
      below: false,
    },
  ])('$name', (c) => {
    const wm = withDemoSizes(buildMap(c.positions, [['L', 'R', Anchor.Right, Anchor.Left]]));
    const name = longName('L>R');
    wm.links[0].sides.A.portLabel = name;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const corners = portLabelCorners(name, 8);
    for (const n of Object.keys(c.positions)) {
      expect([n, nodeBoxes(n).filter((b) => textHitsBox(corners, b))]).toEqual([n, []]);
    }
    expect(portLabelsCovering([name], 8)).toEqual([]);
    const [x, y] = translate(screen.getByText(name).closest('g'));
    expect(y).toBe(300);
    if (c.below) {
      expect(num(screen.getByText(name), 'y')).toBeGreaterThan(0);
    } else {
      expect(num(screen.getByText(name), 'y')).toBe(-(3 + 4 + 2));
      expect(x).toBeGreaterThan(194 + 32);
    }
  });

  // Two links side by side, 11 px apart, their port labels moved 25 % along
  // so both are clear of L's icon: lifting the lower link's label off both
  // pills would put it exactly where the upper link's label was lifted to
  // (the WAN demo's Eth-Trunk1 / Eth-Trunk2). Labels that move avoid every
  // other label where it is drawn.
  test('port labels of parallel links do not land on each other', () => {
    const wm = withDemoSizes(
      buildMap({ L: [100, 300], R: [400, 300] }, [
        ['L', 'R', Anchor.Right, Anchor.Left],
        ['L', 'R', Anchor.Right, Anchor.Left],
      ])
    );
    const names = [longName('trunk-1'), longName('trunk-2')];
    wm.links[0].sides.A.portLabel = names[0];
    wm.links[1].sides.A.portLabel = names[1];
    wm.links.forEach((l) => (l.sides.A.portLabelOffset = 25));
    wm.links.forEach((l) => delete l.sides.Z.portLabel);
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(pills()).toHaveLength(4);
    expect(portLabelsCovering(names, 8)).toEqual([]);
    expect(quadsOverlap(portLabelCorners(names[0], 8), portLabelCorners(names[1], 8))).toBe(false);
  });

  // Nodes above and below block both lifts, so the only move left is the
  // slide. It must keep the whole label on its link: here, on a short link to
  // a node with no icon, clearing both pills would take it past R, off the
  // drawn line. With nowhere to go it stays where it was.
  test('a port label never slides past the far end of its link', () => {
    const wm = withDemoSizes(
      buildMap({ L: [100, 300], R: [200, 300], M: [175, 274], N: [175, 356] }, [['L', 'R', Anchor.Right, Anchor.Left]])
    );
    wm.nodes.find((n) => n.label === 'R')!.nodeIcon = generateBasicNode('R', [200, 300], theme).nodeIcon;
    const name = longName('L>R');
    wm.links[0].sides.A.portLabel = name;
    delete wm.links[0].sides.Z.portLabel;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const end = Math.min(...nodeBoxes('R', 1).map((b) => b.x1)); // the link meets R's left side
    expect(Math.max(...portLabelCorners(name, 8).map((c) => c.x))).toBeLessThanOrEqual(end);
  });

  // The same on a polyline: a slide is along the label's own segment, so it
  // must not carry the label round the bend at (180, 300), off the line. The
  // value label is moved toward L to sit under the port label.
  test('a port label never slides round a polyline bend', () => {
    const wm = withDemoSizes(
      buildMap({ L: [100, 300], R: [180, 520], M: [175, 274], N: [175, 356] }, [['L', 'R', Anchor.Right, Anchor.Top]])
    );
    wm.links[0].waypoints = [{ x: 180, y: 300 }];
    wm.links[0].sides.A.labelOffset = 20;
    const name = longName('L>R');
    wm.links[0].sides.A.portLabel = name;
    delete wm.links[0].sides.Z.portLabel;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(Math.max(...portLabelCorners(name, 8).map((c) => c.x))).toBeLessThanOrEqual(180);
  });

  // A bend 24 px past the label leaves it almost no room to slide, but a
  // lift still goes up to 4 em: everything a lift could reach must still be
  // avoided. The label is set across the line, so it must lift well clear of
  // the pill, which would put it on M. It goes below the line instead.
  test('a port label with no room to slide still avoids a node within lifting reach', () => {
    const wm = withDemoSizes(
      buildMap({ L: [100, 300], R: [152, 450], M: [128, 280] }, [['L', 'R', Anchor.Right, Anchor.Top]])
    );
    wm.links[0].waypoints = [{ x: 152, y: 300 }];
    wm.links[0].sides.A.portLabel = 'Gi0/1';
    wm.links[0].sides.A.portLabelDistance = -10;
    wm.links[0].sides.A.labelOffset = 10;
    delete wm.links[0].sides.Z.portLabel;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const corners = portLabelCorners('Gi0/1', 8);
    expect(nodeBoxes('M').filter((b) => textHitsBox(corners, b))).toEqual([]);
    expect(portLabelsCovering(['Gi0/1'], 8)).toEqual([]);
  });

  // Labels are placed in link order, each avoiding the others. Here the
  // second B to C link's label at B finds every move blocked by where the
  // B to A link's label starts; that label then moves off its own pill,
  // freeing the way. A label left on a pill is tried again once the others
  // have moved. (Found by comparing one and several passes on random maps.)
  test('a port label is tried again after the labels in its way have moved', () => {
    const wm = withDemoSizes(
      buildMap({ A: [123, 180], B: [136, 107], C: [238, 210], D: [311, 171] }, [
        ['B', 'C'],
        ['B', 'A'],
        ['B', 'C'],
      ])
    );
    const names: string[] = [];
    wm.links.forEach((l, k) => {
      l.sides.A.portLabel = `a${k}${'-'.repeat(30)}`;
      l.sides.Z.portLabel = `z${k}${'-'.repeat(30)}`;
      names.push(l.sides.A.portLabel, l.sides.Z.portLabel);
    });
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(pills()).toHaveLength(6);
    expect(portLabelsCovering(names, 8)).toEqual([]);
  });
});

// Real-font widths (see realFontWidths). On a steep link a horizontal pill is wide across the line, so
// the port label must be lifted further than on a flat one (the WAN demo's
// CORE-A to EDGE-1 link, 180 px long: no room to slide past both pills).
// Font 9 px keeps these widths out of the text cache the other tests fill.
describe('port labels clear a wide value label on a steep link (#480)', () => {
  beforeEach(() => (realFontWidths = true));
  afterEach(() => (realFontWidths = false));

  test('the port label is lifted clear of the pill', () => {
    const wm = buildMap({ CA: [300, 170], E1: [220, 350] }, [['CA', 'E1', Anchor.Bottom, Anchor.Top]]);
    wm.settings.fontSizing.link = 9;
    wm.links[0].stroke = 6;
    const name = 'HundredGigE0/0/1';
    wm.links[0].sides.A.portLabel = name;
    delete wm.links[0].sides.Z.portLabel;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const corners = portLabelCorners(name, 9);
    const drawn = valueLabelBoxes().map((b) => ({ x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 }));
    expect(drawn).toHaveLength(2);
    expect(drawn[0].x2 - drawn[0].x1).toBeGreaterThan(50); // the guard: a wide pill
    expect(drawn.filter((b) => textHitsBox(corners, b))).toEqual([]);
    for (const n of ['CA', 'E1']) {
      expect([n, nodeBoxes(n).filter((b) => textHitsBox(corners, b))]).toEqual([n, []]);
    }
  });
});

describe('down-link ✕ markers stay clear of value labels', () => {
  // A down link with animation on gets static ✕ badges at a quarter, half
  // and three quarters of its length. Value labels sit half way along each
  // half by default: at a quarter and three quarters, under two of the
  // badges, so the DOWN pills read "D✕WN" (WAN, BGP and FTTx demos).

  // Every link is down: its status query's latest value is 0.
  const downProps = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true };
    wm.links.forEach((l) => (l.statusQuery = 'link status'));
    const props = panelProps(wm);
    (props.data as { series: unknown[] }).series = [
      toDataFrame({
        refId: 'S',
        fields: [
          { name: 'Time', values: [1000, 2000] },
          { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
        ],
      }),
    ];
    return props;
  };

  // Each badge as drawn: its disc, ring included.
  const markerBoxes = (): Box[] =>
    screen.getAllByTestId('link-down-marker').map((g) => {
      const c = g.querySelector('circle')!;
      const r = num(c, 'r') + num(c, 'stroke-width') / 2;
      return { x1: num(c, 'cx') - r, y1: num(c, 'cy') - r, x2: num(c, 'cx') + r, y2: num(c, 'cy') + r };
    });

  const cases: Array<{ name: string; positions: Record<string, [number, number]>; links: Array<[string, string]> }> = [
    { name: 'long horizontal link', positions: { L: [100, 300], R: [600, 300] }, links: [['L', 'R']] },
    { name: 'diagonal link', positions: { UP: [200, 100], LOW: [420, 330] }, links: [['UP', 'LOW']] },
    { name: 'short vertical link', positions: { UP: [300, 100], LOW: [300, 260] }, links: [['UP', 'LOW']] },
    {
      name: 'two parallel links',
      positions: { L: [100, 300], R: [520, 300] },
      links: [
        ['L', 'R'],
        ['L', 'R'],
      ],
    },
  ];

  test.each(cases)('$name: no ✕ covers a value label', ({ positions, links }) => {
    render(<WeathermapPanel {...downProps(buildMap(positions, links))} />);
    // Guards against a vacuous pass: every link is down, so each shows two
    // DOWN pills and keeps at least its middle badge.
    expect(screen.getAllByText('DOWN')).toHaveLength(links.length * 2);
    // Each link draws its badges in its own group: every link keeps at least
    // one, so one link's badges can't make up for another losing all of its.
    const perLink = new Map<Element, number>();
    screen.getAllByTestId('link-down-marker').forEach((g) => {
      perLink.set(g.parentElement!, (perLink.get(g.parentElement!) ?? 0) + 1);
    });
    expect(perLink.size).toBe(links.length);
    expect([...perLink.values()].every((n) => n >= 1)).toBe(true);
    const markers = markerBoxes();
    const pills = valueLabelBoxes();
    expect(pills).toHaveLength(links.length * 2);
    expect(markers.filter((m) => pills.some((p) => overlaps(m, p)))).toEqual([]);
  });

  // Each link's badges, in drawing order: a link draws its badges in its own
  // group, so the badges are grouped by their parent element.
  const badgesPerLink = (): Box[][] => {
    const perLink = new Map<Element, Box[]>();
    screen.getAllByTestId('link-down-marker').forEach((g) => {
      const c = g.querySelector('circle')!;
      const r = num(c, 'r') + num(c, 'stroke-width') / 2;
      const box = { x1: num(c, 'cx') - r, y1: num(c, 'cy') - r, x2: num(c, 'cx') + r, y2: num(c, 'cy') + r };
      perLink.set(g.parentElement!, [...(perLink.get(g.parentElement!) ?? []), box]);
    });
    return [...perLink.values()];
  };

  // Parallel links between the same two nodes are drawn only a little apart,
  // so badges at the same spot on each link touch: the WAN demo's
  // CORE-A ↔ CORE-B pair showed its ✕s fused in pairs. Each link's badges
  // step along their own third to clear the badges already drawn, and no
  // link gives up a badge to do so. (500 px apart: the links' value labels
  // are drawn side by side since #722, not on top of each other, and three
  // links' worth leave room for nine badges only on a link this long.)
  test.each([2, 3])('%i parallel down links: no ✕ overlaps another link’s ✕', (count) => {
    const links = Array.from({ length: count }, (): [string, string] => ['L', 'R']);
    render(<WeathermapPanel {...downProps(buildMap({ L: [100, 300], R: [600, 300] }, links))} />);
    const groups = badgesPerLink();
    // Guard: every link is down and draws its own badges, all three of them.
    expect(groups).toHaveLength(count);
    expect(groups.map((g) => g.length)).toEqual(Array(count).fill(3));
    const clashes = groups.flatMap((mine, i) =>
      groups.slice(i + 1).flatMap((theirs) => mine.filter((m) => theirs.some((t) => overlaps(m, t))))
    );
    expect(clashes).toEqual([]);
  });

  // Avoiding another link's badges must never cost a badge. On a short
  // parallel pair there is no spot in a third clear of the first link's
  // badges; the second link then places its badges as if the first link's
  // were not there (clear of labels and nodes only), as it did before
  // parallel links avoided each other, instead of dropping its outer badges.
  // (200 px apart. Any closer and the four value labels, drawn side by side
  // since #722, fill the outer thirds: a third with no spot clear of the
  // labels has no badge, as on any link, and each link keeps its middle one.)
  test('short parallel down links each keep all three badges', () => {
    const links: Array<[string, string]> = [
      ['L', 'R'],
      ['L', 'R'],
    ];
    render(<WeathermapPanel {...downProps(buildMap({ L: [100, 300], R: [300, 300] }, links))} />);
    const groups = badgesPerLink();
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.length)).toEqual([3, 3]);
    // Guard: this is the case with no spot clear of the other link's badges.
    const clashes = groups[1].filter((m) => groups[0].some((t) => overlaps(m, t)));
    expect(clashes.length).toBeGreaterThan(0);
  });

  // Control: badges only step aside for another link's badges that are
  // actually near. Two down links far apart, with value labels hidden, keep
  // exactly their quarter, half and three-quarter spots.
  test('well-separated down links keep their spots', () => {
    const wm = buildMap({ L1: [100, 150], R1: [600, 150], L2: [100, 450], R2: [600, 450] }, [
      ['L1', 'R1', Anchor.Right, Anchor.Left],
      ['L2', 'R2', Anchor.Right, Anchor.Left],
    ]);
    wm.settings.layers = { valueLabels: false };
    render(<WeathermapPanel {...downProps(wm)} />);
    expect(screen.queryAllByTestId('link-value-label')).toHaveLength(0);
    const groups = badgesPerLink();
    expect(groups).toHaveLength(2);
    groups.forEach((boxes, i) => {
      const [a, z] = [`L${i + 1}`, `R${i + 1}`];
      const [lx] = translate(screen.getByText(a, { selector: 'text' }).closest('g'));
      const [rx] = translate(screen.getByText(z, { selector: 'text' }).closest('g'));
      const halfL = (nodeBoxes(a)[0].x2 - nodeBoxes(a)[0].x1) / 2;
      const halfR = (nodeBoxes(z)[0].x2 - nodeBoxes(z)[0].x1) / 2;
      const stroke = wm.links[i].stroke;
      const startA = lx + halfL - stroke / 2;
      const startZ = rx - halfR + stroke / 2;
      const xs = boxes.map((b) => (b.x1 + b.x2) / 2);
      expect(xs).toHaveLength(3);
      [0.25, 0.5, 0.75].forEach((t, k) => expect(xs[k]).toBeCloseTo(startA + (startZ - startA) * t, 5));
    });
  });

  test('a ✕ never lands on a node', () => {
    render(<WeathermapPanel {...downProps(buildMap({ UP: [300, 100], LOW: [300, 260] }, [['UP', 'LOW']]))} />);
    const nodes = [...nodeBoxes('UP'), ...nodeBoxes('LOW')];
    expect(markerBoxes().filter((m) => nodes.some((b) => overlaps(m, b)))).toEqual([]);
  });

  // The middle badge always stays: with the whole middle third under a wide
  // node, the outer badges still find room, and the middle one is drawn at
  // the midpoint anyway rather than dropped.
  test('a blocked middle third still keeps the middle badge', () => {
    const wm = buildMap({ L: [100, 300], R: [600, 300], MID: [350, 300] }, [['L', 'R', Anchor.Right, Anchor.Left]]);
    wm.settings.layers = { valueLabels: false };
    wm.nodes.find((n) => n.label === 'MID')!.padding = { horizontal: 110, vertical: 10 };
    render(<WeathermapPanel {...downProps(wm)} />);
    const [lx] = translate(screen.getByText('L', { selector: 'text' }).closest('g'));
    const [rx] = translate(screen.getByText('R', { selector: 'text' }).closest('g'));
    const halfL = (nodeBoxes('L')[0].x2 - nodeBoxes('L')[0].x1) / 2;
    const halfR = (nodeBoxes('R')[0].x2 - nodeBoxes('R')[0].x1) / 2;
    const stroke = wm.links[0].stroke;
    const startA = lx + halfL - stroke / 2;
    const startZ = rx - halfR + stroke / 2;
    // Guard: the wide node really covers the whole middle third.
    const mid = nodeBoxes('MID');
    const third = (startZ - startA) / 3;
    expect(Math.min(...mid.map((b) => b.x1))).toBeLessThan(startA + third);
    expect(Math.max(...mid.map((b) => b.x2))).toBeGreaterThan(startZ - third);
    const xs = markerBoxes().map((b) => (b.x1 + b.x2) / 2);
    expect(xs.some((x) => Math.abs(x - (startA + startZ) / 2) < 1e-6)).toBe(true);
  });

  // Control: with value labels hidden nothing is in the way, so the badges
  // keep exactly their quarter, half and three-quarter spots.
  test('badges with nothing in the way keep their spots', () => {
    const wm = buildMap({ L: [100, 300], R: [600, 300] }, [['L', 'R', Anchor.Right, Anchor.Left]]);
    wm.settings.layers = { valueLabels: false };
    render(<WeathermapPanel {...downProps(wm)} />);
    expect(screen.queryAllByTestId('link-value-label')).toHaveLength(0);
    const xs = markerBoxes().map((b) => (b.x1 + b.x2) / 2);
    expect(xs).toHaveLength(3);
    const [lx] = translate(screen.getByText('L', { selector: 'text' }).closest('g'));
    const [rx] = translate(screen.getByText('R', { selector: 'text' }).closest('g'));
    const halfL = (nodeBoxes('L')[0].x2 - nodeBoxes('L')[0].x1) / 2;
    const halfR = (nodeBoxes('R')[0].x2 - nodeBoxes('R')[0].x1) / 2;
    const stroke = wm.links[0].stroke;
    const startA = lx + halfL - stroke / 2;
    const startZ = rx - halfR + stroke / 2;
    [0.25, 0.5, 0.75].forEach((t, i) => expect(xs[i]).toBeCloseTo(startA + (startZ - startA) * t, 5));
  });
});

// Minimum Label Size (#545) draws labels in a larger font, in map units,
// when the map is drawn small, where they have room, and node boxes and
// pills grow with them: here a 600 x 600 map in a 480 x 480 panel (scale
// 0.8), minimum 9 px, so node labels may grow from 10 and link labels from 7
// (8 in the #480 cases) up to 11.25. Every rule above must still hold for the
// labels as drawn, at the size each is drawn in.
describe('the placement rules hold with Minimum Label Size raising the labels (#545)', () => {
  const SIZE = 480;
  const FLOOR = 11.25;
  const raised = (wm: Weathermap): Weathermap => {
    wm.settings.fontSizing.minOnScreen = 9;
    return wm;
  };
  // The font a label is drawn in, read from the DOM.
  const fontOf = (text: string) => parseFloat(screen.getByText(text).getAttribute('font-size') ?? 'NaN');
  const valueFonts = () =>
    screen
      .getAllByTestId('link-value-label')
      .map((g) => parseFloat(g.querySelector('text')!.getAttribute('font-size')!));

  // The widths utils remembers are emptied first (it empties them itself at
  // 500 texts): the real-font tests above leave "n/a" 40 wide at 9 px, a
  // size the labels are measured at here as they grow, and the sizes pinned
  // below are then the same run alone or after those tests.
  beforeEach(() => {
    for (let k = 0; k <= 500; k++) {
      measureText(`not a label ${k}`, 1);
    }
  });

  // The sizes the port labels of each shape are drawn in, a link a row, the
  // A end then the Z end. A port label is drawn no larger than the pill at
  // its end (#722): on the short links the pill by the lower node is between
  // that node's icon and the arrowheads and has no room, so that end stays
  // at 7 and the other grows to 1.25 times it; on the hub most reach the
  // floor.
  const PORT_FONTS: Record<string, number[][]> = {
    'vertical, short': [[8.75, 7]],
    'vertical, short, A below': [[7, 8.75]],
    'diagonal, short': [[8.75, 7]],
    'hub with five links': [
      [FLOOR, FLOOR],
      [9.5, FLOOR],
      [FLOOR, 10.75],
      [FLOOR, FLOOR],
      [FLOOR, FLOOR],
    ],
  };

  test.each(shapes)('$name: port labels are not drawn inside their node (#476)', ({ name, positions, links }) => {
    render(<WeathermapPanel {...panelProps(raised(buildMap(positions, links)), SIZE, SIZE)} />);
    const fonts: number[][] = [];
    for (const [a, z] of links) {
      const [fa, fz] = [fontOf(`${a}>${z}`), fontOf(`${z}<${a}`)];
      fonts.push([fa, fz]);
      expect(nodeBoxes(a).filter((b) => textHitsBox(portLabelCorners(`${a}>${z}`, fa), b))).toEqual([]);
      expect(nodeBoxes(z).filter((b) => textHitsBox(portLabelCorners(`${z}<${a}`, fz), b))).toEqual([]);
    }
    // The guard: the minimum applies, and the port labels themselves grew.
    expect(fonts).toEqual(PORT_FONTS[name]);
  });

  test.each(shapes)('$name: value labels are not drawn inside their node (#476)', ({ name, positions, links }) => {
    render(<WeathermapPanel {...panelProps(raised(buildMap(positions, links)), SIZE, SIZE)} />);
    const labels = valueLabelBoxes();
    expect(labels).toHaveLength(links.length * 2);
    // A pill is two fonts high, at the font it is drawn in.
    const fonts = valueFonts();
    labels.forEach((l, i) => expect(l.y2 - l.y1).toBe(2 * fonts[i]));
    // The guard: the minimum applies. On the hub the pills grew (as far as
    // there is room, up to the floor). On the short links the pill at the
    // lower node is between that node's icon and the arrowheads, with no
    // room to grow clear of them (#722), and is drawn at its own size; the
    // one at the upper node grows, to 1.25 times that and no more, so the
    // two still read as one size. The upper node's box grew too, and the
    // pills are not in it.
    const grown = Math.max(...Object.keys(positions).map(fontOf), ...fonts);
    expect(grown).toBe(FLOOR);
    if (name.includes('short')) {
      expect([...fonts].sort((a, b) => a - b)).toEqual([7, 8.75]);
      expect(fonts.indexOf(8.75)).toBe(links[0].indexOf('UP'));
    } else {
      expect(Math.max(...fonts)).toBeGreaterThan(7);
    }
    expect(Math.max(...fonts)).toBeLessThanOrEqual(FLOOR);
    links.forEach(([a, z], i) => {
      expect(nodeBoxes(a).filter((b) => overlaps(labels[i], b))).toEqual([]);
      expect(nodeBoxes(z).filter((b) => overlaps(labels[links.length + i], b))).toEqual([]);
    });
  });

  // The #480 cases, with the WAN demo's sizes (link font 8, stroke 6).
  const portCases: Array<{ name: string; positions: Record<string, [number, number]>; anchors?: [Anchor, Anchor] }> = [
    { name: 'left to right', positions: { L: [100, 300], R: [400, 300] }, anchors: [Anchor.Right, Anchor.Left] },
    { name: 'right to left', positions: { R: [400, 300], L: [100, 300] }, anchors: [Anchor.Left, Anchor.Right] },
    { name: 'diagonal', positions: { UP: [100, 100], LOW: [380, 330] } },
    { name: 'vertical', positions: { UP: [300, 80], LOW: [300, 420] } },
  ];
  test.each(portCases)('$name: no port label covers a value label (#480)', (c) => {
    const [a, z] = Object.keys(c.positions);
    const wm = raised(buildMap(c.positions, [[a, z, ...(c.anchors ?? [])]]));
    wm.settings.fontSizing.link = 8;
    wm.links.forEach((l) => (l.stroke = 6));
    const names = [`${a}>${z}${'-'.repeat(60)}`, `${z}<${a}${'-'.repeat(60)}`];
    wm.links[0].sides.A.portLabel = names[0];
    wm.links[0].sides.Z.portLabel = names[1];
    render(<WeathermapPanel {...panelProps(wm, SIZE, SIZE)} />);
    const fonts = names.map(fontOf);
    // The guard: the value labels grew.
    expect(valueFonts()).toEqual([FLOOR, FLOOR]);
    const pills = valueLabelBoxes().map((b) => ({ x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 }));
    expect(pills).toHaveLength(2);
    expect(names.filter((n, i) => pills.some((p) => textHitsBox(portLabelCorners(n, fonts[i]), p)))).toEqual([]);
    for (const [i, node] of [a, z].entries()) {
      expect(nodeBoxes(node).filter((b) => textHitsBox(portLabelCorners(names[i], fonts[i]), b))).toEqual([]);
    }
  });

  test('a grown port label keeps the edge nearest its line where it is at its own size', () => {
    const wm = raised(buildMap({ L: [100, 300], R: [600, 300] }, [['L', 'R', Anchor.Right, Anchor.Left]]));
    wm.links.forEach((l) => (l.stroke = 6));
    render(<WeathermapPanel {...panelProps(wm, SIZE, SIZE)} />);
    expect(fontOf('L>R')).toBe(FLOOR);
    // At its own size its baseline is (stroke / 2 + font / 2 + 2) above the
    // line, and the bottom of its glyphs 0.2 em below that. Grown, its
    // bottom is where it was: the label grows away from the line.
    const bottom = num(screen.getByText('L>R'), 'y') + 0.2 * FLOOR;
    expect(bottom).toBeCloseTo(-(3 + 7 / 2 + 2) + 0.2 * 7, 9);
  });
});
