import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from 'types';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates, measureText } from 'utils';
import { getData, theme } from 'testData';

// #476: a link's labels must never be drawn inside its own node's box (the
// node's rectangle plus its icon), because nodes are painted over links and
// the label disappears. Found on an FTTx map whose links attach at node
// centers: port labels sat at most 30 px from the center, inside the node at
// any link length, and value labels on short links slid under the icon.

const panelProps = (weathermap: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    transparent: false,
    width: 800,
    height: 600,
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
const nodeBoxes = (label: string): Box[] => {
  const g = screen.getByText(label, { selector: 'text' }).closest('g')!;
  const [x, y] = translate(g);
  const boxes: Box[] = [];
  for (const el of Array.from(g.querySelectorAll(':scope > rect, :scope > image'))) {
    const bx = x + num(el, 'x');
    const by = y + num(el, 'y');
    boxes.push({ x1: bx, y1: by, x2: bx + num(el, 'width'), y2: by + num(el, 'height') });
  }
  expect(boxes).toHaveLength(2); // the rectangle and the icon: the guard against a vacuous pass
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
  // every node. With no room on the link it keeps its default distance, as
  // before, rather than run under another node, where it would lose the end
  // of its name or read as that node's port. (A long name: jsdom measures
  // 1 px per character.)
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
