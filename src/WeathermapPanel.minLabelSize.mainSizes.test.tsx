// Minimum Label Size draws no label smaller than main did (#722), but where
// main's size would put it on something else.
//
// The labels of the 16 demo maps the #722 review looked at in Grafana, each
// with the option on (9 px), in the panel a 900 and a 1440 px wide browser
// give it (panelSizeAt), with text measured in Helvetica's widths, as Chrome
// measures the panel's sans-serif (as in the grafanaLayout test), and each
// series at the value Grafana drew: the demo exporter's, recorded in
// src/test/min-label-size-values.json (the last value of each series over
// the hour the review's screenshots show). A label's width is its text's,
// so the values decide what fits: with the corpus's made-up values this
// test missed a label Chrome showed smaller (FTTx E1 at 900 px). No value or
// port label is drawn 1 px or more smaller than main drew it, recorded in
// src/test/min-label-size-main.json (main 0a3cfc9b, v1.8.14, draws every
// label there at 873edfcd's size). Covering its own link's
// arrowheads or colour split does not hold a label back below that size:
// main covered them there too. No value label lies deeper in its own
// link's marks than on main, but those named below. Where main's size
// would put a label on something that is not its own link (another link's
// line, arrowhead or colour split, another label, a node, a ✕ badge) or
// would cut a port label off its line or take it astray, it keeps clear of
// that, and may be smaller: each such label is named below, with what
// holds it. A label of another link that grows past main's size may take the
// room too. And a link's grown value labels leave a piece of its line
// showing (the last test).
//
// To record main's sizes again: put main's src/WeathermapPanel.tsx in src
// under another name (with the labelGrowth.ts and labelClearance.ts it
// imports, renamed and its imports changed to match) and run
//
//   MIN_LABEL_SIZE_MAIN_RECORD=./<that file> npx jest --selectProjects unit \
//     --testPathPatterns minLabelSize.mainSizes
//
// To record the values again, from a Grafana running the demo stack: for
// each demo dashboard, ask /api/ds/query for its panel's queries over that
// hour and keep each series' last value, by its display name.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { panelSizeAt } from './test/legendBoxes';
import {
  drawnLabels,
  helveticaWidth,
  hiddenOwnMarks,
  measureTextLikeABrowser,
  screenPixel,
} from './test/labelGeometry';
import { ownArrowheads } from './test/labelBoxes';

jest.setTimeout(120000);
measureTextLikeABrowser(helveticaWidth, 0.72);

type Json = any;
const MIN = 9;
const DEMOS = [
  'wm-bgp-neighbors',
  'wm-drag-arrange',
  'wm-dwdm-ring',
  'wm-fttx-pon',
  'wm-global-backbone',
  'wm-incident-replay',
  'wm-ix-peering',
  'wm-layer-visibility',
  'wm-leaf-spine',
  'wm-mpls-core',
  'wm-optical-levels',
  'wm-polyline-links',
  'wm-polyline-offset',
  'wm-rack-cabling',
  'wm-sdwan-overlay',
  'wm-wan-utilization',
];
const BROWSERS = [900, 1440];
const BASELINE = path.join(__dirname, 'test', 'min-label-size-main.json');
const VALUES: Record<string, Record<string, number>> = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'test', 'min-label-size-values.json'), 'utf8')
);
const RECORD = process.env.MIN_LABEL_SIZE_MAIN_RECORD;

// Each value and port label's size on screen (px), by its place in the
// drawing and its text (`value:3 "9.0  Mb/s"`); and how deep each value
// label lies in its own link's arrowheads or colour split (px, ownArrowheads).
interface Sizes {
  sizes: Record<string, number>;
  own: Record<string, number>;
}

const px2 = (v: number) => Math.round(v * 100) / 100;

// The map as Grafana draws it, with Minimum Label Size at `min` (off when
// undefined).
const drawn = async (
  Panel: React.ComponentType<Json>,
  name: string,
  browser: number,
  min: number | undefined
): Promise<SVGSVGElement> => {
  const panel: Json = savedMaps().find((m) => m.name === `demo/${name}.json`)!.panel;
  const options = JSON.parse(JSON.stringify(corpusOptions(panel)));
  const settings = options.weathermap.settings;
  settings.fontSizing = { ...(typeof settings.fontSizing === 'object' ? settings.fontSizing : {}), minOnScreen: min };
  if (min === undefined) {
    delete settings.fontSizing.minOnScreen;
  }
  const { width, height } = panelSizeAt(browser, panel.gridPos, Boolean(panel.title));
  const props = savedMapProps(options, width, height);
  // Each series at the value Grafana drew (see the top of this file).
  props.data.series.forEach((frame) => {
    const field = frame.fields[1];
    const value = VALUES[name][field.config.displayNameFromDS!];
    field.values = [value, value, value];
  });
  const { container } = render(<Panel {...props} />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
};

const sizesOf = async (Panel: React.ComponentType<Json>, name: string, browser: number): Promise<Sizes> => {
  const svg = await drawn(Panel, name, browser, MIN);
  const pixel = screenPixel(svg);
  const sizes: Record<string, number> = {};
  const own: Record<string, number> = {};
  const owned = ownArrowheads(svg);
  const deep = owned.map((o) => o.deepest);
  // One for each value label, in the order they are drawn.
  expect(owned.map((o) => o.key.replace(/ #\d+$/, ''))).toEqual(
    drawnLabels(svg)
      .filter((l) => l.key.startsWith('value:'))
      .map((l) => `value ${JSON.stringify(l.text)}`)
  );
  drawnLabels(svg)
    .filter((l) => !l.key.startsWith('node:'))
    .forEach((l, n) => {
      const label = `${l.key} ${JSON.stringify(l.text)}`;
      sizes[label] = px2(l.fs / pixel);
      if (l.key.startsWith('value:')) {
        own[label] = px2((deep[n] ?? 0) / pixel);
      }
    });
  cleanup();
  return { sizes, own };
};

// The labels drawn 1 px or more smaller than on main, by map and browser,
// and what holds each: what main's size, where main draws it, covers or is
// as near as the room kept from a line (#722).
const HELD: Record<string, Record<string, string>> = {
  'wm-bgp-neighbors@900': {
    'value:10 "958.6  K"': "the line of the link's other BGP session, 3.5 px deep",
    'value:11 "194.6  K"': "the line of the link's other BGP session, 3.5 px deep",
    'value:14 "952.8  K"': "the line of the link's other BGP session, 3.5 px deep",
    'value:15 "192.7  K"': "an arrowhead of the link's other BGP session, 2.4 px deep",
  },
  'wm-fttx-pon@900': {
    'port:0 "E1/STM-1"': 'the value label 190.3  Mb/s of another link, which grows to 9 px (5.44 on main)',
  },
  'wm-global-backbone@900': {
    'value:2 "100.0  Gb/s"': "FRA–DXB's line, 3.0 px deep",
    'port:3 "SMW-5"': "LON–DXB's line, 0.1 px off: nearer than the room a label keeps from a line",
  },
  'wm-ix-peering@900': {
    'port:3 "et-0/0/0"': "NW-BR2–RS2's line, 0.7 px deep",
  },
  'wm-layer-visibility@900': {
    'value:6 "240.9  Mb/s"': 'the value label 678.2  Mb/s of another link, which grows to 9 px (6.95 on main)',
    'port:8 "Gi1/0/3"': "link 2–1's line, 3.1 px deep, and read with that link",
  },
  'wm-layer-visibility@1440': {
    'port:8 "Gi1/0/3"': "link 2–1's line, 3.1 px deep, and read with that link",
  },
  'wm-leaf-spine@900': {
    'port:7 "ISP-A"': 'the node INTERNET and the value label 46% of another link, which grows to 8.4 px (6.43 on main)',
    'value:2 "37%"': "LEAF-2–SPINE-2's line, under 0.1 px off: nearer than the room a label keeps from a line",
    'value:11 "44%"': "LEAF-4–SPINE-3's line, under 0.1 px off: nearer than the room a label keeps from a line",
    'value:43 "46%"': "LEAF-3–SPINE-3's line, 0.1 px deep",
    'value:68 "25%"': 'the lines of LEAF-3–SPINE-2 and BORDER-1–SPINE-1, 1.7 px deep',
  },
  'wm-polyline-offset@900': {
    'port:1 "Te0/0/2"': "AGG-A–AGG-B's line, 1 px deep, and read with that link",
    'port:2 "Te0/0/3"': "AGG-A–AGG-B's line, 1 px deep, and read with that link",
  },
};

// The value labels that lie deeper in their own link's arrowheads or colour
// split than main drew them, by map and browser. Each leaves its link's
// line showing (the last test). It has room past main's size here, where
// what is by it is laid out otherwise, and grew into it over its own
// link's arrowhead; or something by main's spot moved it along its link;
// or its node, grown, drew its one-way arrowhead back under it (#722).
// Since labels are evened out within their own link, and not over the whole
// map, that is most often because no label of another link holds it back.
const ROOM = 'more room than on main';
const OVER: Record<string, Record<string, string>> = {
  'wm-bgp-neighbors@900': { 'value:1 "400.0"': ROOM },
  'wm-drag-arrange@900': { 'value:11 "2.5  Gb/s"': ROOM },
  'wm-fttx-pon@900': {
    'value:3 "2.2  Mb/s"': ROOM,
    'value:6 "374.1  Mb/s"': "held by its node OLT, 0.2 px under main's size",
    'value:10 "214.5  Mb/s"': ROOM,
    'value:11 "190.3  Mb/s"': ROOM,
    'value:13 "84.2  Mb/s"': ROOM,
    'value:16 "1.0  Mb/s"':
      "1 unit along from main's spot, at main's size, with 10.9 px of its line showing (11.5 on main)",
    'value:18 "DOWN"': ROOM,
    'value:22 "34.9  Mb/s"': ROOM,
    'value:24 "190.3  Mb/s"': ROOM,
    'value:26 "604.0  Mb/s"': ROOM,
    'value:43 "DOWN"': ROOM,
    'value:45 "DOWN"': ROOM,
  },
  'wm-incident-replay@900': {
    'value:13 "543.7  Mb/s"': ROOM,
    'value:14 "224.2  Mb/s"': ROOM,
  },
  'wm-leaf-spine@900': {
    'value:36 "53%"': ROOM,
    'value:37 "69%"': 'moved along its link off its port label Ethernet1/45, which grows by its node',
    'value:38 "55%"': 'moved along its link off its port label Ethernet1/45, which grows by its node',
    'value:74 "6%"':
      "where it is laid out, 0.8 px under main's size: its node, grown, draws its one-way arrowhead back under it",
    'value:76 "44%"': ROOM,
    'value:77 "46%"': 'pushed along its link by its port label ISP-A, which stays by its node',
    'value:78 "45%"': ROOM,
  },
  'wm-wan-utilization@900': {
    'value:13 "543.7  Mb/s"': ROOM,
    'value:14 "224.2  Mb/s"': ROOM,
  },
};

const cases = DEMOS.flatMap((name) => BROWSERS.map((browser) => [name, browser] as [string, number]));

if (RECORD) {
  test('record main sizes', async () => {
    const Main = require(RECORD).WeathermapPanel as React.ComponentType<Json>;
    const out: Record<string, Sizes> = {};
    for (const [name, browser] of cases) {
      out[`${name}@${browser}`] = await sizesOf(Main, name, browser);
    }
    fs.writeFileSync(BASELINE, JSON.stringify(out, null, 2) + '\n');
  });
} else {
  const main: Record<string, Sizes> = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));

  describe('Minimum Label Size on the demo maps, laid out as in Grafana, against main (#722)', () => {
    test('the labels named below are drawn', () => {
      [HELD, OVER].forEach((named) =>
        Object.entries(named).forEach(([at, labels]) =>
          Object.keys(labels).forEach((label) => expect(Object.keys(main[at]?.sizes ?? {})).toContain(label))
        )
      );
    });

    test.each(cases)(
      '%s at %i px: no label 1 px or more smaller than on main, but those named',
      async (name, browser) => {
        const was = main[`${name}@${browser}`].sizes;
        const now = (await sizesOf(WeathermapPanel, name, browser)).sizes;
        // Guard: the same labels are drawn, with the same texts.
        expect(Object.keys(now)).toEqual(Object.keys(was));
        const say = (label: string) => `${label}: ${was[label]} px on main, ${now[label]} px`;
        const smaller = Object.keys(was).filter((label) => was[label] - now[label] >= 1 - 1e-6);
        const held = HELD[`${name}@${browser}`] ?? {};
        expect(smaller.map(say)).toEqual(
          Object.keys(was)
            .filter((label) => label in held)
            .map(say)
        );
      }
    );

    test.each(cases)(
      '%s at %i px: no value label lies deeper in its own arrowheads or colour split than on main, but those named',
      async (name, browser) => {
        const was = main[`${name}@${browser}`];
        const now = await sizesOf(WeathermapPanel, name, browser);
        const say = (label: string) =>
          `${label}: ${was.sizes[label]} px on main, ${was.own[label]} deep; ${now.sizes[label]} px, ${now.own[label]} deep`;
        const deeper = Object.keys(was.own).filter((label) => now.own[label] > was.own[label] + 0.1);
        expect(deeper.map(say)).toEqual(Object.keys(OVER[`${name}@${browser}`] ?? {}).map(say));
      }
    );

    test.each(cases)("%s at %i px: grown value labels leave their link's line showing", async (name, browser) => {
      const off = await drawn(WeathermapPanel, name, browser, undefined);
      const on = await drawn(WeathermapPanel, name, browser, MIN);
      expect(hiddenOwnMarks(on, off)).toEqual([]);
      cleanup();
    });
  });
}
