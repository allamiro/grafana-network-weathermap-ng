// Switching from the knightss27 weathermap in the visualization picker keeps
// the map (#557): Grafana hands the new plugin the old panel's options, and
// this plugin takes the map from them. Real Grafana is exercised in
// tests/panelChange.spec.ts.
import fs from 'fs';
import path from 'path';
import { FieldConfigSource, PanelModel } from '@grafana/data';
import { plugin } from './module';
import { KNIGHTSS27_PLUGIN_ID, onPanelTypeChanged } from './panelChange';

// A map the knightss27 plugin v0.4.3 saved (src/test/upgrade-corpus).
const saved = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'test/upgrade-corpus/maps/upstream-v0.4.3-icons.json'), 'utf8')
);
const panel = { id: 1, options: {} } as unknown as PanelModel;
const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };
const change = (prevPluginId: string, prevOptions: unknown) =>
  plugin.onPanelTypeChanged!(panel, prevPluginId, prevOptions as Record<string, unknown>, fieldConfig);

test('the plugin registers the handler', () => {
  expect(plugin.onPanelTypeChanged).toBe(onPanelTypeChanged);
});

test('from knightss27, the map comes across as it was saved, as a copy', () => {
  const prev = JSON.parse(JSON.stringify(saved.options));
  const out = change(KNIGHTSS27_PLUGIN_ID, prev);

  expect(out).toEqual({ weathermap: saved.options.weathermap });
  expect(out.weathermap).not.toBe(prev.weathermap);
  // Only the map: nothing else of the old options.
  expect(Object.keys(out)).toEqual(['weathermap']);
  expect(prev).toEqual(saved.options);
});

test.each([
  ['timeseries'],
  ['tamirsuliman-weathermap-panel'],
  ['knightss27-weathermap'],
  ['KNIGHTSS27-WEATHERMAP-PANEL'],
  [''],
])("control: from %p, Grafana's default stands", (prevPluginId) => {
  expect(change(prevPluginId, saved.options)).toEqual({});
});

test.each([
  ['no options', undefined],
  ['null options', null],
  ['options without a map', { foo: 1 }],
  ['a null map', { weathermap: null }],
  ['a map that is a string', { weathermap: 'x' }],
  ['a map that is an array', { weathermap: [] }],
  // What Grafana passes when the previous panel was an Angular one.
  ['Angular options', { angular: { weathermap: saved.options.weathermap } }],
])("from knightss27 with %s, Grafana's default stands", (_what, prevOptions) => {
  expect(change(KNIGHTSS27_PLUGIN_ID, prevOptions)).toEqual({});
});
