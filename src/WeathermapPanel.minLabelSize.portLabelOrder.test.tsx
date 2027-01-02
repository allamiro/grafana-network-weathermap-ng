// Minimum Label Size keeps the port labels beside parallel links in the
// order of their lines (#545, #722).
//
// The port labels of links that join the same two nodes are laid out one
// beyond the other in the order of the lines (WeathermapPanel.portLabelOrder
// .test.tsx). A port label that grows keeps its edge by its line and gets
// taller away from it, and one a grown label is in the way of moves; so a
// grown label could end up past the line beside its own, or past that line's
// label, and each would then read as the other line's. It does not: one that
// grows or moves is never as near another link's line as its own (astray in
// the panel), and never over another label.
//
// The maps are the WAN demo, whose trunks first showed the order wrong, and
// pairs and threes of links between two nodes at several angles, drawn on a
// panel half the size of the map so that the floor is twice the labels' own
// size and more. src/test/portLabelOrder.ts reads the stacks from the markup.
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
import { labelBoxes, labelProblems, linkInks, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { PortLabelByLine, portLabelsByLine, PortLabelStack, portLabelStacks } from './test/portLabelOrder';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMapsAtOwnSizes } from './test/savedMaps';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
measureTextLikeABrowser();

type Json = any;
type XY = [number, number];

interface Drawn {
  stacks: PortLabelStack[];
  byLine: PortLabelByLine[];
  problems: string[];
  // each port label's font size, by its text
  fonts: Record<string, number>;
  // the middle of each port label's text, down the map, by its text
  middleY: Record<string, number>;
  // where each link's line starts, down the map, by its name
  lineY: Array<[string, number]>;
  // the corners of each port label's text, by its text
  spots: Record<string, string>;
  // the font size of every text of the map, in the order drawn
  sizes: number[];
}
const read = (container: HTMLElement): Drawn => {
  const svg = mapSvg(container)!;
  const ports = labelBoxes(svg).filter((b) => b.kind === 'port');
  return {
    stacks: portLabelStacks(svg),
    byLine: portLabelsByLine(svg),
    problems: labelProblems(svg).map((p) => p.key),
    fonts: Object.fromEntries(
      Array.from(svg.querySelectorAll('text[dominant-baseline="auto"]')).map((t) => [
        (t.textContent ?? '').trim(),
        parseFloat(t.getAttribute('font-size') ?? '0'),
      ])
    ),
    middleY: Object.fromEntries(ports.map((b) => [b.text, b.corners.reduce((s, c) => s + c.y, 0) / b.corners.length])),
    lineY: linkInks(svg).map((l) => [l.name, l.path[0].y]),
    sizes: Array.from(svg.querySelectorAll('text')).map((t) => parseFloat(t.getAttribute('font-size') ?? '0')),
    spots: Object.fromEntries(
      ports.map((b) => [b.text, b.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ')])
    ),
  };
};
const key = (s: PortLabelStack) => `${s.labels.join(' and ')} at ${s.node}`;
const outOfOrder = (stacks: PortLabelStack[]) => stacks.filter((s) => !s.inOrder).map(key);
const byAnotherLine = (labels: PortLabelByLine[]) => labels.filter((l) => !(l.own < l.other)).map((l) => l.key);
const struck = (labels: PortLabelByLine[]) => labels.filter((l) => l.struck > 0.5).map((l) => l.key);

describe('the WAN utilization demo with Minimum Label Size: the trunks between CORE-A and CORE-B', () => {
  const DARK = createTheme({ colors: { mode: 'dark' } });
  const wanDemo = (): Json => savedMapsAtOwnSizes().find((m) => m.name === 'demo/wm-wan-utilization.json')!.panel;
  const drawnDemo = async (min: number | undefined, width: number, height: number): Promise<Drawn> => {
    const options = JSON.parse(JSON.stringify(corpusOptions(wanDemo())));
    if (min !== undefined) {
      options.weathermap.settings.fontSizing.minOnScreen = min;
    }
    const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    try {
      const { container } = render(
        <ThemeContext.Provider value={DARK}>
          <WeathermapPanel {...savedMapProps(options, width, height)} />
        </ThemeContext.Provider>
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      return read(container);
    } finally {
      cleanup();
      quiet.forEach((s) => s.mockRestore());
    }
  };

  // The trunks are level, trunk 1 above trunk 2, and tight: the pills at
  // CORE-A have no room to grow in and stay at 8. The port labels beside
  // them are held to 1.25 times that (EVEN_SPREAD) while the pills grow,
  // then grow on as far as they have room (#722), and stay by their lines,
  // in their order.
  test.each([
    [9, 1000, 700],
    [12, 1000, 700],
    [16, 1000, 700],
    [9, 600, 420],
    [12, 600, 420],
    [16, 600, 420],
    [12, 1400, 900],
  ])('minimum %d on a %d × %d panel: each trunk label is by its own trunk, in their order', async (min, w, h) => {
    const off = await drawnDemo(undefined, w, h);
    const on = await drawnDemo(min, w, h);
    expect(outOfOrder(on.stacks)).toEqual([]);
    expect(on.stacks.filter((s) => s.node === 'CORE-A').map((s) => s.labels)).toEqual([
      ['port "Eth-Trunk1"', 'port "Eth-Trunk2"'],
    ]);
    const [trunk1, trunk2] = on.lineY.filter(([name]) => name.startsWith('link "CORE-A–CORE-B"')).map(([, y]) => y);
    expect(trunk1).toBeLessThan(trunk2);
    expect(on.middleY['Eth-Trunk1']).toBeLessThan(trunk1);
    expect(on.middleY['Eth-Trunk2']).toBeGreaterThan(trunk2);
    const trunkLabels = on.byLine.filter((l) => /Eth-Trunk/.test(l.key));
    expect(trunkLabels).toHaveLength(2);
    expect(byAnotherLine(trunkLabels)).toEqual([]);
    // No stack on the map is out of order, no port label has its own line
    // through its text, and none is nearer another line that is not so with
    // the option off.
    expect(struck(on.byLine)).toEqual(struck(off.byLine));
    expect(byAnotherLine(on.byLine).filter((k) => !byAnotherLine(off.byLine).includes(k))).toEqual([]);
    // Guard: the option is on, and port labels of this map do grow.
    const grown = Object.keys(on.fonts).filter((text) => on.fonts[text] > off.fonts[text] + 1e-9);
    expect(grown.length).toBeGreaterThan(3);
    expect(off.fonts['Eth-Trunk1']).toBe(8);
    expect(on.fonts['Eth-Trunk1']).toBeGreaterThan(8);
    expect(on.fonts['Eth-Trunk2']).toBe(on.fonts['Eth-Trunk1']);
  });
});

// Links from A to Z side by side, `offsets` their Link Offsets, each with a
// port label at both ends (`${port}${n}` at A, with `z` after it at Z). With
// `data` the value labels are wide ("553.2 Mb/s"); without, they read "n/a".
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
interface Trunks {
  a: XY;
  z: XY;
  offsets: number[];
  data: boolean;
  port: string;
  font?: number;
}
const trunks = (map: Trunks, min: number | undefined): Weathermap => {
  const na: Node = generateBasicNode('A', map.a, theme);
  const nz: Node = generateBasicNode('Z', map.z, theme);
  const links: Link[] = map.offsets.map((offset, k) => {
    const l = generateBasicLink([na, nz]);
    l.id = `trunk-${k + 1}`;
    l.sides.A = { ...l.sides.A, anchor: Anchor.Center, portLabel: `${map.port}${k + 1}` };
    l.sides.Z = { ...l.sides.Z, anchor: Anchor.Center, portLabel: `${map.port}${k + 1}z` };
    if (map.data) {
      l.sides.A = { ...l.sides.A, query: 'in', bandwidth: 1e9 };
      l.sides.Z = { ...l.sides.Z, query: 'out', bandwidth: 1e9 };
    }
    l.linkOffset = offset;
    na.anchors[Anchor.Center].numLinks++;
    nz.anchors[Anchor.Center].numLinks++;
    return l;
  });
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes: [na, nz], links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 900, height: 700 };
  wm.settings.fontSizing.link = map.font ?? 8;
  if (min !== undefined) {
    wm.settings.fontSizing.minOnScreen = min;
  }
  return wm;
};
// A and Z `length` apart round the middle of the map, Z at `degrees` from A (0: to the right, 90: below).
const ends = (length: number, degrees: number): { a: XY; z: XY } => {
  const r = (degrees * Math.PI) / 180;
  const [dx, dy] = [(Math.cos(r) * length) / 2, (Math.sin(r) * length) / 2];
  return { a: [Math.round(450 - dx), Math.round(350 - dy)], z: [Math.round(450 + dx), Math.round(350 + dy)] };
};
// Drawn on a panel half the size of the map: a floor of 12 px is 24 map units.
const drawn = (map: Trunks, min?: number): Drawn => {
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: trunks(map, min) },
    width: 450,
    height: 350,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  const { container } = render(<WeathermapPanel {...props} />);
  try {
    return read(container);
  } finally {
    cleanup();
  }
};
// What the option adds to a map: stacks out of order, port labels as near
// another line as their own or with their own line through them, and
// overlaps, that the map does not have with it off.
const added = (map: Trunks, min: number) => {
  const [off, on] = [drawn(map), drawn(map, min)];
  const fresh = (now: string[], was: string[]) => now.filter((k) => !was.includes(k));
  return {
    on,
    off,
    // the port labels drawn larger, or somewhere else
    changed: Object.keys(on.spots).filter((text) => on.spots[text] !== off.spots[text]).length,
    outOfOrder: fresh(outOfOrder(on.stacks), outOfOrder(off.stacks)),
    byAnotherLine: fresh(byAnotherLine(on.byLine), byAnotherLine(off.byLine)),
    struck: fresh(struck(on.byLine), struck(off.byLine)),
    problems: fresh(on.problems, off.problems),
  };
};
const none = { outOfOrder: [], byAnotherLine: [], struck: [], problems: [] };

describe('links side by side with Minimum Label Size: the port labels stay in the order of the lines', () => {
  // Three links 10 apart, short port labels. The middle link's labels have
  // a line either side: grown without the rule, "Gi1" ended beyond "Gi2".
  test.each([
    [
      'running down, no data, link font 10',
      { ...ends(160, 90), offsets: [-10, 0, 10], data: false, port: 'Gi', font: 10 },
    ],
    ['level, with data', { ...ends(240, 0), offsets: [-10, 0, 10], data: true, port: 'Gi' }],
  ] as Array<[string, Trunks]>)('three links 10 apart, %s: every stack as with the option off', (_name, map) => {
    for (const min of [12, 24]) {
      const now = added(map, min);
      expect({ ...now, on: null, off: null, changed: null }).toEqual({ ...none, on: null, off: null, changed: null });
      // Guard: the labels are stacked, and the option is on: the map's
      // other labels grow, and so do some of these port labels, the outer
      // ones, away from the lines (held to the size of the pills beside
      // them, which have no room here, none of them did).
      expect(now.on.stacks.length).toBeGreaterThan(0);
      expect(now.on.sizes.filter((size, k) => size > now.off.sizes[k] + 1e-9).length).toBeGreaterThan(0);
      expect(now.changed).toBeGreaterThan(0);
    }
  });

  test('two and three links at every 45 degrees, far apart and close: the option adds no stack out of order and no label by another line', () => {
    const totals = { maps: 0, stacks: 0, changed: 0, outOfOrderOff: 0 };
    for (const length of [160, 240]) {
      for (const degrees of [0, 45, 90, 135, 180, 225, 270, 315]) {
        for (const offsets of [
          [-9, 9],
          [-20, 20],
          [-10, 0, 10],
          [-16, 0, 16],
        ]) {
          for (const data of [true, false]) {
            for (const port of ['Eth-Trunk', 'Gi']) {
              const map = { ...ends(length, degrees), offsets, data, port };
              for (const min of [12, 24]) {
                const now = added(map, min);
                totals.maps++;
                totals.stacks += now.on.stacks.length;
                totals.changed += now.changed > 0 ? 1 : 0;
                totals.outOfOrderOff += outOfOrder(now.off.stacks).length;
                expect({ map, min, ...now, on: null, off: null, changed: null }).toEqual({
                  map,
                  min,
                  ...none,
                  on: null,
                  off: null,
                  changed: null,
                });
              }
            }
          }
        }
      }
    }
    // Guard: the maps have stacks, port labels grow or move on most of them, and some
    // have a stack the rule leaves out of order with the option off too.
    expect(totals.maps).toBe(512);
    expect(totals.stacks).toBeGreaterThan(1000);
    expect(totals.changed).toBeGreaterThan(250);
    expect(totals.outOfOrderOff).toBeGreaterThan(0);
  });
});
