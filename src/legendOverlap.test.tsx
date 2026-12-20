// No legend is drawn over the map's content on any saved map (#722): not
// over a node (its box, where its label is drawn, or its icon), a value
// pill, a port label, a link's line, or the text of a demo background picture
// (the floor plan's room names, the racks' U numbers). The legends (the color scale, its
// stack of scale profile blocks or the compact bar, the status legend with
// its link types, and the animation legend) are laid over the map at a saved
// position, a percentage of the panel, at their own pixel size: one saved
// over a room box or a link was only ever caught by looking at screenshots.
// The panel now moves the color scale, the status legend and the animation
// legend off its nodes, links, value pills and port labels where there is a
// clear spot (#557, legendContent.ts), and this checks that it does, on
// every saved map; the stack, the compact bar and the text of a background
// picture it doesn't know of. The corner timestamp's text is checked too
// (#722): it moves along the bottom edge, off what the map draws.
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
// src/test/legend-overlap-baseline.json lists what theirs still cover (a
// picture's text; the legend of the generated 400-node map, which has no
// clear spot at 900 px and so stays where it was saved; and a color scale
// with only its unpainted padding over a port label, more than the gap from
// what it paints, which hides nothing and is not moved for it), and is a ratchet,
// as label-overlap-baseline.json is: a new overlap fails, and so does a
// listed one that is gone. The demo dashboards are ours, and have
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
import {
  LegendProblem,
  legendBoxes,
  legendProblems,
  mapContent,
  mapFit,
  panelContent,
  panelSizeAt,
} from './test/legendBoxes';
import { useLegendSpots } from 'legendPlacement';
import { MapContent } from 'legendContent';

// The legends keep clear of what the map draws (#557): the panel gives its
// legend placement (useLegendSpots) the map's content, and the placement
// moves a legend that covers some of it. jsdom lays nothing out, so the
// panel's own placement measures nothing and moves nothing here: the test
// places the legends instead (legendBoxes), with the content the panel gave,
// read from the call. So what is checked is the panel's own idea of its
// content against what it drew: the boxes below are read from the markup.
jest.mock('legendPlacement', () => {
  const actual = jest.requireActual('legendPlacement');
  return { ...actual, useLegendSpots: jest.fn(actual.useLegendSpots) };
});
const useLegendSpotsMock = useLegendSpots as jest.Mock;

// Every saved map is drawn here, the 400-node generated one among them: with
// the label clearance step (#722) that one takes over a second on a fast
// machine and ran past the 5 s default of Jest on a loaded CI runner.
jest.setTimeout(120000);
measureTextLikeABrowser();

type Json = any;

const BASELINE = path.join(__dirname, 'test', 'legend-overlap-baseline.json');
const RECORD = process.env.LEGEND_OVERLAP_RECORD;
// The browser widths the screenshot review is taken at.
const BROWSER_WIDTHS = [900, 1440];

const DARK = createTheme({ colors: { mode: 'dark' } });
// The gap the panel places the legends and the timestamp with, from each
// other and from what the map draws (useLegendSpots in WeathermapPanel.tsx).
const GAP = DARK.spacing.gridSize / 2;
// The corner timestamp's padding round its text, theme.spacing(0.625, 1.25).
const STAMP_PADDING = { x: DARK.spacing.gridSize * 1.25, y: DARK.spacing.gridSize * 0.625 };

// A legend the panel moves off the map's content: `<width>px: <legend>`, how
// far in px, and whether the markup says it covered any of the map before.
interface LegendMove {
  key: string;
  by: number;
  covered: boolean;
}

// What the map's legends cover at each browser width, keyed `<width>px:
// <legend> × <what>`, and the legends the map's content moved.
const problemsOf = async (panel: Json): Promise<{ problems: LegendProblem[]; moves: LegendMove[] }> => {
  const out: LegendProblem[] = [];
  const moves: LegendMove[] = [];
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
        const fit = mapFit(svg, size, timeline);
        // What the last render gave its legend placement to keep clear of.
        const given: (() => MapContent | undefined) | undefined = useLegendSpotsMock.mock.calls.at(-1)?.[6];
        const drawn = given?.();
        const content = drawn && panelContent(drawn, mapFit(svg, size, false), fit);
        const shown = mapContent(svg);
        const legends = legendBoxes(wrapper, size, content);
        legendProblems(shown, legends, fit).forEach((p) => out.push({ ...p, key: `${browser}px: ${p.key}` }));
        // Against where each legend goes with no content to keep clear of.
        legendBoxes(wrapper, size).forEach((before, i) => {
          const by = Math.hypot(legends[i].box.left - before.box.left, legends[i].box.top - before.box.top);
          if (by > 0.01) {
            // The timestamp moves for content nearer its box, its padding
            // round its text included, than the gap, too (#722): what that
            // covered.
            const near =
              before.name === 'timestamp'
                ? {
                    ...before,
                    box: {
                      left: before.box.left - STAMP_PADDING.x - GAP,
                      top: before.box.top - STAMP_PADDING.y - GAP,
                      width: before.box.width + 2 * (STAMP_PADDING.x + GAP),
                      height: before.box.height + 2 * (STAMP_PADDING.y + GAP),
                    },
                  }
                : before;
            const covered = legendProblems(shown, [near], fit).length > 0;
            moves.push({ key: `${browser}px: ${before.name}`, by, covered });
          }
        });
      }
    } finally {
      // The calls hold each render's content, and with it the render.
      useLegendSpotsMock.mockClear();
      cleanup();
      quiet.forEach((s) => s.mockRestore());
    }
  }
  return { problems: out, moves };
};

// The saved maps on which this build moves a legend off the map's content
// (#557), and how far, in px. The upgrade corpus (upgradeCorpusSuite.tsx)
// can't list them among its CHANGES: it draws under jsdom, where the panel
// lays nothing out and so places no legend. They are declared here instead,
// and checked the same way: a legend that moves on a saved map not listed,
// by another distance, or not at all where it is listed, fails; and so does
// one that moves where the markup shows it covered none of the map, on any
// saved map: a legend that is clear stays exactly where it was saved.
//
// Each of these legends is the color scale at its default spot, the panel's
// top-left corner (the status legend on rack-interactive), over the map's
// first nodes on a 850 px wide panel. What each covered is what this change
// took out of legend-overlap-baseline.json. The far ones have nothing nearer:
// units-unusual is fourteen level links, the legend over five of them, with
// room only past their right ends; scale-unsorted-duplicates and multihop
// have a link running up and right from under the legend's bottom corner.
// On malformed-positions and the three BGP maps the distances are the ones
// since #722: the value labels of their parallel links are drawn beside each
// other there, not on top of each other, and the legend keeps clear of the
// labels where they are drawn. On scale-unsorted-duplicates the color scale
// had only its unpainted padding over core-1, but what it paints 0.2 px from
// the node, wedged against it; since #722 what a scale paints keeps the gap
// too, and the nearest spot clear of the map is across it.
const MOVED: Record<string, Record<string, number>> = {
  'corpus/malformed-positions': { '900px: color scale': 174.4, '1440px: color scale': 67.4 },
  'corpus/scale-unsorted-duplicates': { '900px: color scale': 510.3 },
  'corpus/units-unusual': { '900px: color scale': 706.2 },
  'corpus/v1.5.12-rack-interactive': { '900px: status legend': 20.2 },
  'corpus/v1.6.0-bgp-neighbor-map.example': { '900px: color scale': 236.4 },
  'corpus/v1.6.0-bgp-neighbors': { '900px: color scale': 236.4 },
  'corpus/v1.7.0-bgp-neighbors': { '900px: color scale': 264.6 },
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
  expect(Object.keys(MOVED).filter((k) => !names.has(k))).toEqual([]);
  // Demo legends are fixed in their generators, never recorded.
  expect(Object.keys(baseline).filter((k) => !k.startsWith('corpus/'))).toEqual([]);
});

const px = (n: number) => `${n.toFixed(1)} px`;

test.each(all.map((m) => [m.name, m.panel] as const))('%s: no legend over the map', async (name, panel) => {
  const { problems: found, moves } = await problemsOf(panel);
  // A legend moves only off content it covered, and only where declared.
  const declared = MOVED[name] ?? {};
  const moved = [
    ...moves
      .filter((m) => !m.covered)
      .map((m) => `MOVED ${name}: ${m.key} moved ${px(m.by)}, and covered none of the map where it was`),
    ...moves
      .filter((m) => !(Math.abs((declared[m.key] ?? Infinity) - m.by) <= 0.5))
      .map(
        (m) =>
          `MOVED ${name}: ${m.key} moved ${px(m.by)}` +
          (m.key in declared ? `, not the ${px(declared[m.key])} declared` : ', which MOVED does not declare') +
          ' (see MOVED in src/legendOverlap.test.tsx)'
      ),
    ...Object.keys(declared)
      .filter((k) => !moves.some((m) => m.key === k))
      .map((k) => `STAYED ${name}: ${k} no longer moves: remove it from MOVED in src/legendOverlap.test.tsx`),
  ];
  if (moved.length > 0) {
    throw new Error(moved.join('\n'));
  }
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

// The corner timestamp is checked as the legends are (#722): its text, where
// the panel moves it, covers none of the map. No saved map at its own size
// has it nearer than the gap to anything, so none of them moves it; the IX
// peering demo on a dashboard of smaller panels did. At a third of the
// width it lay over the bottom link, NW-BR2 to CLOUDNINE, and that node's
// label; it now goes along the bottom edge, clear of them. Only the
// timestamp is checked at these sizes: on so small a panel the compact
// legend docks itself by a layout jsdom doesn't have.
describe('the corner timestamp keeps clear of the map on smaller panels (#722)', () => {
  const ix = all.find((m) => m.name === 'demo/wm-ix-peering.json')!;
  test.each([
    ['a third', { w: 8, h: 10 }],
    ['half', { w: 12, h: 12 }],
  ])('IX peering at %s of the width: the timestamp covers none of it', async (_, gridPos) => {
    const { problems, moves } = await problemsOf({ ...ix.panel, gridPos });
    expect(problems.filter((p) => / timestamp × /.test(p.key)).map((p) => p.key)).toEqual([]);
    // Where it moved, it was nearer than the gap to some of the map.
    expect(moves.filter((m) => m.key.endsWith(': timestamp') && !m.covered)).toEqual([]);
    // At a third of a 1440 px window it moves; on a 900 px one the map is
    // drawn smaller, clear of its corner, and it stays.
    if (gridPos.w === 8) {
      expect(moves.filter((m) => m.key.endsWith(': timestamp')).map((m) => m.key)).toEqual(['1440px: timestamp']);
    }
  });
});
