// The short cuts of the label growth (#722, growthShortCuts) change nothing
// the panel draws: maps drawn with Minimum Label Size, with them and without,
// come out the same, in two panel sizes one after the other. Random maps of
// two kinds, crowded ones among them, and the saved maps (savedMaps.ts).
// What the panel's own `place` functions say is held to what the growth takes
// it to mean (NO_ROOM, lookReach), which generated layouts do not have:
// labelGrowth.shortCuts.test.ts, which holds the growth itself.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { PanelProps } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { growthShortCuts } from './labelGrowth';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { randomMap, randomMapProps } from './test/randomMaps';
import { randomMap as smallMap } from './test/smallRandomMaps';
import { measureTextLikeABrowser } from './test/labelBoxes';
import { stripSvgIdPrefix } from './test/renderSnapshot';

// Text measured as a browser does, so a larger font makes a wider label.
measureTextLikeABrowser();

type Props = PanelProps<SimpleOptions>;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// The map as drawn, first at its own size and then in a smaller panel.
const drawn = async (props: Props, on: boolean): Promise<string[]> => {
  growthShortCuts.on = on;
  try {
    let view!: ReturnType<typeof render>;
    const markup = () => {
      const map = view.container.querySelector('svg[id^="nw-"]');
      return stripSvgIdPrefix(map?.innerHTML ?? '').replace(UUID, 'id');
    };
    await act(async () => {
      view = render(<WeathermapPanel {...props} />);
    });
    const first = markup();
    await act(async () => {
      view.rerender(<WeathermapPanel {...props} width={props.width * 0.8} height={props.height * 0.85} />);
    });
    return [first, markup()];
  } finally {
    growthShortCuts.on = true;
    cleanup();
  }
};

// The font sizes of the texts of a map: more than one of a kind once labels grow.
const fontSizes = (markup: string) => new Set(markup.match(/font-size[:=]"?\s*[\d.]+/g) ?? []).size;

const sameBothWays = async (make: () => Props) => {
  const without = await drawn(make(), false);
  const withThem = await drawn(make(), true);
  expect(without[0]).not.toBe('');
  expect(withThem).toEqual(without);
  return fontSizes(without[0]);
};

const SEEDS = Array.from({ length: 20 }, (_, k) => k + 1);

describe('the short cuts of the label growth change nothing drawn (#722)', () => {
  test('on random maps', async () => {
    let grew = 0;
    for (const seed of SEEDS) {
      const min = [6, 9, 12, 16][seed % 4];
      const mixed = await sameBothWays(() => {
        const map = randomMap(seed, seed % 3 === 0 ? { nodes: [15, 30], area: [1400, 900] } : {});
        map.settings.fontSizing.minOnScreen = min;
        return randomMapProps(map, 700 - (seed % 5) * 90, 460 - (seed % 5) * 60);
      });
      grew += mixed > 3 ? 1 : 0;
    }
    // Most of them have labels grown to different sizes: held by something.
    expect(grew).toBeGreaterThan(SEEDS.length / 2);
  }, 60_000);

  test('on small crowded maps with port labels', async () => {
    for (const seed of SEEDS) {
      await sameBothWays(() => {
        const minOnScreen = [6, 9, 12, 16][seed % 4];
        const map = smallMap(seed, { dense: seed % 2 === 0, ports: seed % 3 !== 0, minOnScreen });
        return randomMapProps(map, 700 - (seed % 4) * 110, 420 - (seed % 4) * 60);
      });
    }
  }, 60_000);

  // The saved maps with settings to add the minimum to, each once: the demo
  // dashboards draw many of them again for another data source. Not the
  // 400-node one, which takes as long without the short cuts as all the rest.
  const seen = new Set<string>();
  const saved = savedMaps().flatMap(({ name, panel }): Array<[string, () => Props]> => {
    const map = corpusOptions(panel)?.weathermap;
    if (!map?.settings || name === 'corpus/huge-generated-400x600') {
      return [];
    }
    const drawing = JSON.stringify([map.nodes, map.links?.length, map.settings.panel]);
    if (seen.has(drawing)) {
      return [];
    }
    seen.add(drawing);
    const make = () => {
      const options = JSON.parse(JSON.stringify(corpusOptions(panel)));
      const settings = options.weathermap.settings;
      settings.fontSizing = { ...settings.fontSizing, minOnScreen: 9 };
      return savedMapProps(options, 700, 420);
    };
    return [[name, make]];
  });
  test.each([0, 1, 2])(
    'on the saved maps, part %i of 0 to 2',
    async (part) => {
      // Some of them are broken on purpose, and say so.
      const quiet = (['error', 'warn'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
      expect(saved.length).toBeGreaterThan(50);
      try {
        for (const [name, make] of saved.filter((_, k) => k % 3 === part)) {
          const [without, withThem] = [await drawn(make(), false), await drawn(make(), true)];
          expect({ name, drawn: withThem }).toEqual({ name, drawn: without });
        }
      } finally {
        quiet.forEach((spy) => spy.mockRestore());
      }
    },
    60_000
  );
});
