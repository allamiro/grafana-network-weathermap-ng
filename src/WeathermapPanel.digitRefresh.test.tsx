// A data refresh that changes only the digits of a value moves no label
// (#722). A value label laid out on its own node is pushed along its link
// until its pill is clear of the node. The pill was taken as wide as it is
// drawn, and in most fonts a 1 is narrower than the other digits: "1.11
// Mb/s" is a narrower pill than "8.88 Mb/s", so the label sat nearer its
// node, and jumped when the value changed. It is now taken as wide as the
// clearance step takes it, with every digit as wide as a 0 (steadyPillWidth).
//
// Nor does a port label. The port labels are placed clear of the value
// labels, and then cleared and grown beside them, and for all of that each
// pill was still taken as wide as it is drawn: a port label beside a value
// label sat nearer it with 1s in it than with 8s, and with Minimum Label Size
// on, a port label that had moved to a tighter spot grew less, and held every
// other port label of the map to 1.25 times its size. The pills the port
// labels keep clear of are now as wide as the clearance step takes them, and
// so are the ones the value labels are spread apart by where two are laid
// out on each other.
//
// Nor does anything else that keeps clear of the value labels: a link type
// marker (#268), a ✕ or ! badge, a zone's label, a legend. Those took each
// pill as wide as it is drawn, too (valueLabelPills and drawnLabelObstacles
// in WeathermapPanel.tsx), and with Minimum Label Size on a badge or a marker
// that had moved held a label's growth back, so value labels and port labels
// still moved on such maps. The saved maps are held to the same in
// WeathermapPanel.digitRefresh.savedMaps.test.tsx.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { drawnLabels } from './test/labelGeometry';
import { mapSvg } from './test/labelBoxes';
import { randomMap, seeded } from './test/smallRandomMaps';
import { randomMap as portLabelMap, randomMapProps as portLabelMapProps } from './test/randomMaps';
import {
  digitRefresh,
  digitRefreshFacts,
  framesInDigits,
  linkLabels,
  LinkLabel,
  movedLabels,
} from './test/digitRefresh';

// The maps drawn from a seed are drawn three times each, in their hundreds.
jest.setTimeout(600000);

// A font whose 1 is narrower than its other characters, as most are.
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return {
    ...actual,
    measureText: (text: string, fontSize: number) => ({
      width: Array.from(`${text}`).reduce((w, ch) => w + (ch === '1' ? 0.3 : 0.55) * fontSize, 0),
      actualBoundingBoxAscent: 0.7 * fontSize,
    }),
  };
});

// The legends are read where a browser shows them (test/digitRefresh.tsx),
// from what each render gave its legend placement to keep clear of.
jest.mock('legendPlacement', () => {
  const actual = jest.requireActual('legendPlacement');
  return { ...actual, useLegendSpots: jest.fn(actual.useLegendSpots) };
});

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
// A status series that says down, for the links that read it.
const DOWN = toDataFrame({
  fields: [
    { name: 'Time', values: [1000, 2000] },
    { name: 'Value', values: [0, 0], config: { displayNameFromDS: 'down' } },
  ],
});
// Two series, in bits per second: `traffic` and `traffic2`.
const props = (wm: Weathermap, width: number, height: number, values: [number, number]) =>
  ({
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        ...values.map((value, k) =>
          toDataFrame({
            fields: [
              { name: 'Time', values: [1000, 2000] },
              {
                name: 'Value',
                values: [value, value],
                config: { displayNameFromDS: k === 0 ? 'traffic' : 'traffic2' },
              },
            ],
          })
        ),
        DOWN,
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The same digits apart, 1s and 8s: 1.11 and 11.1 Mb/s, 8.88 and 88.8 Mb/s.
const ONES: [number, number] = [1.11e6, 11.1e6];
const EIGHTS: [number, number] = [8.88e6, 88.8e6];

interface Drawn {
  text: string;
  x: number;
  y: number;
  width: number;
}
// A map drawn with one set of values, then refreshed with the other: every
// value label, in drawing order, after each.
const refreshed = (wm: Weathermap, width: number, height: number, first: [number, number], next: [number, number]) => {
  const labels = (root: HTMLElement): Drawn[] =>
    drawnLabels(mapSvg(root)!)
      .filter((l) => l.key.startsWith('value:'))
      .map((l) => ({ text: l.text, x: l.shapes[0].cx, y: l.shapes[0].cy, width: 2 * l.shapes[0].hw }));
  const { container, rerender, unmount } = render(<WeathermapPanel {...props(wm, width, height, first)} />);
  const before = labels(container);
  rerender(<WeathermapPanel {...props(wm, width, height, next)} />);
  const after = labels(container);
  unmount();
  return { before, after };
};
const places = (labels: Drawn[]) => labels.map((l) => `${l.x.toFixed(3)},${l.y.toFixed(3)}`);

// The testData map (Node A, Node B, one link) in a 400 x 240 panel, each
// side reading its own series, with Label Offset 5: each label is laid out
// on its own node, and pushed along the link off it. Node B is `across` and
// `down` from Node A; `bend` bends the link through a waypoint that far
// below its middle.
const byItsNode = (across: number, down: number, bend?: number, minOnScreen?: number): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [x, y] = wm.nodes[0].position;
  wm.nodes[1].position = [x + across, y + down];
  wm.links[0].nodes[1].position = [x + across, y + down];
  wm.links[0].sides.A.query = 'traffic';
  wm.links[0].sides.Z.query = 'traffic2';
  wm.links[0].sides.A.labelOffset = 5;
  wm.links[0].sides.Z.labelOffset = 5;
  if (bend !== undefined) {
    wm.links[0].waypoints = [{ x: x + across / 2, y: y + down / 2 + bend }];
  }
  if (minOnScreen !== undefined) {
    wm.settings.fontSizing.minOnScreen = minOnScreen;
  }
  return wm;
};

describe('a value label pushed off its own node stays where it is when only its digits change (#722)', () => {
  // How far the labels moved before, on a refresh from 1s to 8s, is in each
  // name. On the level link the clearance step, which takes the pill at its
  // steady width, put the label right again to a thousandth of a unit; on a
  // slanted link it does not move a pill that is clear of its node's box as
  // drawn, and the label stayed where its drawn width had put it.
  const shapes: Array<[string, () => Weathermap]> = [
    ['a level link 200 long (0.001 before)', () => byItsNode(200, 0)],
    ['a short slanted link (7.9 and 5.4 before)', () => byItsNode(120, 40)],
    ['a longer slanted link (1.8 before)', () => byItsNode(300, 150)],
    ['a short slanted link bent through a waypoint (10.8 before)', () => byItsNode(120, 40, 30)],
    ['a short slanted link with Minimum Label Size on (7.9 and 5.4 before)', () => byItsNode(120, 40, undefined, 9)],
  ];
  describe.each(shapes)('%s', (_name, build) => {
    test.each([
      ['from 1s to 8s', ONES, EIGHTS],
      ['from 8s to 1s', EIGHTS, ONES],
    ])('%s: both labels where they were', (_way, first, next) => {
      const { before, after } = refreshed(build(), 400, 240, first, next);
      // The guards: the digits changed and nothing else, and a pill of 1s is
      // drawn narrower than a pill of 8s.
      expect(before.map((l) => l.text.replace(/\d/g, '#'))).toEqual(['#.##  Mb/s', '##.#  Mb/s']);
      expect(after.map((l) => l.text.replace(/\d/g, '#'))).toEqual(['#.##  Mb/s', '##.#  Mb/s']);
      expect(after.map((l) => l.text)).not.toEqual(before.map((l) => l.text));
      expect(Math.abs(after[0].width - before[0].width)).toBeGreaterThan(4);
      expect(places(after)).toEqual(places(before));
    });

    // Pushed off its node: with a Label Offset that lays it out a little
    // further along, still on the node, it is in the same place.
    test('the labels are pushed off their nodes: Label Offset 5 and 8 draw them in the same place', () => {
      const further = build();
      further.links[0].sides.A.labelOffset = 8;
      further.links[0].sides.Z.labelOffset = 8;
      expect(places(refreshed(further, 400, 240, ONES, ONES).before)).toEqual(
        places(refreshed(build(), 400, 240, ONES, ONES).before)
      );
    });
  });
});

// Where those labels are, in this font. A refresh compares a map with itself,
// so what moves a label the same way whatever its digits is not seen above;
// nor by the render controls (WeathermapPanel.renderControl.test.tsx and the
// others with a snapshot), which measure every character at one width. Like
// theirs, a change here changes an existing map: fix the change, don't
// record it again.
describe('control: value labels pushed off their nodes, in a font whose 1 is narrow (#722)', () => {
  test.each<[string, () => Weathermap, string[]]>([
    ['a level link', () => byItsNode(200, 0), ['253.00,300.00', '347.00,300.00']],
    ['a short slanted link', () => byItsNode(120, 40), ['252.76,316.14', '262.28,333.14']],
    ['a longer slanted link', () => byItsNode(300, 150), ['251.42,317.01', '448.58,432.99']],
    ['a short slanted link bent through a waypoint', () => byItsNode(120, 40, 30), ['235.70,317.60', '267.07,348.12']],
    [
      'a short slanted link with Minimum Label Size on',
      () => byItsNode(120, 40, undefined, 9),
      ['252.76,316.14', '262.28,333.14'],
    ],
  ])('%s: each label where it was, as wide as it was', (_name, build, spots) => {
    const { before, after } = refreshed(build(), 400, 240, ONES, EIGHTS);
    [before, after].forEach((labels) =>
      expect(labels.map((l) => `${l.x.toFixed(2)},${l.y.toFixed(2)}`)).toEqual(spots)
    );
    // As wide as drawn: "1.11  Mb/s", with three 1s, is narrower.
    expect(before.map((l) => l.width)).toEqual([expect.closeTo(45.75, 6), expect.closeTo(45.75, 6)]);
    expect(after.map((l) => l.width)).toEqual([expect.closeTo(51, 6), expect.closeTo(51, 6)]);
  });
});

describe('on maps drawn from a seed a refresh that changes only digits moves no value label (#722)', () => {
  // 150 sparse maps (test/smallRandomMaps): straight links, links through VIA
  // points and waypoints, Label Offsets from 20 to 100, so some labels are
  // laid out on their node. Drawn with 1s, then refreshed with 8s.
  test('150 sparse maps, setting off: no label moves', () => {
    const movedOn: number[] = [];
    let labels = 0;
    for (let seed = 0; seed < 150; seed++) {
      const { before, after } = refreshed(randomMap(seed, {}), 400, 240, ONES, EIGHTS);
      labels += before.length;
      if (places(after).some((at, k) => at !== places(before)[k])) {
        movedOn.push(seed);
      }
    }
    expect(movedOn).toEqual([]);
    // The guard: the maps have labels.
    expect(labels).toBeGreaterThan(1000);
  });
});

// One link, with a port label at each end. With `offset` 5 each value label
// is laid out on its node and pushed off it, to beside the port label there.
const withPortLabels = (across: number, down: number, offset: number, minOnScreen?: number): Weathermap => {
  const wm = byItsNode(across, down, undefined, minOnScreen);
  wm.links[0].sides.A.labelOffset = offset;
  wm.links[0].sides.Z.labelOffset = offset;
  wm.links[0].sides.A.portLabel = 'Gi0/1';
  wm.links[0].sides.Z.portLabel = 'Te1/0/2';
  return wm;
};
const digits = (digit: 1 | 8) => (digit === 1 ? ONES : EIGHTS);
const portsOf = (labels: LinkLabel[]) => labels.filter((l) => l.key.startsWith('port:'));

describe('a port label beside a value label stays where it is when only the digits change (#722)', () => {
  // How far the Z port label moved before, on a refresh from 1s to 8s, is in
  // each name.
  const shapes: Array<[string, () => Weathermap]> = [
    ['a short slanted link (1.2 before)', () => withPortLabels(120, 40, 5)],
    ['a longer slanted link, Label Offset 30 (1.3 before)', () => withPortLabels(300, 150, 30)],
    ['a slanted link with Minimum Label Size on (12.7 before)', () => withPortLabels(250, 60, 55, 9)],
  ];
  describe.each(shapes)('%s', (_name, build) => {
    test('refreshed, and drawn anew: every port label and value label where it was, at the size it was', async () => {
      const wm = build();
      const drawn = await digitRefresh((digit) => props(wm, 400, 240, digits(digit)));
      const facts = digitRefreshFacts(drawn);
      // The guards: two value labels and two port labels, the digits changed
      // and nothing else, and each pill is drawn wider with 8s than with 1s.
      expect([facts.values, facts.ports]).toEqual([2, 2]);
      expect(facts.onlyDigits).toBe(true);
      expect(drawn.eights.map((l) => l.text)).not.toEqual(drawn.ones.map((l) => l.text));
      expect(facts.resized).toBe(2);
      expect(facts.moved).toEqual([]);
    });

    // Beside its value label: with the link's value labels off, a port label
    // is drawn somewhere else.
    test('a port label is placed by its value label: with the value labels off it is elsewhere', async () => {
      const bare = build();
      bare.links[0].valueLabels = false;
      const [by, alone] = [
        portsOf((await digitRefresh((digit) => props(build(), 400, 240, digits(digit)))).ones),
        portsOf((await digitRefresh((digit) => props(bare, 400, 240, digits(digit)))).ones),
      ];
      expect(alone).toHaveLength(2);
      expect(movedLabels(by, alone)).not.toEqual([]);
    });
  });
});

describe('while a node is dragged, its link’s port labels are where they are with other digits (#722)', () => {
  // Mid-drag the labels of the links that move are drawn where they are laid
  // out (heldLabelLayout), the port labels clear of the value labels there.
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => {
    cleanup();
    editing.mockRestore();
  });
  // The link labels before a drag of Node A, and in the middle of it.
  const dragged = (wm: Weathermap, values: [number, number]) => {
    const { container } = render(<WeathermapPanel {...props(structuredClone(wm), 400, 240, values)} />);
    const node = () =>
      Array.from(container.querySelectorAll('text'))
        .find((t) => t.textContent === 'Node A')!
        .closest('g')!;
    const still = linkLabels(container);
    const from = node().getAttribute('transform');
    fireEvent.mouseDown(node(), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: -10, clientY: 5 });
    fireEvent.mouseMove(document, { clientX: -20, clientY: 10 });
    // The guard: the node is dragged.
    expect(node().getAttribute('transform')).not.toBe(from);
    const during = linkLabels(container);
    fireEvent.mouseUp(document);
    cleanup();
    return { still, during };
  };

  // How far a port label was from where the other digits put it, before, is in each name.
  test.each([
    ['a level link, Label Offset 55 (5.1 before)', () => withPortLabels(200, 0, 55)],
    ['a slanted link, Label Offset 40 (6.9 before)', () => withPortLabels(300, 150, 40)],
    ['a slanted link with Minimum Label Size on (14.5 before)', () => withPortLabels(300, 150, 40, 9)],
  ])('%s', (_name, build) => {
    const [ones, eights] = [dragged(build(), ONES), dragged(build(), EIGHTS)];
    // The guards: the labels moved with the node, and the pills are drawn wider with 8s.
    expect(portsOf(ones.during)).toHaveLength(2);
    expect(movedLabels(ones.still, ones.during)).not.toEqual([]);
    expect(eights.during[0].width).toBeGreaterThan(ones.during[0].width + 4);
    expect(movedLabels(ones.during, eights.during)).toEqual([]);
  });
});

describe('on maps drawn from a seed a refresh that changes only digits moves no port label or value label (#722)', () => {
  // What a sweep of maps found: the drawings a label moved in, and how many
  // maps, port labels and value labels it drew, and in how many drawings
  // the digits changed how wide a value label is drawn beside port labels.
  const sweepOf = () => ({ moved: [] as string[], drawings: 0, ports: 0, values: 0, resizedByPorts: 0 });
  const note = (sweep: ReturnType<typeof sweepOf>, where: string, facts: ReturnType<typeof digitRefreshFacts>) => {
    sweep.drawings++;
    sweep.ports += facts.ports;
    sweep.values += facts.values;
    if (facts.resized > 0 && facts.ports > 0) {
      sweep.resizedByPorts++;
    }
    if (!facts.onlyDigits) {
      sweep.moved.push(`${where}: more than the digits changed`);
    }
    if (facts.moved.length > 0) {
      sweep.moved.push(`${where}: ${facts.moved.length} moved, first ${facts.moved[0]}`);
    }
  };
  const SIZES: Array<[number, number]> = [
    [1000, 700],
    [400, 240],
  ];

  // The map the port labels were seen to move on: Te1/0/3 went 81 units, and
  // with Minimum Label Size on four value labels and four port labels changed
  // size.
  test.each([
    ['off', undefined],
    ['on', 9],
  ])('seed 107, crowded, Minimum Label Size %s: no label moves or changes size', async (_setting, minOnScreen) => {
    for (const [width, height] of SIZES) {
      const wm = randomMap(107, { dense: true, ports: true, minOnScreen });
      const facts = digitRefreshFacts(await digitRefresh((digit) => props(wm, width, height, digits(digit))));
      // The guards: its seven value labels and six port labels, only the digits apart, every pill wider or narrower.
      expect([facts.values, facts.ports, facts.onlyDigits, facts.resized]).toEqual([7, 6, true, 7]);
      expect({ size: `${width}x${height}`, moved: facts.moved }).toEqual({ size: `${width}x${height}`, moved: [] });
    }
  });

  // test/smallRandomMaps: a handful of nodes, straight links, links through
  // VIA points and waypoints, port labels on about half of the link ends.
  // Sparse and crowded, full size and in a small panel, the setting off and on.
  test('150 seeds of small maps with port labels, sparse and crowded, setting off and on: no label moves', async () => {
    const sweep = sweepOf();
    for (let seed = 0; seed < 150; seed++) {
      for (const dense of [false, true]) {
        for (const minOnScreen of [undefined, 9]) {
          for (const [width, height] of SIZES) {
            const wm = randomMap(seed, { dense, ports: true, minOnScreen });
            const where = `seed ${seed} ${dense ? 'crowded' : 'sparse'} ${width}x${height} minimum ${minOnScreen ?? 'off'}`;
            note(sweep, where, digitRefreshFacts(await digitRefresh((d) => props(wm, width, height, digits(d)))));
          }
        }
      }
    }
    expect(sweep.moved).toEqual([]);
    // The guards: the maps have port labels beside value labels that the digits make wider.
    expect(sweep.drawings).toBe(1200);
    expect(sweep.ports).toBeGreaterThan(5000);
    expect(sweep.values).toBeGreaterThan(12000);
    expect(sweep.resizedByPorts).toBeGreaterThan(1100);
  });

  // test/randomMaps: larger maps, a port label on most link ends, of every
  // length, links side by side, Port Label Distances, values of every size.
  test('50 seeds of larger maps with port labels of every kind, setting off and on: no label moves', async () => {
    const sweep = sweepOf();
    // Some of these maps have a VIA point with no link in or out, and the panel says so.
    const quiet = jest.spyOn(console, 'warn').mockImplementation(() => {});
    for (let seed = 0; seed < 50; seed++) {
      for (const minOnScreen of [undefined, 9]) {
        for (const [width, height] of [
          [900, 600],
          [400, 270],
        ]) {
          const wm = portLabelMap(seed);
          if (minOnScreen !== undefined) {
            wm.settings.fontSizing.minOnScreen = minOnScreen;
          }
          const base = portLabelMapProps(wm, width, height);
          const where = `seed ${seed} ${width}x${height} minimum ${minOnScreen ?? 'off'}`;
          note(
            sweep,
            where,
            digitRefreshFacts(
              await digitRefresh((d) => ({
                ...base,
                data: { ...base.data, series: framesInDigits(base.data.series, d) },
              }))
            )
          );
        }
      }
    }
    quiet.mockRestore();
    expect(sweep.moved).toEqual([]);
    // The guards: every drawing has port labels beside value labels that the digits make wider.
    expect(sweep.drawings).toBe(200);
    expect(sweep.ports).toBeGreaterThan(3500);
    expect(sweep.values).toBeGreaterThan(4000);
    expect(sweep.resizedByPorts).toBe(200);
  });
});

// What else keeps clear of the value labels, on a map drawn from a seed: a
// link type, and so its marker, on about a third of the links, about a fifth
// of them down, with ✕ badges, and two zones with a label each.
const LINK_TYPES = ['fiber', 'copper', 'storage', 'logical'] as const;
const withMarks = (wm: Weathermap, seed: number): Weathermap => {
  const rnd = seeded(seed + 7919);
  wm.links.forEach((l) => {
    const r = rnd();
    if (r < 0.35) {
      l.type = LINK_TYPES[Math.floor(rnd() * LINK_TYPES.length)];
    } else if (r < 0.55) {
      l.statusQuery = 'down';
    }
  });
  const drawn = wm.nodes.filter((n) => !n.isConnection);
  wm.zones = [
    { id: 'z1', label: 'Zone one', nodes: drawn.slice(0, 2).map((n) => n.id) },
    { id: 'z2', label: 'Zone two', nodes: [drawn[drawn.length - 1].id], style: { labelPosition: 'bottom-right' } },
  ];
  return wm;
};

describe('on maps drawn from a seed a refresh that changes only digits moves no marker, badge, zone label or legend (#722)', () => {
  // The ✕ badges, the type markers, the zone labels and the legends kept
  // clear of the value pills as wide as they are drawn. One map for each,
  // with how far it moved before in its name; and two on which a value label
  // and a port label still moved with Minimum Label Size on, their growth
  // being held back by a badge or a marker that had.
  test.each([
    ['a link type marker (2.8 before)', 'markers', 2, false, undefined, 1000, 700],
    ['a ✕ badge (15.0 before)', 'badges', 1, false, undefined, 1000, 700],
    ["a zone's label (to its zone's other corner before)", 'zones', 45, false, undefined, 1000, 700],
    ['the corner timestamp (1.0 px before)', 'legends', 5, true, undefined, 400, 240],
    ['a value label, Minimum Label Size on (3.0 before)', 'values', 13, false, 9, 1000, 700],
    ['a port label, Minimum Label Size on (3.6 before)', 'ports', 16, false, 9, 400, 240],
  ] as const)('%s: its map draws %s, seed %d', async (_what, kind, seed, dense, minOnScreen, width, height) => {
    const wm = withMarks(randomMap(seed, { dense, ports: true, minOnScreen }), seed);
    const facts = digitRefreshFacts(await digitRefresh((d) => props(wm, width, height, digits(d))));
    // The guards: the map draws one, beside value labels the digits make wider, only the digits apart.
    expect(facts[kind]).toBeGreaterThan(0);
    expect(facts.resized).toBeGreaterThan(0);
    expect(facts.onlyDigits).toBe(true);
    expect(facts.moved).toEqual([]);
  });

  // test/smallRandomMaps with markers, down links and zones (withMarks), and
  // the color scale and the corner timestamp every map has. Sparse and
  // crowded, full size and in a small panel, the setting off and on.
  test('100 seeds of small maps with type markers, down links and zones, setting off and on: nothing moves', async () => {
    const moved: string[] = [];
    const drawn = { drawings: 0, values: 0, ports: 0, markers: 0, badges: 0, zones: 0, legends: 0 };
    for (let seed = 0; seed < 100; seed++) {
      for (const dense of [false, true]) {
        for (const minOnScreen of [undefined, 9]) {
          for (const [width, height] of [
            [1000, 700],
            [400, 240],
          ]) {
            const wm = withMarks(randomMap(seed, { dense, ports: true, minOnScreen }), seed);
            const facts = digitRefreshFacts(await digitRefresh((d) => props(wm, width, height, digits(d))));
            const where = `seed ${seed} ${dense ? 'crowded' : 'sparse'} ${width}x${height} minimum ${minOnScreen ?? 'off'}`;
            drawn.drawings++;
            (['values', 'ports', 'markers', 'badges', 'zones', 'legends'] as const).forEach((kind) => {
              drawn[kind] += facts[kind];
            });
            if (!facts.onlyDigits) {
              moved.push(`${where}: more than the digits changed`);
            }
            if (facts.moved.length > 0) {
              moved.push(`${where}: ${facts.moved.length} moved, first ${facts.moved[0]}`);
            }
          }
        }
      }
    }
    expect(moved).toEqual([]);
    // The guards: what the maps draw beside their value labels.
    expect([drawn.drawings, drawn.zones, drawn.legends]).toEqual([800, 1600, 1600]);
    expect(drawn.values).toBeGreaterThan(8000);
    expect(drawn.ports).toBeGreaterThan(3500);
    expect(drawn.markers).toBeGreaterThan(1200);
    expect(drawn.badges).toBeGreaterThan(2800);
  });
});
