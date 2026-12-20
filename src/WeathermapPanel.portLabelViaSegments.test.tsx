// A port label on a link through VIA points keeps clear of the link's other
// segments (#722).
//
// The links that meet at a connection node (a VIA point) are one link to the
// label clearance step (linkChains in WeathermapPanel.tsx): a label is never
// in the way of its own link. For a port label that held for every segment
// of the chain, not only its own: neither look at the labels treated the
// next segment as anything to keep clear of, so the label could be laid out
// across it, or slide onto it, where the segment turns back past the VIA
// point (seeded random maps 26, 60, 194 and 199 in the #762 review).
//
// Now a last look (lookedOffOwnChain) takes each port label another segment
// of its own link runs through where the layout leaves it, and moves it to
// a spot with less of it, if there is one where the label is no worse off
// for anything else and no other label is the worse for it. Every other
// label stays exactly where it is. The other segments rank between clear
// and another link's line: the looks before still take a spot on the
// label's own link over one on another link's line, which misleads about
// whose label it is. Links drawn on one and the same line are one segment.
// Each map below is drawn as laid out (no label cleared), with the rule,
// and without it (`rule.on` false: no label given its segment, as before
// #722).
//
// Text is measured as a browser does (measureTextLikeABrowser).
import React from 'react';
import {
  createTheme,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelProps,
  ThemeContext,
  toDataFrame,
} from '@grafana/data';
import { act, cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { MapShape, randomMap, randomMapProps } from './test/randomMaps';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import {
  labelBoxes,
  labelProblems,
  LinkInk,
  linkInks,
  mapSvg,
  measureTextLikeABrowser,
  nearestOnPath,
  overlapDepth,
  strokeBox,
  TOLERANCE_PX,
} from './test/labelBoxes';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
// No label cleared at all (`step.on` false: as laid out); and the rule
// switched off (`rule.on` false): the labels and the step's own measure of a
// label's problem (labelTrouble) are given no segment, as before #722. And
// what each look at labels given their segment was handed as found before
// (`kept`: its ClearMemo, the fourth argument after the labels).
const step = { on: true };
const rule = { on: true };
const kept: unknown[] = [];
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  const plain = <T extends { segment?: number }>(labels: T[]): T[] =>
    rule.on ? labels : labels.map(({ segment, ...rest }) => rest as T);
  const note = (labels: Array<{ segment?: number }>, rest: unknown[]) =>
    labels.some((l) => l.segment !== undefined) && kept.push(rest[3] ?? null);
  return {
    ...actual,
    clearLabels: (labels: Array<{ segment?: number }>, ...rest: unknown[]) => {
      note(labels, rest);
      return step.on ? actual.clearLabels(plain(labels), ...rest) : labels.map(() => null);
    },
    clearLabelsAgain: (labels: Array<{ segment?: number }>, ...rest: unknown[]) => {
      note(labels, rest);
      return step.on ? actual.clearLabelsAgain(plain(labels), ...rest) : labels.map(() => null);
    },
    labelTrouble: (placed: Array<{ segment?: number }>, ...rest: unknown[]) =>
      actual.labelTrouble(plain(placed), ...rest),
  };
});
jest.setTimeout(120000);
measureTextLikeABrowser();
const DARK = createTheme({ colors: { mode: 'dark' } });

// The line a link is drawn on, either way round: links on one and the same
// line are one segment, to the panel as to oneLink (src/test/labelBoxes.ts).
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
const crossedByOwnLink = (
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

interface Drawn {
  // every link label's corners, by its key
  spots: Record<string, string>;
  // the port labels' alone
  ports: Record<string, string>;
  // the port labels another segment of their own link crosses, and how deep
  crossed: Record<string, number>;
  // and how much of it runs through each: every piece's and arrowhead's depth, added up
  through: Record<string, number>;
  // the problems of the port labels (labelProblems: another link's line, a label, a node)
  problems: string[];
  // every label's problems, and how deep (labelProblems, which takes a VIA chain as one link)
  all: Record<string, number>;
}
const read = (container: HTMLElement): Drawn => {
  const svg = mapSvg(container)!;
  const labels = labelBoxes(svg).filter((b) => b.kind === 'port' || b.kind === 'value');
  const spots = Object.fromEntries(
    labels.map((b) => [b.key, b.corners.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')])
  );
  return {
    spots,
    ports: Object.fromEntries(Object.entries(spots).filter(([key]) => key.startsWith('port "'))),
    ...(({ crossed, through }) => ({ crossed, through }))(crossedByOwnLink(svg)),
    problems: labelProblems(svg)
      .map((p) => p.key)
      .filter((key) => key.includes('port "')),
    all: Object.fromEntries(labelProblems(svg).map((p) => [p.key, p.px])),
  };
};
// A map as a viewer sees it: as laid out, with the rule or without it.
const draw = (props: PanelProps<SimpleOptions>, look: 'laid out' | 'with' | 'without'): Drawn => {
  step.on = look !== 'laid out';
  rule.on = look !== 'without';
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(<WeathermapPanel {...props} />);
    return read(container);
  } finally {
    step.on = rule.on = true;
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

// Every port label another segment of its own link crosses deeper than
// where the label is laid out.
const takenOnto = (laidOut: Drawn, now: Drawn) =>
  Object.keys(now.crossed).filter((key) => !(now.crossed[key] <= (laidOut.crossed[key] ?? 0) + 0.05));

// How deep the problems of one label are, added up (labelProblems).
const on = (drawn: Drawn, key: string) =>
  Object.entries(drawn.all)
    .filter(([problem]) => problem.split(' × ').includes(key))
    .reduce((sum, [, px]) => sum + px, 0);
// What the rule leaves worse than the map without it: a label with a problem
// it does not have without it, or a deeper one (labelProblems); a port label
// with more of another segment of its own link through it; any label drawn
// elsewhere that no other segment of its own link runs through without the
// rule; and one drawn elsewhere that is no better off there: with no less
// of it through it, and no less of anything else on it. None, on every map.
const worse = (without: Drawn, now: Drawn): string[] => [
  ...Object.keys(now.all)
    .filter((key) => !(now.all[key] <= (without.all[key] ?? 0) + 0.05))
    .map((key) => `problem ${key}`),
  ...Object.keys(now.crossed)
    .filter((key) => !(now.crossed[key] <= (without.crossed[key] ?? 0) + 0.05))
    .map((key) => `own segment ${key}`),
  ...Object.keys(now.spots)
    .filter((key) => now.spots[key] !== without.spots[key] && !(key in without.crossed))
    .map((key) => `moved ${key}`),
  ...Object.keys(now.spots)
    .filter(
      (key) =>
        now.spots[key] !== without.spots[key] &&
        key in without.crossed &&
        (now.through[key] ?? 0) >= without.through[key] - 0.05 &&
        on(now, key) >= on(without, key) - 0.05
    )
    .map((key) => `moved, no better off ${key}`),
];
// The port labels another segment of their own link runs through without
// the rule, by what the rule does: takes each off it, through less of it,
// or leaves it as it is.
const offOwnLink = (without: Drawn, now: Drawn) => {
  const keys = Object.keys(without.crossed).sort();
  return {
    off: keys.filter((key) => !(key in now.crossed)),
    less: keys.filter((key) => key in now.crossed && now.through[key] < without.through[key] - 0.05),
    left: keys.filter((key) => key in now.crossed && now.through[key] >= without.through[key] - 0.05),
  };
};

describe('a port label keeps clear of the other segments of its own link (#722)', () => {
  afterEach(() => {
    step.on = rule.on = true;
  });

  // Maps of the #762 tests' shape where a look takes a port label onto
  // another segment of its link, or leaves it laid out on one. Where there is
  // a spot with less of it that leaves no label worse off, the label moves
  // there (26; 13, where one of the two only has less of it; 60 and 199 with
  // more VIA points). The spots are looked for with every other label held
  // where it is drawn: on 5 with more VIA points, two labels move off
  // together, and AS64500/35 only finds its spot that way. On 194 the only
  // spots off it are across other links' lines, worse to a reader: the second
  // look takes the label from two such lines onto its own link, and it stays
  // there. On 199 the one spot off it is under the corner of a node: it
  // stays. On 263 eth0 is on the line of a link beside its own, to the same
  // VIA point: off it, it would be drawn beyond the next label, out of the
  // order of the lines (outOfLineOrder), and stays; so does Eth-Trunk1 #2
  // beside it, as the one spot off it was found with eth0 off its own link,
  // and is out of order with eth0 where it stays. On 226 the one spot found
  // has as much of its own link through it (if less of other things: those
  // are for the looks before, which weigh every label against the others),
  // and it stays. A label left on its own link is drawn exactly where it is
  // without the rule.
  const VIAS: MapShape = { via: 0.25 };
  test.each([
    ['seed 13', 13, {}, ['port "TenGigabitEthernet1/0/24"'], ['port "eth1"'], []],
    ['seed 26', 26, {}, ['port "AS64500"'], [], []],
    ['seed 194', 194, {}, [], [], ['port "TenGigabitEthernet1/0/24"']],
    ['seed 199', 199, {}, [], [], ['port "po1"']],
    [
      'seed 60, more VIA points',
      60,
      VIAS,
      ['port "HundredGigE0/0/9"', 'port "HundredGigE0/0/9" #4'],
      ['port "HundredGigE0/0/9" #2'],
      [],
    ],
    ['seed 199, more VIA points', 199, VIAS, ['port "xe-0/0/1"'], [], []],
    ['seed 5, more VIA points', 5, VIAS, ['port "AS64500/35"', 'port "GigabitEthernet0/2" #2'], [], []],
    ['seed 263', 263, {}, ['port "GigabitEthernet0/2"'], [], ['port "eth0"', 'port "Eth-Trunk1" #2']],
    ['seed 226', 226, {}, [], [], ['port "TenGigabitEthernet1/0/24"']],
  ] as Array<[string, number, MapShape, string[], string[], string[]]>)(
    '%s: each port label on another segment of its link moves off it, or as far as leaves no label worse off',
    (_, seed, shape, off, less, left) => {
      const props = randomMapProps(randomMap(seed, shape));
      const [without, now] = [draw(props, 'without'), draw(props, 'with')];
      expect(worse(without, now)).toEqual([]);
      expect(offOwnLink(without, now)).toEqual({ off: off.sort(), less: less.sort(), left: left.sort() });
      left.forEach((key) => expect(now.spots[key]).toBe(without.spots[key]));
    }
  );

  // Random maps with VIA points, of the #762 tests' shape (and two with bent
  // links, where the one spot off its own link for a label is on a label
  // that is still there): no label is worse off, and every label that no other
  // segment of its own link runs through without the rule is drawn exactly
  // where it is without it. The last look moves no other label, nor costs
  // another the order, the looking or the room it had. (Seed 57 with more
  // VIA points: the one spot off its own link is across another link's line.)
  test('maps with VIA points: no label is the worse for the rule, and no other label moves', () => {
    const found: string[] = [];
    let off = 0;
    const maps: Array<[string, number, MapShape]> = [
      ...Array.from({ length: 60 }, (_, k): [string, number, MapShape] => ['more VIA points', k + 1, VIAS]),
      ['bent links', 107, { waypoint: 0.5, via: 0.25 }],
      ['bent links', 113, { waypoint: 0.5, via: 0.25 }],
    ];
    for (const [name, seed, shape] of maps) {
      const props = randomMapProps(randomMap(seed, shape));
      const [without, now] = [draw(props, 'without'), draw(props, 'with')];
      worse(without, now).forEach((w) => found.push(`${name} ${seed}: ${w}`));
      off += offOwnLink(without, now).off.length;
    }
    expect(found).toEqual([]);
    // Guard: the rule takes labels off their own link's other segments on these maps.
    expect(off).toBeGreaterThan(10);
  });

  // Maps of that shape with more VIA points, where port labels are laid out
  // across another segment of their link: each moves off it where there is
  // a spot that leaves no label worse off (seed 60: two of its three; the
  // third to one with less of it).
  test.each([
    [60, 3, 1],
    [199, 1, 0],
  ])('seed %i, more VIA points: port labels laid out across another segment %i, left on one %i', (seed, was, left) => {
    const props = randomMapProps(randomMap(seed, VIAS));
    const [laidOut, now] = [draw(props, 'laid out'), draw(props, 'with')];
    expect(Object.keys(laidOut.crossed)).toHaveLength(was);
    expect(Object.keys(now.crossed)).toHaveLength(left);
    expect(takenOnto(laidOut, now)).toEqual([]);
  });

  // Control: maps with no VIA point, where every link is a segment of its
  // own. The rule changes nothing on them: every label is where it is
  // without it.
  test('maps with no VIA point: every link label is drawn where it is without the rule', () => {
    const moved: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const props = randomMapProps(randomMap(seed, { via: 0 }));
      const [without, now] = [draw(props, 'without'), draw(props, 'with')];
      // Guard: the map has port labels.
      expect(Object.keys(now.ports).length).toBeGreaterThan(3);
      Object.keys(now.spots)
        .filter((key) => now.spots[key] !== without.spots[key])
        .forEach((key) => moved.push(`seed ${seed}: ${key}`));
    }
    expect(moved).toEqual([]);
  });
});

// One link from A to a VIA point and on from there to a third node, with a
// port label at A: the second segment turns back over the label (BACK), or
// goes on away from it (ON).
type XY = [number, number];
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
interface Turn {
  // where the link turns, and where it goes on to
  via: XY;
  far: XY;
  // the turn is a node of its own, not a VIA point: two links
  node?: boolean;
  // a second link from A to the turn, drawn on one and the same line as the first
  twin?: boolean;
  // the port label's Port Label Distance
  distance?: number;
  // the width of the segment past the turn (Link Stroke), when not the default
  stroke?: number;
  // where the two arrowheads of the segment past the turn meet (Arrow Meet %), when not halfway
  meet?: number;
}
const PORT = 'TenGigabitEthernet1/0/24';
const turnMap = (map: Turn): PanelProps<SimpleOptions> => {
  const a: Node = generateBasicNode('A', [100, 300], theme);
  const v: Node = generateBasicNode('V', map.via, theme);
  const far: Node = generateBasicNode('FAR', map.far, theme);
  v.isConnection = !map.node;
  const link = (id: string, from: Node, to: Node, port?: string): Link => {
    const l = generateBasicLink([from, to]);
    l.id = id;
    l.sides.A = { ...l.sides.A, anchor: Anchor.Center, query: 'in', bandwidth: 1e9, portLabel: port };
    l.sides.Z = { ...l.sides.Z, anchor: Anchor.Center, query: 'out', bandwidth: 1e9 };
    if (map.distance !== undefined) {
      l.sides.A.portLabelDistance = map.distance;
    }
    from.anchors[Anchor.Center].numLinks++;
    to.anchors[Anchor.Center].numLinks++;
    return l;
  };
  const on = link('on', v, far);
  // Its value labels would be by the port label: the port label alone is in the way.
  on.valueLabels = false;
  if (map.stroke) {
    on.stroke = map.stroke;
  }
  if (map.meet !== undefined) {
    on.arrowMeetPercent = map.meet;
  }
  const links = [link('in', a, v, PORT), ...(map.twin ? [link('twin', a, v, 'po1')] : []), on];
  const wm: Weathermap = handleVersionedStateUpdates({ ...getData(theme), nodes: [a, v, far], links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 600, height: 500 };
  wm.settings.fontSizing.link = 8;
  return {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 500,
    replaceVariables: (s: string) => s,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};
const BACK: Pick<Turn, 'via' | 'far'> = { via: [260, 300], far: [60, 240] };
// A short thin segment back toward the label: its arrowheads reach the label, its line does not.
// Halfway, the arrowhead of its A side (from the VIA point) is across the
// label; with the arrowheads meeting at 40%, the one of its Z side is.
const SHORT: Pick<Turn, 'via' | 'far' | 'stroke'> = { via: [260, 300], far: [170, 260], stroke: 2 };
const ON: Pick<Turn, 'via' | 'far'> = { via: [260, 300], far: [460, 240] };

describe('a port label at the start of a link that turns back at a VIA point (#722)', () => {
  afterEach(() => {
    step.on = rule.on = true;
  });

  test('laid out across the segment past the VIA point, it moves off it', () => {
    const props = turnMap(BACK);
    const [laidOut, without, now] = [draw(props, 'laid out'), draw(props, 'without'), draw(props, 'with')];
    // Guard: laid out, and without the rule, the next segment runs through it.
    expect(Object.keys(laidOut.crossed)).toEqual([`port "${PORT}"`]);
    expect(Object.keys(without.crossed)).toEqual([`port "${PORT}"`]);
    expect(now.crossed).toEqual({});
    expect(now.ports[`port "${PORT}"`]).not.toBe(laidOut.ports[`port "${PORT}"`]);
    // And it has no other problem there: it is clear.
    expect(now.problems).toEqual([]);
    // No other label moves for it.
    expect(Object.keys(now.spots).filter((key) => now.spots[key] !== without.spots[key])).toEqual([`port "${PORT}"`]);
  });

  test.each([
    ['A', SHORT],
    ['Z', { ...SHORT, meet: 40 }],
  ])('laid out across the %s-side arrowhead of the segment past the VIA point, it moves off it', (_, map) => {
    const props = turnMap(map);
    const [laidOut, without, now] = [draw(props, 'laid out'), draw(props, 'without'), draw(props, 'with')];
    // Guard: an arrowhead of the next segment runs through it, without the rule too.
    expect(Object.keys(laidOut.crossed)).toEqual([`port "${PORT}"`]);
    expect(Object.keys(without.crossed)).toEqual([`port "${PORT}"`]);
    expect(now.crossed).toEqual({});
    expect(now.problems).toEqual([]);
  });

  // A look at labels given their segment is handed nothing found before
  // (ClearMemo): it looks afresh each time, so the segment in what a memo is
  // kept by (labelNumbers, thingNumbers) never decides a spot. Drawn, and
  // drawn again with other traffic, which lays the labels out again from
  // what the looks before kept.
  test('the last look keeps nothing from one layout to the next', () => {
    kept.length = 0;
    const props = turnMap(BACK);
    const busier = {
      ...props,
      data: {
        ...props.data,
        series: [
          toDataFrame({
            fields: [
              { name: 'Time', type: FieldType.time, values: [1000, 2000] },
              { name: 'in', type: FieldType.number, values: [9.4e9, 9.4e9] },
              { name: 'out', type: FieldType.number, values: [12e6, 12e6] },
            ],
          }),
        ],
      },
    };
    let first = 0;
    try {
      const { container, rerender } = render(<WeathermapPanel {...props} />);
      first = kept.length;
      const before = read(container).spots;
      rerender(<WeathermapPanel {...busier} />);
      // Guard: the value labels change, so the labels are laid out again.
      expect(read(container).spots).not.toEqual(before);
    } finally {
      cleanup();
    }
    // Guard: the last look ran, on both layouts.
    expect(first).toBeGreaterThan(0);
    expect(kept.length).toBeGreaterThan(first);
    expect(kept.filter((memo) => memo !== null)).toEqual([]);
  });

  // Control: the turn a node of its own, the next segment another link. The
  // label moves off that link's line with the rule or without it, as it always has.
  test('the same turn at a node: the label moves off the other link’s line, with the rule or without it', () => {
    const props = turnMap({ ...BACK, node: true });
    const [laidOut, without, now] = [draw(props, 'laid out'), draw(props, 'without'), draw(props, 'with')];
    // Guard: laid out, the other link's line runs through it.
    expect(laidOut.problems).toEqual([`link "V–FAR" × port "${PORT}"`]);
    expect(now.problems).toEqual([]);
    expect(now.spots).toEqual(without.spots);
  });

  // Control: the next segment goes on away from the label. Nothing is in its
  // way, and it stays exactly where it is laid out.
  test('a segment that goes on away from the label: it stays where it is laid out', () => {
    const props = turnMap(ON);
    const [laidOut, now] = [draw(props, 'laid out'), draw(props, 'with')];
    expect(laidOut.crossed).toEqual({});
    expect(now.spots).toEqual(laidOut.spots);
  });

  // Control: two links drawn on one and the same line to the VIA point are
  // one segment. A label drawn on that line (a negative Port Label Distance)
  // has nothing of another segment in its way there, and stays.
  test('two links on one and the same line are one segment: a label on that line is not moved for the other', () => {
    const props = turnMap({ ...ON, twin: true, distance: -12 });
    const [laidOut, without, now] = [draw(props, 'laid out'), draw(props, 'without'), draw(props, 'with')];
    // Guard: both labels are drawn.
    expect(Object.keys(now.ports)).toEqual([`port "${PORT}"`, 'port "po1"']);
    expect(now.ports).toEqual(laidOut.ports);
    // The two value labels, one on the other as laid out, are cleared as without the rule.
    expect(now.spots).toEqual(without.spots);
  });
});

// The saved maps (the upgrade corpus and the demo dashboards), as the other
// label checks draw them (src/test/savedMaps.ts): none has a port label
// across another segment of its own link.
describe('the saved maps (#722)', () => {
  test('no port label is across another segment of its own link', async () => {
    const crossed: string[] = [];
    let onChains = 0;
    const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    try {
      for (const map of savedMaps()) {
        const { container } = render(
          <ThemeContext.Provider value={DARK}>
            <WeathermapPanel {...savedMapProps(corpusOptions(map.panel), 1000, 700)} />
          </ThemeContext.Provider>
        );
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
        const svg = mapSvg(container);
        if (svg) {
          const found = crossedByOwnLink(svg);
          Object.keys(found.crossed).forEach((key) => crossed.push(`${map.name}: ${key}`));
          onChains += found.onChains;
        }
        cleanup();
      }
    } finally {
      quiet.forEach((s) => s.mockRestore());
    }
    expect(crossed).toEqual([]);
    // Guard: the maps have port labels on links through VIA points (30 of them).
    expect(onChains).toBeGreaterThan(20);
  });
});
