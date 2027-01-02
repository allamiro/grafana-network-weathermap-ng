// Minimum Label Size cuts no port label off from its line on a map drawn from
// a seed (#722). A port label is bare text, read with the line it is by and
// with what lies between the two: a value label between them is read as the
// port label's (test/labelBoxes, portLabelLines). Growing labels must not put
// one there, nor take a port label to where another link's line is as near
// it as its own, where the map has neither with the option off. The saved
// maps are held to that by labelGrowthNoWorse.test.tsx; these are the maps it
// came up on: small maps of a few nodes, sparse and crowded, with port labels
// on most of them, drawn at full size and in a small panel, and with every
// Label Offset past the end of its link, where a value label lies off its line
// and may be nearer another link's line than its own.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { mapSvg, measureTextLikeABrowser, PortLabelLine, portLabelLines, TOLERANCE_PX } from './test/labelBoxes';
import { hiddenOwnMarks } from './test/labelGeometry';
import { randomMap, randomMapProps, RandomMapOptions } from './test/smallRandomMaps';

jest.setTimeout(600000);
measureTextLikeABrowser();

const DARK = createTheme({ colors: { mode: 'dark' } });
const SIZES: Array<[number, number]> = [
  [1000, 700],
  [400, 240],
];

const drawn = async (seed: number, opts: RandomMapOptions, width: number, height: number) => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...randomMapProps(randomMap(seed, opts), width, height)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    return mapSvg(container)?.cloneNode(true) as SVGSVGElement | undefined;
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

// The port labels, each with the link it has in `laidOut`, the map drawn with
// the option off: where it is laid out, its point is on its own link.
const portsOf = async (
  seed: number,
  opts: RandomMapOptions,
  width: number,
  height: number,
  laidOut?: PortLabelLine[] | null
) => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...randomMapProps(randomMap(seed, opts), width, height)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    return svg ? portLabelLines(svg, laidOut ? new Map(laidOut.map((l) => [l.key, l.link])) : undefined) : null;
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

// Every seed of `seeds`, sparse and crowded, at both sizes: the port labels
// the option cuts off from their line, or takes astray, and how many port
// labels it drew and grew.
const sweep = async (seeds: number, labelOffsets?: RandomMapOptions['labelOffsets']) => {
  const wrong: string[] = [];
  const totals = { maps: 0, ports: 0, cutOffOff: 0 };
  for (let seed = 0; seed < seeds; seed++) {
    for (const dense of [false, true]) {
      for (const [width, height] of SIZES) {
        const opts = { dense, ports: seed % 3 !== 1, labelOffsets };
        const off = await portsOf(seed, opts, width, height);
        const on = await portsOf(seed, { ...opts, minOnScreen: 9 }, width, height, off);
        const where = `seed ${seed} ${dense ? 'crowded' : 'sparse'} ${width}x${height}`;
        if (!off || !on) {
          wrong.push(`${where}: not drawn`);
          continue;
        }
        totals.maps++;
        totals.ports += on.length;
        const was = new Map(off.map((l): [string, PortLabelLine] => [l.key, l]));
        on.forEach((l) => {
          const before = was.get(l.key);
          if (!before) {
            wrong.push(`${where}: ${l.key} is not drawn with the option off`);
            return;
          }
          totals.cutOffOff += before.between > TOLERANCE_PX ? 1 : 0;
          if (l.between > TOLERANCE_PX && !(before.between > TOLERANCE_PX)) {
            wrong.push(`${where}: ${l.key} cut off from its line, ${l.between.toFixed(2)} deep`);
          }
          if (!(l.own < l.other) && before.own < before.other) {
            wrong.push(`${where}: ${l.key} nearer another link's line than its own`);
          }
        });
      }
    }
  }
  return { wrong, totals };
};

describe('Minimum Label Size cuts no port label off from its line on a random map (#722)', () => {
  test('300 seeds, each Label Offset from 20 to 100', async () => {
    const { wrong, totals } = await sweep(300);
    expect(wrong).toEqual([]);
    // The guard: the maps have port labels, and some cut off already.
    expect(totals.maps).toBe(1200);
    expect(totals.ports).toBeGreaterThan(3000);
    expect(totals.cutOffOff).toBeGreaterThan(0);
  });

  // A value label laid out past its link's end may be nearer another link's
  // line than its own: read with that link, it is in the way of its own
  // link's port labels as another link's is.
  test('225 seeds, each Label Offset from 101 to 300', async () => {
    const { wrong, totals } = await sweep(225, { from: 101, to: 300 });
    expect(wrong).toEqual([]);
    expect(totals.maps).toBe(900);
    expect(totals.ports).toBeGreaterThan(2000);
    expect(totals.cutOffOff).toBeGreaterThan(0);
  });
});

// Grown, a link's value labels leave a piece of its line showing, as long as
// an arrowhead or 6 px, wherever they do with the option off (#722;
// hiddenOwnMarks). On these maps a link through a VIA point has its
// arrowheads on its last piece, from the VIA point to its node: that piece
// is held to it too.
describe("Minimum Label Size leaves a link's line showing on a random map (#722)", () => {
  test('150 seeds, sparse and crowded, at full size and in a small panel', async () => {
    const wrong: string[] = [];
    let maps = 0;
    for (let seed = 0; seed < 150; seed++) {
      for (const dense of [false, true]) {
        for (const [width, height] of SIZES) {
          const opts = { dense, ports: seed % 3 !== 1 };
          const off = await drawn(seed, opts, width, height);
          const on = await drawn(seed, { ...opts, minOnScreen: 9 }, width, height);
          const where = `seed ${seed} ${dense ? 'crowded' : 'sparse'} ${width}x${height}`;
          if (!off || !on) {
            wrong.push(`${where}: not drawn`);
            continue;
          }
          maps++;
          hiddenOwnMarks(on, off).forEach((problem) => wrong.push(`${where}: ${problem}`));
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(maps).toBe(600);
  });
});
