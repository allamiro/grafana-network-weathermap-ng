// Every saved map the overlap checks draw (#722): the maps of the upgrade
// corpus (src/test/upgrade-corpus) and every weathermap panel of the demo
// dashboards (testing/grafana/dashboards), with the props that draw one as a
// viewer sees it, with the corpus data (upgradeCorpusData.ts). Shared by
// src/labelOverlap.test.tsx and src/legendOverlap.test.tsx.
import fs from 'fs';
import path from 'path';
import { LoadingState, PanelProps } from '@grafana/data';
import { corpusFrames, TIME_RANGE } from './upgradeCorpusHarness';
import { replaceVariables } from './upgradeCorpusData';

type Json = any;

const CORPUS = path.join(__dirname, 'upgrade-corpus');
const DEMOS = path.join(__dirname, '..', '..', 'testing', 'grafana', 'dashboards');

export interface SavedMap {
  // `corpus/<id>`, or `demo/<file>` (`demo/<file>#<panel id>` when a
  // dashboard has more than one weathermap panel)
  name: string;
  // the panel as saved: options, and for a demo its gridPos and title
  panel: Json;
}

export const savedMaps = (): SavedMap[] => {
  const out: SavedMap[] = [];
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

/**
 * The saved maps with Minimum Label Size off, whatever they save: every label
 * at its own size. The demos save it on (#557, #722). For the checks of where
 * labels are laid out, before any of them grows.
 */
export const savedMapsAtOwnSizes = (): SavedMap[] =>
  savedMaps().map(({ name, panel }) => ({ name, panel: atOwnSizes(panel) }));

/** A saved panel with Minimum Label Size off: a copy. */
export const atOwnSizes = (panel: Json): Json => {
  const copy = JSON.parse(JSON.stringify(panel));
  delete copy.options?.weathermap?.settings?.fontSizing?.minOnScreen;
  return copy;
};

/** The panel's props: drawn in view mode, `width` × `height` px, with the corpus data. */
export const savedMapProps = (options: Json, width: number, height: number) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: corpusFrames(options.weathermap), timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options,
    fieldConfig: { defaults: {}, overrides: [] },
    width,
    height,
    title: 'labels',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: () => {},
    onFieldConfigChange: () => {},
    onChangeTimeRange: () => {},
    eventBus: { publish: () => {}, subscribe: () => ({ unsubscribe: () => {} }), getStream: () => {} },
  }) as unknown as PanelProps<Json>;
