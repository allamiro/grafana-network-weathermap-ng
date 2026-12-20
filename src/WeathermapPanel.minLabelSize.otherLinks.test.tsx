// Minimum Label Size keeps the link labels clear of other links (#722).
//
// The link labels are cleared first, at their own sizes, as with the option
// off (labelClearance.ts): a pill is moved off a parallel neighbour's line,
// a port label off any other link's line or arrowhead, and a port label is
// never moved to where it would be read with another link. The labels then
// grow from there (labelGrowth.ts), and growing must not undo that:
//
// - a pill grows no further than keeps it the gap the clearance step keeps
//   (GAP) from the line of a link that runs along its own;
// - a port label, bare text, grows no further than keeps it that gap from
//   any other link's line;
// - a port label that grows, or is moved from its line by a pill that grew,
//   stays nearer its own link's line than any other link's.
//
// Each rule on a small map, drawn with the option off and on, and read back
// from the svg by the detector the clearance step is held to
// (test/labelBoxes). A map with room beside it shows the labels do grow.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { GAP } from './labelClearance';
import {
  LabelBox,
  labelBoxes,
  labelProblems,
  linkInks,
  mapSvg,
  measureTextLikeABrowser,
  portLabelLines,
} from './test/labelBoxes';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
measureTextLikeABrowser();

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [553.2e6, 553.2e6] },
      { name: 'out', type: FieldType.number, values: [259e6, 259e6] },
    ],
  }),
];

const nodeAt = (label: string, position: [number, number]): Node => generateBasicNode(label, position, theme);
const link = (a: Node, z: Node, edit: (l: Link) => void = () => {}): Link => {
  const l = generateBasicLink([a, z]);
  l.id = `${a.label}-${z.label}-${a.anchors[Anchor.Center].numLinks}`;
  l.sides.A = { ...l.sides.A, anchor: Anchor.Center, query: 'in', bandwidth: 1e9 };
  l.sides.Z = { ...l.sides.Z, anchor: Anchor.Center, query: 'out', bandwidth: 1e9 };
  a.anchors[Anchor.Center].numLinks++;
  z.anchors[Anchor.Center].numLinks++;
  edit(l);
  return l;
};

// An 800 x 600 map in a 480 x 360 panel: drawn at 0.6, so a screen pixel is
// 1.67 units, and with the minimum at 9 px a 7 unit label may grow to 15.
const PIXEL = 1 / 0.6;
const OWN = 7;
const FLOOR = 15;
interface Drawing {
  problems: string[];
  boxes: LabelBox[];
  // the font size of each value label, then of each port label, in drawing order
  values: number[];
  ports: number[];
  svg: SVGSVGElement;
}
const fontOf = (el: Element | null | undefined) => parseFloat(el?.getAttribute('font-size') ?? '') || 0;
const draw = (
  build: () => { nodes: Node[]; links: Link[] },
  minOnScreen?: number,
  map = { width: 800, height: 600 }
): Drawing => {
  const { nodes, links } = build();
  const wm: Weathermap = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = map;
  if (minOnScreen !== undefined) {
    wm.settings.fontSizing.minOnScreen = minOnScreen;
  }
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 480,
    height: 360,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  const { container } = render(<WeathermapPanel {...props} />);
  const svg = mapSvg(container)!.cloneNode(true) as SVGSVGElement;
  cleanup();
  return {
    problems: labelProblems(svg).map((p) => p.key),
    boxes: labelBoxes(svg),
    values: Array.from(svg.querySelectorAll('g[data-testid="link-value-label"]')).map((g) =>
      fontOf(g.querySelector('text'))
    ),
    ports: Array.from(svg.querySelectorAll('text[dominant-baseline="auto"]')).map((t) => fontOf(t)),
    svg,
  };
};
const both = (build: () => { nodes: Node[]; links: Link[] }) => ({ off: draw(build), on: draw(build, 9) });
const boundsOf = (b: LabelBox) => ({
  x1: Math.min(...b.corners.map((c) => c.x)),
  y1: Math.min(...b.corners.map((c) => c.y)),
  x2: Math.max(...b.corners.map((c) => c.x)),
  y2: Math.max(...b.corners.map((c) => c.y)),
});

describe('value labels on a parallel pair (#722)', () => {
  // Two links between the same nodes, level, `apart` between their lines.
  const pair = (apart: number) => () => {
    const a = nodeAt('A', [150, 300]);
    const z = nodeAt('Z', [650, 300]);
    return { nodes: [a, z], links: [-apart / 2, apart / 2].map((o) => link(a, z, (l) => (l.linkOffset = o))) };
  };
  // How far each pill is from the stroke of the link it is not on.
  const roomToTheOtherLine = (d: Drawing) => {
    const inks = linkInks(d.svg, d.boxes);
    expect(inks).toHaveLength(2);
    const lines = inks.map((l) => ({ y: l.lines[0].points[0].y, half: l.lines[0].width / 2 }));
    return d.boxes
      .filter((b) => b.kind === 'value')
      .map((b) => {
        const box = boundsOf(b);
        const mid = (box.y1 + box.y2) / 2;
        // Its own line is the one it is nearer.
        const other = [...lines].sort((p, q) => Math.abs(q.y - mid) - Math.abs(p.y - mid))[0];
        return other.y < mid ? box.y1 - (other.y + other.half) : other.y - other.half - box.y2;
      });
  };

  // A pill keeps from a line the gap the clearance step keeps (GAP), not a
  // screen pixel where that is more: as near a line as that step puts one.
  test('16 apart: the pills grow as far as keeps the clearance gap from the other link’s line, and no further', () => {
    const { off, on } = both(pair(16));
    expect(off.problems).toEqual([]);
    expect(on.problems).toEqual([]);
    expect(Math.min(...on.values)).toBeGreaterThan(OWN);
    expect(Math.max(...on.values)).toBeLessThan(FLOOR);
    const room = roomToTheOtherLine(on);
    expect(room).toHaveLength(4);
    expect(GAP).toBeLessThan(PIXEL);
    expect(Math.min(...room)).toBeGreaterThanOrEqual(GAP - 1e-6);
    // And they took the room there is: a step larger would not keep it.
    expect(Math.min(...room)).toBeLessThan(GAP + 0.25);
  });

  test('40 apart: every pill has room for the minimum', () => {
    const { on } = both(pair(40));
    expect(on.problems).toEqual([]);
    expect(on.values).toEqual([FLOOR, FLOOR, FLOOR, FLOOR]);
    expect(Math.min(...roomToTheOtherLine(on))).toBeGreaterThanOrEqual(PIXEL - 1e-6);
  });
});

describe('a port label by another link’s line (#722)', () => {
  // A level link with a port label at its A end, and a second link, between
  // nodes of its own, with no value labels.
  const withOther = (p: [number, number], q: [number, number]) => () => {
    const a = nodeAt('A', [150, 300]);
    const z = nodeAt('Z', [650, 300]);
    const [from, to] = [nodeAt('P', p), nodeAt('Q', q)];
    return {
      nodes: [a, z, from, to],
      links: [link(a, z, (l) => (l.sides.A.portLabel = 'Gi0/0/1')), link(from, to, (l) => (l.valueLabels = false))],
    };
  };
  const port = (d: Drawing) => boundsOf(d.boxes.find((b) => b.kind === 'port')!);
  const otherLine = (d: Drawing) => linkInks(d.svg, d.boxes).find((l) => l.name.includes('P'))!.lines[0];

  test('a line that crosses its link past its end: it grows up to the clearance gap from the line', () => {
    // The other link runs straight down at x = 215, 21 units past the label.
    const { off, on } = both(withOther([215, 150], [215, 450]));
    expect(off.problems).toEqual([]);
    expect(on.problems).toEqual([]);
    expect(on.ports[0]).toBeGreaterThan(OWN);
    expect(on.ports[0]).toBeLessThan(FLOOR);
    const line = otherLine(on);
    const room = line.points[0].x - line.width / 2 - port(on).x2;
    expect(room).toBeGreaterThanOrEqual(GAP - 1e-6);
    // The label has taken the room: a step larger is about a unit longer.
    expect(room).toBeLessThan(GAP + 1.5);
    // The pills are in no line's way: a line that only crosses hides nothing of them.
    expect(on.values).toEqual([FLOOR, FLOOR]);
  });

  test('the same line further along: the label has room for the minimum', () => {
    const { on } = both(withOther([260, 150], [260, 450]));
    expect(on.problems).toEqual([]);
    expect(on.ports[0]).toBe(FLOOR);
  });

  test('a line along its own, on its side: it grows only while it is nearer its own line', () => {
    // 24 units above its link: as laid out its text is 11.6 from its own
    // line and 12.4 from the other. Each step it grows takes it further from
    // its own and nearer the other.
    const { off, on } = both(withOther([60, 276], [400, 276]));
    expect(off.problems).toEqual([]);
    expect(on.problems).toEqual([]);
    const [was] = portLabelLines(off.svg);
    const [is] = portLabelLines(on.svg);
    expect(was.own).toBeLessThan(was.other);
    expect(is.own).toBeLessThan(is.other);
    expect(on.ports[0]).toBeLessThan(9);
  });

  test('the same line further off: the label grows to the minimum, still nearer its own', () => {
    const { on } = both(withOther([60, 268], [400, 268]));
    expect(on.problems).toEqual([]);
    expect(on.ports[0]).toBe(FLOOR);
    const [is] = portLabelLines(on.svg);
    expect(is.own).toBeLessThan(is.other);
  });
});

describe('a port label moved from its line by a pill that grew (#722)', () => {
  // A link 200 long with a port label at each end: its pills grow into them,
  // and the port labels move from the line for them (#480). Another link
  // runs along it, `above` units above.
  const short = (above: number) => () => {
    const a = nodeAt('A', [300, 300]);
    const z = nodeAt('Z', [500, 300]);
    const [p, q] = [nodeAt('P', [200, 300 - above]), nodeAt('Q', [640, 300 - above])];
    return {
      nodes: [a, z, p, q],
      links: [
        link(a, z, (l) => {
          l.sides.A.portLabel = 'Gi0/0/1';
          l.sides.Z.portLabel = 'Gi0/0/2';
        }),
        link(p, q, (l) => (l.valueLabels = false)),
      ],
    };
  };

  test.each([38, 50])('the other link %i above: each port label stays nearer its own link’s line', (above) => {
    const { off, on } = both(short(above));
    expect(off.problems).toEqual([]);
    expect(on.problems).toEqual([]);
    const [was, is] = [portLabelLines(off.svg), portLabelLines(on.svg)];
    expect(is).toHaveLength(2);
    // Guard: the port labels moved from their line, for pills that grew.
    expect(Math.min(...on.values)).toBeGreaterThan(OWN);
    is.forEach((l, k) => {
      expect(l.own).toBeGreaterThan(was[k].own + 2);
      expect(l.own).toBeLessThan(l.other);
    });
  });

  test('with the other link far off, the port labels grow further', () => {
    const near = draw(short(38), 9);
    const far = draw(short(200), 9);
    expect(far.problems).toEqual([]);
    expect(Math.min(...far.ports)).toBeGreaterThan(Math.max(...near.ports));
  });
});

describe('a line that only crosses a pill’s link (#722)', () => {
  // A level link, and a second link straight across it, under where its A
  // pill is laid out. The clearance step leaves a pill on a line that only
  // crosses its link (the pill is opaque and drawn over it: nothing of the
  // value is hidden), so that line is not in the way of the pill growing.
  const crossed = (x: number | null) => () => {
    const a = nodeAt('A', [150, 300]);
    const z = nodeAt('Z', [650, 300]);
    if (x === null) {
      return { nodes: [a, z], links: [link(a, z)] };
    }
    const [c, d] = [nodeAt('C', [x, 60]), nodeAt('D', [x, 380])];
    return { nodes: [a, z, c, d], links: [link(a, z), link(c, d, (l) => (l.valueLabels = false))] };
  };

  test('the pill grows as it does with no line there, over the line', () => {
    const alone = draw(crossed(null), 9);
    expect(alone.values).toEqual([FLOOR, FLOOR]);
    const [pill] = alone.boxes.filter((b) => b.kind === 'value').map(boundsOf);
    const x = Math.round((pill.x1 + pill.x2) / 2);
    const { off, on } = both(crossed(x));
    expect(off.problems).toEqual([]);
    expect(on.problems).toEqual([]);
    expect(on.values).toEqual([FLOOR, FLOOR]);
    // Guard: the other link's line does run under the pill, off and on.
    [off, on].forEach((d) => {
      const [under] = d.boxes.filter((b) => b.kind === 'value').map(boundsOf);
      const line = linkInks(d.svg, d.boxes).find((l) => l.lines[0].points.every((p) => Math.abs(p.x - x) < 0.01));
      expect(line).toBeDefined();
      expect(under.x1).toBeLessThan(x - 3);
      expect(under.x2).toBeGreaterThan(x + 3);
      expect(under.y1).toBeGreaterThan(Math.min(...line!.path.map((p) => p.y)));
      expect(under.y2).toBeLessThan(Math.max(...line!.path.map((p) => p.y)));
    });
  });
});

describe('a port label by its own link’s line (#722)', () => {
  // A 4000 x 3000 map in the same panel: drawn at 0.12, a screen pixel is
  // 8.3 units, more than a port label is laid out from its own line.
  const big = () => {
    const a = nodeAt('A', [600, 1500]);
    const z = nodeAt('Z', [3400, 1500]);
    return { nodes: [a, z], links: [link(a, z, (l) => (l.sides.A.portLabel = 'Gi0/0/1'))] };
  };

  test('its own line is not in its way: within a screen pixel of it as laid out, it still grows', () => {
    const map = { width: 4000, height: 3000 };
    const off = draw(big, undefined, map);
    const on = draw(big, 9, map);
    expect(off.problems).toEqual([]);
    expect(on.problems).toEqual([]);
    // Guard: as laid out, its text is nearer its own line's stroke than a screen pixel.
    const [was] = portLabelLines(off.svg);
    const stroke = linkInks(off.svg, off.boxes)[0].lines[0].width;
    expect(was.own - OWN / 2 - stroke / 2).toBeLessThan(4000 / 480);
    expect(off.ports).toEqual([OWN]);
    expect(on.ports[0]).toBeGreaterThan(4 * OWN);
  });
});
