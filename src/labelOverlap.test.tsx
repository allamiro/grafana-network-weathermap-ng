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
import { createTheme, LoadingState, PanelProps, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusFrames, TIME_RANGE } from './test/upgradeCorpusHarness';
import { corpusOptions, replaceVariables } from './test/upgradeCorpusData';
import { LabelProblem, labelProblems, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';

measureTextLikeABrowser();

type Json = any;

const BASELINE = path.join(__dirname, 'test', 'label-overlap-baseline.json');
const CORPUS = path.join(__dirname, 'test', 'upgrade-corpus');
const DEMOS = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards');
const RECORD = process.env.LABEL_OVERLAP_RECORD;

// Every map: `corpus/<id>`, and `demo/<file>` (`demo/<file>#<panel id>` when a
// dashboard has more than one weathermap panel).
const maps = (): Array<{ name: string; panel: Json }> => {
  const out: Array<{ name: string; panel: Json }> = [];
  const manifest: Array<{ id: string; file: string }> = JSON.parse(
    fs.readFileSync(path.join(CORPUS, 'manifest.json'), 'utf8')
  );
  manifest.forEach((e) =>
    out.push({ name: `corpus/${e.id}`, panel: JSON.parse(fs.readFileSync(path.join(CORPUS, e.file), 'utf8')) })
  );
  fs.readdirSync(DEMOS)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .forEach((file) => {
      const all: Json[] = [];
      const walk = (p: Json) =>
        (p.panels ?? []).forEach((c: Json) => {
          all.push(c);
          walk(c);
        });
      walk(JSON.parse(fs.readFileSync(path.join(DEMOS, file), 'utf8')));
      const panels = all.filter((p) => p.type === 'tamirsuliman-weathermap-panel' && p.options?.weathermap);
      panels.forEach((p) => out.push({ name: panels.length > 1 ? `demo/${file}#${p.id}` : `demo/${file}`, panel: p }));
    });
  return out;
};

const panelProps = (options: Json) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: corpusFrames(options.weathermap), timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options,
    fieldConfig: { defaults: {}, overrides: [] },
    width: 1000,
    height: 700,
    title: 'labels',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: () => {},
    onFieldConfigChange: () => {},
    onChangeTimeRange: () => {},
    eventBus: { publish: () => {}, subscribe: () => ({ unsubscribe: () => {} }), getStream: () => {} },
  }) as unknown as PanelProps<Json>;

const DARK = createTheme({ colors: { mode: 'dark' } });

// The map's label problems, drawn as a viewer sees it.
const problemsOf = async (panel: Json): Promise<LabelProblem[]> => {
  // Many saved maps make the panel warn; that is the corpus suite's business.
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...panelProps(corpusOptions(panel))} />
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

const all = maps();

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
