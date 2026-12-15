// No label overlaps another, and none runs past the map's edge, on any saved
// map (#722): the saved maps of the upgrade corpus (src/test/upgrade-corpus) and
// every weathermap panel of the demo dashboards (testing/grafana/dashboards).
// Overlapping value pills, port labels on a pill (the #480 rule) and labels
// clipped at the edge were only ever caught by looking at screenshots.
//
// Each map is drawn once, as a viewer sees it, with the corpus data
// (upgradeCorpusData.ts). src/test/labelBoxes.ts reads every value pill and
// port label, and every node's box and icon, from the markup, and lists
// where two overlap by more than half a pixel and where the viewBox cuts one
// off. A failure names the map, the two labels, the overlap in px and where.
//
// Saved maps already have overlaps their users accepted, so this is a
// ratchet: src/test/label-overlap-baseline.json lists today's, per map. A new one
// fails; so does a listed one that is gone, so the list only gets shorter.
// To re-record it after a fix (or a change that moves labels on purpose,
// with the reason in the PR):
//
//   LABEL_OVERLAP_RECORD=1 npx jest src/labelOverlap.test.tsx --selectProjects unit
//
// Text widths: jsdom's canvas gives 1 px per character at any size, far
// narrower than any font. measureTextLikeABrowser makes it about 0.55 em per
// character, as WeathermapPanel.labelPlacement.test.tsx does, and the panel
// places its labels with the same widths the boxes are sized by.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { LabelProblem, labelProblems, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';

// Every saved map is drawn here, the 400-node generated one among them: with
// the label clearance step (#722) that one takes over a second on a fast
// machine and ran past the 5 s default of Jest on a loaded CI runner.
jest.setTimeout(120000);
measureTextLikeABrowser();

type Json = any;

const BASELINE = path.join(__dirname, 'test', 'label-overlap-baseline.json');
const RECORD = process.env.LABEL_OVERLAP_RECORD;

const DARK = createTheme({ colors: { mode: 'dark' } });

// The map's label problems, drawn as a viewer sees it.
const problemsOf = async (panel: Json): Promise<LabelProblem[]> => {
  // Many saved maps make the panel warn; that is the corpus suite's business.
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...savedMapProps(corpusOptions(panel), 1000, 700)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    return svg ? labelProblems(svg) : [];
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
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

test('the baseline names only maps that exist', () => {
  const names = new Set(all.map((m) => m.name));
  expect(all.length).toBeGreaterThan(94);
  expect(Object.keys(baseline).filter((k) => !names.has(k))).toEqual([]);
});

const px = (n: number) => `${n.toFixed(1)} px`;

test.each(all.map((m) => [m.name, m.panel] as const))('%s: no new label overlaps or clipping', async (name, panel) => {
  const found = await problemsOf(panel);
  if (RECORD) {
    recorded[name] = Object.fromEntries(found.map((p) => [p.key, Math.round(p.px * 10) / 10]));
    return;
  }
  const known = baseline[name] ?? {};
  const added = found.filter((p) => !(p.key in known));
  const gone = Object.keys(known).filter((k) => !found.some((p) => p.key === k));
  const lines = [
    ...added.map(
      (p) =>
        `NEW ${name}: ${p.key.endsWith(' clipped') ? p.key + ' by the map edge' : p.key} — ${px(p.px)}` +
        ` at (${Math.round(p.at.x)}, ${Math.round(p.at.y)})`
    ),
    ...gone.map(
      (k) =>
        `GONE ${name}: ${k} (${px(known[k])} in the baseline) no longer happens: remove it from` +
        ` src/test/label-overlap-baseline.json (or re-record it: see the top of src/labelOverlap.test.tsx)`
    ),
  ];
  if (lines.length > 0) {
    throw new Error(lines.join('\n'));
  }
});
