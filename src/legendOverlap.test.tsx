// No legend is drawn over the map's content on any saved map (#722): not
// over a node (its box, where its label is drawn, or its icon), a value
// pill, a port label, a link's line, or the text of a demo background picture
// (the floor plan's room names, the racks' U numbers). The legends (the color scale, its
// stack of scale profile blocks or the compact bar, the status legend with
// its link types, and the animation legend) are laid over the map at a saved
// position, a percentage of the panel, at their own pixel size, and nothing
// in the panel keeps them off the map's content: one saved over a room box
// or a link was only ever caught by looking at screenshots.
//
// The maps: the upgrade corpus and every weathermap panel of the demo
// dashboards (src/test/savedMaps.ts), each drawn as a viewer sees it at the
// panel size its gridPos gives in a browser window 900 px and 1440 px wide,
// the two widths the screenshot review is taken at (panelSizeAt in
// src/test/legendBoxes.ts has the formula; a corpus map, saved without a
// gridPos, is a full-width panel 20 rows high). src/test/legendBoxes.ts
// works out where each legend shows, as the browser lays it out and the
// panel places it, and lists what it covers by more than half a pixel. A
// failure names the map, the width, the legend, what it covers, by how many
// px (for a link, how much of its line) and where, in map units.
//
// The corpus maps are users' saved maps, with legends their users placed:
// src/test/legend-overlap-baseline.json lists what theirs cover today, and
// is a ratchet, as label-overlap-baseline.json is: a new overlap fails, and
// so does a listed one that is gone. The demo dashboards are ours, and have
// none listed: a demo legend over its map is fixed in the demo's generator
// (testing/scripts), never recorded. To re-record after a change that moves
// legends on purpose (with the reason in the PR):
//
//   LEGEND_OVERLAP_RECORD=1 npx jest src/legendOverlap.test.tsx --selectProjects unit
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { LegendProblem, legendBoxes, legendProblems, mapContent, mapFit, panelSizeAt } from './test/legendBoxes';

measureTextLikeABrowser();

type Json = any;

const BASELINE = path.join(__dirname, 'test', 'legend-overlap-baseline.json');
const RECORD = process.env.LEGEND_OVERLAP_RECORD;
// The browser widths the screenshot review is taken at.
const BROWSER_WIDTHS = [900, 1440];

const DARK = createTheme({ colors: { mode: 'dark' } });

// What the map's legends cover at each browser width, keyed `<width>px: <legend> × <what>`.
const problemsOf = async (panel: Json): Promise<LegendProblem[]> => {
  const out: LegendProblem[] = [];
  for (const browser of BROWSER_WIDTHS) {
    const size = panelSizeAt(browser, panel.gridPos, Boolean(panel.title));
    // Many saved maps make the panel warn; that is the corpus suite's business.
    const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    try {
      const { container } = render(
        <ThemeContext.Provider value={DARK}>
          <WeathermapPanel {...savedMapProps(corpusOptions(panel), size.width, size.height)} />
        </ThemeContext.Provider>
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      const svg = mapSvg(container);
      const wrapper = svg?.parentElement;
      if (svg && wrapper) {
        const timeline = wrapper.querySelector('[data-testid="weathermap-timeline"]') !== null;
        legendProblems(mapContent(svg), legendBoxes(wrapper, size), mapFit(svg, size, timeline)).forEach((p) =>
          out.push({ ...p, key: `${browser}px: ${p.key}` })
        );
      }
    } finally {
      cleanup();
      quiet.forEach((s) => s.mockRestore());
    }
  }
  return out;
};

// map -> problem key -> px, as recorded
type Baseline = Record<string, Record<string, number>>;
const baseline: Baseline = RECORD ? {} : JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const recorded: Baseline = {};

const all = savedMaps();

afterAll(() => {
  if (RECORD) {
    const out = Object.fromEntries(
      Object.keys(recorded)
        .sort()
        .filter((k) => Object.keys(recorded[k]).length > 0)
        .map((k) => [k, recorded[k]])
    );
    fs.writeFileSync(BASELINE, JSON.stringify(out, null, 2) + '\n');
  }
});

test('the baseline names only corpus maps that exist', () => {
  const names = new Set(all.map((m) => m.name));
  expect(all.length).toBeGreaterThan(94);
  expect(Object.keys(baseline).filter((k) => !names.has(k))).toEqual([]);
  // Demo legends are fixed in their generators, never recorded.
  expect(Object.keys(baseline).filter((k) => !k.startsWith('corpus/'))).toEqual([]);
});

const px = (n: number) => `${n.toFixed(1)} px`;

test.each(all.map((m) => [m.name, m.panel] as const))('%s: no legend over the map', async (name, panel) => {
  const found = await problemsOf(panel);
  if (RECORD) {
    if (name.startsWith('corpus/')) {
      recorded[name] = Object.fromEntries(found.map((p) => [p.key, Math.round(p.px * 10) / 10]));
      return;
    }
  }
  const known = baseline[name] ?? {};
  const added = found.filter((p) => !(p.key in known));
  const gone = Object.keys(known).filter((k) => !found.some((p) => p.key === k));
  const lines = [
    ...added.map(
      (p) =>
        `NEW ${name}: ${p.key} — ${px(p.px)}${p.key.includes(' × link ') ? ' of its line' : ''}` +
        ` at (${Math.round(p.at.x)}, ${Math.round(p.at.y)}) in map units`
    ),
    ...gone.map(
      (k) =>
        `GONE ${name}: ${k} (${px(known[k])} in the baseline) no longer happens: remove it from` +
        ` src/test/legend-overlap-baseline.json (or re-record it: see the top of src/legendOverlap.test.tsx)`
    ),
  ];
  if (lines.length > 0) {
    throw new Error(lines.join('\n'));
  }
});
