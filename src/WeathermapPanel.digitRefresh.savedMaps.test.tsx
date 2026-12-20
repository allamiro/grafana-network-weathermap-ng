// A data refresh that changes only the digits of the values moves nothing
// on any saved map (#722): no port label and no value label, and no link
// type marker, ✕ or ! badge, zone label or legend, which keep clear of the
// value labels. The maps are those of the upgrade corpus
// (src/test/upgrade-corpus) and every weathermap panel of the demo
// dashboards (testing/grafana/dashboards).
//
// Each map is drawn with the corpus data (upgradeCorpusData.ts), every value
// it shows written in 1s: 1.11 Mb/s where the corpus has 3.47 Mb/s. It is
// then refreshed to the same values in 8s, and a new panel is opened on the
// 8s (test/digitRefresh.tsx). Text is measured in a font whose 1 is narrower
// than its other digits, as most proportional fonts' is, so every value
// label is drawn in a wider pill with 8s. The rule: every port label and
// every value label is then where it was, at the size it was, on the
// refresh and in the new panel, and so is every marker, badge, zone label
// and legend (the color scale in each of its forms, the status legend, the
// animation legend and the corner timestamp, placed as a browser places
// them: test/digitRefresh.tsx). Each map is drawn at 1000 x 700 and in a
// small panel, as saved and with Minimum Label Size on.
//
// The port labels were laid out, cleared and grown beside value labels taken
// as wide as they are drawn, where the rest of the layout takes a pill as
// wide as its text with every digit a 0 (steadyPillWidth in
// WeathermapPanel.tsx): a port label moved on a refresh on 77 of these maps,
// and on 4 more only value labels did, which were spread apart by the same
// widths where two are laid out on each other.
//
// The ✕ badges, the type markers, the zone labels and the legends kept clear
// of the value pills as wide as they are drawn, too (valueLabelPills and
// drawnLabelObstacles): on a refresh a legend moved on 24 of these maps (the
// color scale on 10, the corner timestamp on 15), the type markers of the
// interactive rack demo, and the badges of the animated traffic map of 1.6.0.
// No saved map's zone label moved; the maps drawn from a seed in
// WeathermapPanel.digitRefresh.test.tsx have ones that did.
//
// In a font whose digits are all one width a pill is as wide either way, and
// no saved map is drawn differently: the upgrade corpus
// (src/test/upgradeCorpusSuite.tsx) and src/labelOverlap.test.tsx, which
// measure text so, hold every saved map to what it drew before.
import React from 'react';
import { createTheme, DataFrame, ThemeContext } from '@grafana/data';
import { corpusOptions, corpusSeries } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { measureTextLikeABrowser } from './test/labelGeometry';
import { digitRefresh, digitRefreshFacts, framesInDigits, narrowOnesWidth } from './test/digitRefresh';

// The legends are read where a browser shows them (test/digitRefresh.tsx),
// from what each render gave its legend placement to keep clear of.
jest.mock('legendPlacement', () => {
  const actual = jest.requireActual('legendPlacement');
  return { ...actual, useLegendSpots: jest.fn(actual.useLegendSpots) };
});

// Every saved map is drawn twelve times here, the 400-node generated one among them.
jest.setTimeout(600000);
measureTextLikeABrowser(narrowOnesWidth);

type Json = any;

const DARK = createTheme({ colors: { mode: 'dark' } });
const SIZES: Array<[number, number]> = [
  [1000, 700],
  [400, 240],
];

// The options with Minimum Label Size on, or null where the map's font sizes
// cannot carry it (no map, or hand-edited fontSizing that is not an object).
const withMinimum = (options: Json): Json | null => {
  const fontSizing = options?.weathermap?.settings?.fontSizing;
  if (!fontSizing || typeof fontSizing !== 'object' || Array.isArray(fontSizing)) {
    return null;
  }
  const on = structuredClone(options);
  on.weathermap.settings.fontSizing.minOnScreen = 9;
  return on;
};

// The corpus data with the values the links show in 1s or 8s. A status
// series stays as it is (it says which links are down), and so does a
// bandwidth series (it is what a value is a share of).
const propsOf = (options: Json, width: number, height: number, digit: 1 | 8) => {
  const base = savedMapProps(options, width, height);
  const keys = new Map(corpusSeries(options.weathermap).map((s) => [s.name, s.key]));
  const shown = (frame: DataFrame, field: number) =>
    field > 0 && !/status|bandwidth/i.test(keys.get(frame.name ?? '') ?? '');
  return { ...base, data: { ...base.data, series: framesInDigits(base.data.series, digit, shown) } };
};

// A link drawn as thick as its traffic (Dynamic Stroke) is another line with
// other values: its labels keep clear of that line, and may move with it.
const drawnByValue = (options: Json): boolean => options.weathermap?.settings?.link?.dynamicStroke?.enabled === true;

const all = savedMaps()
  .map((m) => ({ name: m.name, options: corpusOptions(m.panel) }))
  .filter((m) => m.options.weathermap);

describe('a refresh that changes only digits moves nothing on a saved map (#722)', () => {
  // The maps whose value labels the digits make wider or narrower, and
  // those of them with port labels; the drawings of those, and their labels.
  const tested = { maps: new Set<string>(), withPorts: new Set<string>(), drawings: 0, ports: 0, values: 0 };
  // What else those drawings draw, and the maps that draw it.
  const KINDS = ['markers', 'badges', 'zones', 'legends'] as const;
  const marks = { markers: 0, badges: 0, zones: 0, legends: 0 };
  const mapsWith = {
    markers: new Set<string>(),
    badges: new Set<string>(),
    zones: new Set<string>(),
    legends: new Set<string>(),
  };

  test('the saved maps are the corpus and the demos, and two draw their links as thick as their traffic', () => {
    expect(all.length).toBeGreaterThan(190);
    expect(all.filter((m) => drawnByValue(m.options)).map((m) => m.name)).toEqual([
      'corpus/all-layers-hidden',
      'corpus/all-options-non-default',
    ]);
  });

  test.each(all.filter((m) => !drawnByValue(m.options)).map((m) => [m.name, m.options] as const))(
    '%s: every label, marker, badge, zone label and legend where it was, at the size it was',
    async (name, options) => {
      // Many saved maps make the panel warn; that is the corpus suite's business.
      const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
      const moved: string[] = [];
      try {
        for (const [setting, drawn] of [
          ['as saved', options],
          ['minimum on', withMinimum(options)],
        ] as const) {
          for (const [width, height] of drawn ? SIZES : []) {
            const facts = digitRefreshFacts(
              await digitRefresh(
                (digit) => propsOf(drawn, width, height, digit),
                (panel) => <ThemeContext.Provider value={DARK}>{panel}</ThemeContext.Provider>
              )
            );
            const where = `${width}x${height}, ${setting}`;
            if (!facts.onlyDigits) {
              moved.push(`${where}: more than the digits changed`);
            }
            moved.push(...facts.moved.map((m) => `${where}: ${m}`));
            if (facts.resized > 0) {
              tested.maps.add(name);
              tested.drawings++;
              tested.ports += facts.ports;
              tested.values += facts.values;
              if (facts.ports > 0) {
                tested.withPorts.add(name);
              }
              KINDS.filter((kind) => facts[kind] > 0).forEach((kind) => {
                marks[kind] += facts[kind];
                mapsWith[kind].add(name);
              });
            }
          }
        }
      } finally {
        quiet.forEach((s) => s.mockRestore());
      }
      expect(moved).toEqual([]);
    }
  );

  // The guards, after the maps: most of them show values the digits make
  // wider, and dozens have port labels beside those.
  test('the maps drawn have value labels the digits make wider, and port labels beside them', () => {
    expect(tested.maps.size).toBeGreaterThan(180);
    expect(tested.withPorts.size).toBeGreaterThan(90);
    expect(tested.drawings).toBeGreaterThan(700);
    expect(tested.ports).toBeGreaterThan(4000);
    expect(tested.values).toBeGreaterThan(18000);
  });

  // And what keeps clear of those value labels: the type markers of the one
  // saved map that has them (the interactive rack demo), ✕ and ! badges on
  // 94 maps, zone labels on 7, a legend on every map.
  test('the maps drawn have type markers, ✕ badges, zone labels and legends', () => {
    expect(Array.from(mapsWith.markers)).toEqual(['demo/wm-rack-interactive.json']);
    expect(marks.markers).toBe(60);
    expect(mapsWith.badges.size).toBeGreaterThan(85);
    expect(marks.badges).toBeGreaterThan(4000);
    expect(mapsWith.zones.size).toBeGreaterThan(5);
    expect(marks.zones).toBeGreaterThan(120);
    expect(mapsWith.legends.size).toBe(tested.maps.size);
    expect(marks.legends).toBeGreaterThan(1500);
  });
});
