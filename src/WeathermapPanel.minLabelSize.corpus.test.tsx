// Minimum Label Size (#545) is off for every map saved before it: none of
// them has the key. The upgrade corpus (src/test/upgrade-corpus, #559) proves
// each saved map renders as in the last release at 1000 x 700, where most of
// them are drawn at full size and a floor would rarely act. This file draws
// each map in small panels too, where its labels are 2 to 5 px on screen and
// the floor would act if it leaked into maps without the setting, and holds
// the map's drawing to be the same at every panel size: only the svg's own
// width and height follow the panel. (That holds for the 1.8.1 code too: run
// against it, this file passes, the control test aside.)
//
// The control test sets the minimum on each map and expects most of them to
// change in a small panel, so the comparison can't pass by drawing nothing.
//
// With the minimum on, labels grow only where they have room: the last part
// draws every map with it on and off in the same small panels, and holds the
// labels that overlap, or are cut off at the map's edge, with it on to be
// among those that are with it off.
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { LoadingState, PanelProps } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { CorpusEntry, corpusFrames, normalizedMarkup, TIME_RANGE } from './test/upgradeCorpusHarness';
import { corpusOptions, replaceVariables } from './test/upgradeCorpusData';
import { measureTextLikeABrowser, overlapsAndClips } from './test/labelGeometry';

type Json = any;

// Text measured as a browser does, so a larger font makes a wider label.
measureTextLikeABrowser();

const DIR = path.join(__dirname, 'test', 'upgrade-corpus');
const manifest: CorpusEntry[] = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const load = (entry: CorpusEntry): Json =>
  corpusOptions(JSON.parse(fs.readFileSync(path.join(DIR, entry.file), 'utf8')));

// The full corpus size, the #720 panel (a 600 x 600 map at 0.4), and a tiny one.
const SIZES: Array<[number, number]> = [
  [1000, 700],
  [400, 240],
  [150, 120],
];

const panelProps = (options: Json, width: number, height: number) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: corpusFrames(options?.weathermap), timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options,
    fieldConfig: { defaults: {}, overrides: [] },
    width,
    height,
    title: 'corpus',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: jest.fn(),
    onFieldConfigChange: jest.fn(),
    onChangeTimeRange: jest.fn(),
    eventBus: { publish: jest.fn(), subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })), getStream: jest.fn() },
  }) as unknown as PanelProps<Json>;

// The map as drawn, without the svg's width and height. A map that draws no
// svg (one that fails to load, or has no map) is '' at every size.
const mapAt = async (options: Json, width: number, height: number): Promise<string> => {
  try {
    const { container } = render(<WeathermapPanel {...panelProps(options, width, height)} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = container.querySelector('svg[id^="nw-"]');
    if (!svg) {
      return '';
    }
    const clone = svg.cloneNode(true) as Element;
    clone.removeAttribute('width');
    clone.removeAttribute('height');
    return normalizedMarkup(clone);
  } catch (e) {
    return `crashed: ${String((e as Error)?.message ?? e).split('\n')[0]}`;
  } finally {
    cleanup();
  }
};

// The generated 400-node map alone takes seconds a render.
jest.setTimeout(120000);

describe('Minimum Label Size is off for every saved map in the upgrade corpus (#545)', () => {
  test('no corpus map saves the setting', () => {
    expect(manifest.length).toBeGreaterThan(90);
    const withIt = manifest.filter((e) => load(e)?.weathermap?.settings?.fontSizing?.minOnScreen !== undefined);
    expect(withIt.map((e) => e.id)).toEqual([]);
  });

  test.each(manifest.map((e) => [e.id, e] as const))(
    '%s: the map is drawn the same at every panel size',
    async (_id, entry) => {
      const options = load(entry);
      // One at a time: each render is cleaned up before the next.
      const markups: string[] = [];
      for (const [w, h] of SIZES) {
        markups.push(await mapAt(options, w, h));
      }
      // Compared as booleans: a failure names the map, not two long dumps.
      expect(markups.map((m) => m === markups[0])).toEqual(SIZES.map(() => true));
    }
  );

  // The control: with the minimum on, a map with labels is drawn differently
  // in the #720 panel. Maps without a drawn label (or without a map) stay the
  // same, so the bar is most maps, not all.
  test('control: with the minimum set, most maps change in a small panel', async () => {
    let changed = 0;
    let drawnMaps = 0;
    for (const entry of manifest) {
      const options = load(entry);
      const wm = options?.weathermap;
      // Hand-edited fontSizing that isn't an object ("fixed") is repaired on
      // load and can't carry the setting as saved; the 400-node map is slow.
      const fontSizing = wm?.settings?.fontSizing;
      if (!fontSizing || typeof fontSizing !== 'object' || Array.isArray(fontSizing) || wm.nodes?.length > 200) {
        continue;
      }
      const off = await mapAt(options, 400, 240);
      if (!off || off.startsWith('crashed')) {
        continue;
      }
      drawnMaps++;
      const on = structuredClone(options);
      on.weathermap.settings.fontSizing.minOnScreen = 9;
      if ((await mapAt(on, 400, 240)) !== off) {
        changed++;
      }
    }
    expect(drawnMaps).toBeGreaterThan(50);
    // 86 of the 89 when written.
    expect(changed / drawnMaps).toBeGreaterThan(0.9);
  });
});

// The minimum on: set on the map where its font sizes can carry it. A map
// without a map, or with hand-edited fontSizing that isn't an object, can't:
// it is drawn as it is either way.
const withMinimum = (options: Json): Json => {
  const fontSizing = options?.weathermap?.settings?.fontSizing;
  if (!fontSizing || typeof fontSizing !== 'object' || Array.isArray(fontSizing)) {
    return options;
  }
  const on = structuredClone(options);
  on.weathermap.settings.fontSizing.minOnScreen = 9;
  return on;
};

// The labels that overlap and are cut off as drawn, or null for no map.
const geometryAt = async (options: Json, width: number, height: number) => {
  try {
    const { container } = render(<WeathermapPanel {...panelProps(options, width, height)} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = container.querySelector('svg[id^="nw-"]') as SVGSVGElement | null;
    return svg ? overlapsAndClips(svg) : null;
  } finally {
    cleanup();
  }
};

describe('With Minimum Label Size on, no corpus map gains an overlap or a cut-off label (#545)', () => {
  const SMALL: Array<[number, number]> = [
    [150, 120],
    [400, 240],
  ];
  test.each(manifest.map((e) => [e.id, e] as const))(
    '%s: at 150 x 120 and 400 x 240, what overlaps or is cut off with it on also is with it off',
    async (_id, entry) => {
      const options = load(entry);
      for (const [w, h] of SMALL) {
        const off = await geometryAt(options, w, h);
        const on = await geometryAt(withMinimum(options), w, h);
        expect(on === null).toBe(off === null);
        if (off && on) {
          // Named by size, so a failure says where.
          expect({ size: `${w}x${h}`, overlaps: on.overlaps.filter((p) => !off.overlaps.includes(p)) }).toEqual({
            size: `${w}x${h}`,
            overlaps: [],
          });
          expect({ size: `${w}x${h}`, clipped: on.clipped.filter((k) => !off.clipped.includes(k)) }).toEqual({
            size: `${w}x${h}`,
            clipped: [],
          });
        }
      }
    }
  );
});
