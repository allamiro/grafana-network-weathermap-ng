// With Minimum Label Size on, a port label grows no further onto another
// segment of its own link than main 873edfcd let it (#722).
//
// Since #778 the clearance step keeps a port label clear of its link's other
// segments, past its VIA points, as of another link's lines: the next one
// runs on another way and can cross it. Growth now keeps to that too: such
// a segment is in a growing port label's way, and a label grown nearer it
// than its own line is read with it, as with another link's. On the seeded
// random maps with VIA points (300 of them, drawn with the option on), no
// port label ends deeper in another segment of its own link than on main,
// or than laid out with the option off; and no more of them are in one.
// Main's depths (the deeper of on and off) and its count are recorded in
// src/test/min-label-size-via-segments-main.json.
//
// To record them again: put main's src/WeathermapPanel.tsx in src under
// another name (with the labelGrowth.ts and labelClearance.ts it imports,
// renamed and its imports changed to match) and run
//
//   MIN_LABEL_SIZE_VIA_RECORD=./<that file> npx jest --selectProjects unit \
//     --testPathPatterns minLabelSize.viaSegments
import React from 'react';
import fs from 'fs';
import path from 'path';
import { createTheme, ThemeContext } from '@grafana/data';
import { act, cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { randomMap, randomMapProps } from './test/randomMaps';
import { crossedByOwnLink, mapSvg, measureTextLikeABrowser, strayOnOwnLink } from './test/labelBoxes';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
jest.setTimeout(300000);
measureTextLikeABrowser();
const DARK = createTheme({ colors: { mode: 'dark' } });

type Json = any;
const SEEDS = 300;
const BASELINE = path.join(__dirname, 'test', 'min-label-size-via-segments-main.json');
const RECORD = process.env.MIN_LABEL_SIZE_VIA_RECORD;

// The port labels another segment of their own link runs through on seed
// `seed`'s map, and how deep; and those read with another segment of it.
const drawnOn = async (
  Panel: React.ComponentType<Json>,
  seed: number,
  on: boolean
): Promise<{ crossed: Record<string, number>; strays: string[] }> => {
  const wm = randomMap(seed, { via: 0.25 });
  if (on) {
    wm.settings.fontSizing.minOnScreen = 9;
  }
  const { container } = render(
    <ThemeContext.Provider value={DARK}>
      <Panel {...randomMapProps(wm)} />
    </ThemeContext.Provider>
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const svg = mapSvg(container);
  const drawn = { crossed: svg ? crossedByOwnLink(svg).crossed : {}, strays: svg ? strayOnOwnLink(svg) : [] };
  cleanup();
  return drawn;
};

const quietly = async <T,>(run: () => Promise<T>): Promise<T> => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    return await run();
  } finally {
    quiet.forEach((s) => s.mockRestore());
  }
};

if (RECORD) {
  test('record main', async () => {
    const Main = require(RECORD).WeathermapPanel as React.ComponentType<Json>;
    const depths: Record<string, Record<string, number>> = {};
    let count = 0;
    await quietly(async () => {
      for (let seed = 0; seed < SEEDS; seed++) {
        const [on, off] = [(await drawnOn(Main, seed, true)).crossed, (await drawnOn(Main, seed, false)).crossed];
        count += Object.keys(on).length;
        const deepest: Record<string, number> = {};
        new Set([...Object.keys(on), ...Object.keys(off)]).forEach(
          (key) => (deepest[key] = Math.round(Math.max(on[key] ?? 0, off[key] ?? 0) * 100) / 100)
        );
        if (Object.keys(deepest).length > 0) {
          depths[seed] = deepest;
        }
      }
    });
    fs.writeFileSync(BASELINE, JSON.stringify({ count, depths }, null, 2) + '\n');
  });
} else {
  const main: { count: number; depths: Record<string, Record<string, number>> } = JSON.parse(
    fs.readFileSync(BASELINE, 'utf8')
  );

  test('random maps with VIA points, the option on: no port label deeper in another segment of its own link than on main (#722)', async () => {
    const deeper: string[] = [];
    let count = 0;
    await quietly(async () => {
      for (let seed = 0; seed < SEEDS; seed++) {
        const { crossed } = await drawnOn(WeathermapPanel, seed, true);
        count += Object.keys(crossed).length;
        Object.entries(crossed).forEach(([key, depth]) => {
          const most = main.depths[seed]?.[key] ?? 0;
          if (depth > most + 0.05) {
            deeper.push(`seed ${seed} ${key}: ${depth.toFixed(2)} (main ${most})`);
          }
        });
      }
    });
    expect(deeper).toEqual([]);
    expect(count).toBeLessThanOrEqual(main.count);
    // Guard: the maps have port labels across another segment of their own link.
    expect(main.count).toBeGreaterThan(50);
  });

  // A port label that grows is not read with another segment of its own
  // link (strayOnOwnLink) where it was not as laid out, with the option off.
  test('random maps with VIA points, the option on: no port label read with another segment of its own link that was not as laid out (#722)', async () => {
    const strays: string[] = [];
    let laidOut = 0;
    await quietly(async () => {
      for (let seed = 0; seed < SEEDS; seed++) {
        const [on, off] = [await drawnOn(WeathermapPanel, seed, true), await drawnOn(WeathermapPanel, seed, false)];
        laidOut += off.strays.length;
        on.strays.filter((key) => !off.strays.includes(key)).forEach((key) => strays.push(`seed ${seed} ${key}`));
      }
    });
    expect(strays).toEqual([]);
    // Guard: some are laid out so.
    expect(laidOut).toBeGreaterThan(50);
  });
}
