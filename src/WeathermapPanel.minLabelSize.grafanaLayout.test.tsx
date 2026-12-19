// Minimum Label Size on a demo map laid out as Grafana lays it out in Chrome
// (#722): the layer visibility demo, in the panel a 900 and a 1440 px wide
// browser give it (panelSizeAt), with text measured in Helvetica's widths, as
// Chrome measures the panel's sans-serif. The 0.55 em a character the other
// tests measure with makes most labels wider, and the map is laid out another
// way there: the port labels below did not reach 9 px with the option on even
// before #722, and the sweeps compare a map drawn with the option on to the
// map drawn with it off, where a label held at its own size is no worse off.
// Here each is held to the size it has room for in Grafana.
//
// - A port label beside a value label that has no room to grow still grows,
//   as far as it has room: it is held within EVEN_SPREAD of that value label
//   only while that grows (labelGrowth.ts, `under`).
// - A port label laid out nearer another link's line than its own moves off
//   a value label only when it meets it. Moved off one it does not meet, it
//   would be further from its own line, which it may not be (readWithItsLink),
//   and would not grow at all.
// - A value label whose own port label has nowhere readable to move to moves
//   on along its link past it, as it does with the option off, and grows.
//
// And nothing grown covers what it must leave showing (growthProblems), or
// another label.
import React from 'react';
import { act, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { panelSizeAt } from './test/legendBoxes';
import {
  DrawnLabel,
  drawnLabels,
  growthProblems,
  helveticaWidth,
  measureTextLikeABrowser,
  overlapsAndClips,
  screenPixel,
} from './test/labelGeometry';
import { EVEN_SPREAD } from './labelGrowth';

jest.setTimeout(60000);
measureTextLikeABrowser(helveticaWidth, 0.72);

type Json = any;
const MIN = 9;

const drawn = async (browser: number, min: number | undefined): Promise<SVGSVGElement> => {
  const panel: Json = savedMaps().find((m) => m.name === 'demo/wm-layer-visibility.json')!.panel;
  const options = JSON.parse(JSON.stringify(corpusOptions(panel)));
  if (min === undefined) {
    delete options.weathermap.settings.fontSizing.minOnScreen;
  } else {
    options.weathermap.settings.fontSizing.minOnScreen = min;
  }
  const { width, height } = panelSizeAt(browser, panel.gridPos, Boolean(panel.title));
  const { container } = render(<WeathermapPanel {...savedMapProps(options, width, height)} />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
};

interface Drawing {
  on: SVGSVGElement;
  off: SVGSVGElement;
  // A label's size in screen px with the option on and off, by its text: the nth drawn.
  px: (kind: 'value' | 'port', text: string, nth?: number) => { on: number; off: number };
}

const drawing = async (browser: number): Promise<Drawing> => {
  const off = await drawn(browser, undefined);
  const on = await drawn(browser, MIN);
  const pixel = screenPixel(on);
  const find = (labels: DrawnLabel[], kind: string, text: string, nth: number) => {
    const found = labels.filter((l) => l.key.startsWith(`${kind}:`) && l.text === text)[nth];
    expect(found).toBeDefined();
    return found.fs / pixel;
  };
  return {
    on,
    off,
    px: (kind, text, nth = 0) => ({
      on: find(drawnLabels(on), kind, text, nth),
      off: find(drawnLabels(off), kind, text, nth),
    }),
  };
};

describe('Minimum Label Size on the layer visibility demo, laid out as in Grafana (#722)', () => {
  // The value labels at the ends of these links are laid out over their own
  // arrowheads, and grow there no deeper (#722); 670.0 Mb/s has no room.
  // The port labels beside them grow on past 1.25 times them (EVEN_SPREAD):
  // eth1 and Gi1/0/8 to their size on main. Ge0/1, beside 984.0 Mb/s, is
  // held by its node at 7 px in these widths (8.7 on main); in Grafana's
  // own it reaches 9.
  test('at 900 px, value labels grow over their own arrowheads, and port labels beside them past 1.25 times them', async () => {
    const d = await drawing(900);
    ['984.0  Mb/s', '670.0  Mb/s', '382.0  Mb/s', '37.0  Mb/s'].forEach((text) => {
      const { on, off } = d.px('value', text);
      expect(on).toBeGreaterThanOrEqual(off - 1e-9);
    });
    expect(d.px('value', '382.0  Mb/s').on).toBeGreaterThan(7);
    [d.px('port', 'eth1'), d.px('port', 'Gi1/0/8'), d.px('port', 'Gi1/0/8', 1)].forEach(({ on, off }) =>
      expect(on).toBeGreaterThan(off * EVEN_SPREAD + 0.1)
    );
  });

  test('at 1440 px, eth1, laid out near another link, and the value label 956.0 Mb/s, past its own port label, reach 9 px', async () => {
    const d = await drawing(1440);
    expect(d.px('port', 'eth1').on).toBeGreaterThanOrEqual(MIN);
    expect(d.px('value', '956.0  Mb/s').on).toBeGreaterThanOrEqual(MIN);
    // Its link's other value label grows with it.
    expect(d.px('value', '165.0  Mb/s').on).toBeGreaterThanOrEqual(MIN);
  });

  test.each([900, 1440])(
    'at %i px, nothing grown covers what it must leave showing, or another label',
    async (browser) => {
      const d = await drawing(browser);
      expect(growthProblems(d.on, d.off)).toEqual([]);
      expect(overlapsAndClips(d.on)).toEqual({ overlaps: [], clipped: [] });
    }
  );
});
