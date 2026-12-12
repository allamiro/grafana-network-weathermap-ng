// Paths saved by the original knightss27 plugin (#722). See
// src/WeathermapPanel.legacyIconPaths.test.tsx for the panel drawing them.
import * as fs from 'fs';
import * as path from 'path';
import { ICON_SETS } from './forms/iconOptions';
import { fromLegacyPluginPath, hasLegacyPluginPaths, PLUGIN_PATH, withBundledPluginPaths } from './legacyPluginPaths';
import { Weathermap } from './types';
import pluginJson from './plugin.json';
// Every icon any knightss27 release offered, v0.0.3 (the first that saved an
// icon path) to v0.4.3, as paths relative to its plugin folder. Taken from the
// src/icons trees of all 35 tags of knightss27/grafana-network-weathermap.
import knightss27Icons from './test/knightss27-icons.json';

const OLD = 'public/plugins/knightss27-weathermap-panel/';
const NEW = 'public/plugins/tamirsuliman-weathermap-panel/';

test("this plugin's folder comes from plugin.json", () => {
  expect(PLUGIN_PATH).toBe(`public/plugins/${pluginJson.id}/`);
  expect(PLUGIN_PATH).toBe(NEW);
});

// The rewrite trusts ICON_SETS to say what is bundled: it must be exactly
// what src/icons holds, every set, so a path is never pointed at a file that
// isn't there, and a bundled icon is never left on the old plugin.
test('ICON_SETS lists exactly the bundled icons, set by set', () => {
  const iconsDir = path.join(__dirname, 'icons');
  const sets = fs.readdirSync(iconsDir).filter((d) => fs.statSync(path.join(iconsDir, d)).isDirectory());
  expect(Object.keys(ICON_SETS).sort()).toEqual(sets.sort());
  for (const set of sets) {
    const files = fs
      .readdirSync(path.join(iconsDir, set))
      .filter((f) => f.endsWith('.svg'))
      .map((f) => f.replace(/\.svg$/, ''))
      .sort();
    expect([set, [...ICON_SETS[set]].sort()]).toEqual([set, files]);
  }
});

test('every icon the knightss27 plugin offered is bundled and drawn from this plugin', () => {
  expect(knightss27Icons).toHaveLength(421);
  for (const icon of knightss27Icons) {
    expect(fs.existsSync(path.join(__dirname, icon))).toBe(true);
    expect(fromLegacyPluginPath(OLD + icon)).toBe(NEW + icon);
  }
});

test.each([
  ['an icon path of this plugin', NEW + 'icons/cisco/router.svg'],
  ['a custom URL', 'https://example.com/icons/router.svg'],
  ['a custom URL that contains the old path', 'https://example.com/' + OLD + 'icons/cisco/router.svg'],
  ["another plugin's path", 'public/plugins/other-panel/icons/cisco/router.svg'],
  ['a root-relative old path', '/' + OLD + 'icons/cisco/router.svg'],
  ['the old path in another case', OLD.toUpperCase() + 'icons/cisco/router.svg'],
  ['an old-plugin icon this plugin has no file for', OLD + 'icons/cisco/no-such-icon.svg'],
  ['an old-plugin file outside icons/', OLD + 'img/example_00.png'],
  ['an old-plugin path that climbs out of the folder', OLD + 'icons/../icons/cisco/router.svg'],
  ['the old folder itself', OLD],
  ['an empty path', ''],
])('%s is kept as saved', (_what, src) => {
  expect(fromLegacyPluginPath(src)).toBe(src);
});

test.each([undefined, null, 42, {}])('a src of %p is kept as saved', (src) => {
  expect(fromLegacyPluginPath(src)).toBe(src);
});

const icon = (src: string) => ({
  src,
  name: 'cisco/router',
  size: { width: 40, height: 40 },
  padding: { vertical: 0, horizontal: 0 },
  drawInside: false,
});
const node = (id: string, src: string) => ({ id, label: id, position: [0, 0], nodeIcon: icon(src) });
const saved = (): Weathermap =>
  ({
    version: 14,
    nodes: [node('a', OLD + 'icons/cisco/router.svg'), node('b', 'https://example.com/b.svg')],
    links: [
      {
        id: 'l',
        nodes: [node('a', OLD + 'icons/cisco/router.svg'), node('b', 'https://example.com/b.svg')],
        sides: {},
      },
    ],
    settings: {
      panel: { backgroundColor: '#000', backgroundImage: { url: OLD + 'icons/networking/cloud.svg', fit: 'cover' } },
    },
  }) as unknown as Weathermap;

test('icons, the link copies of its end nodes and the background are rewritten, on a copy', () => {
  const wm = saved();
  const before = JSON.stringify(wm);
  const out = withBundledPluginPaths(wm);

  expect(JSON.stringify(wm)).toBe(before);
  expect(out).not.toBe(wm);
  expect(out.nodes.map((n) => n.nodeIcon?.src)).toEqual([NEW + 'icons/cisco/router.svg', 'https://example.com/b.svg']);
  expect(out.links[0].nodes.map((n) => n.nodeIcon?.src)).toEqual([
    NEW + 'icons/cisco/router.svg',
    'https://example.com/b.svg',
  ]);
  expect(out.settings.panel.backgroundImage).toEqual({ url: NEW + 'icons/networking/cloud.svg', fit: 'cover' });
  // Untouched parts are shared, not copied.
  expect(out.nodes[1]).toBe(wm.nodes[1]);
  expect(hasLegacyPluginPaths(wm)).toBe(true);
  expect(hasLegacyPluginPaths(out)).toBe(false);
  expect(withBundledPluginPaths(out)).toBe(out);
});

test('only the background, when only the background has an old path', () => {
  const wm = saved();
  wm.nodes = [];
  wm.links = [];
  const out = withBundledPluginPaths(wm);
  expect(out.nodes).toBe(wm.nodes);
  expect(out.links).toBe(wm.links);
  expect(out.settings.panel.backgroundImage?.url).toBe(NEW + 'icons/networking/cloud.svg');
  expect(out.settings.panel.backgroundColor).toBe('#000');
});

test('a map without an old path is returned as it is', () => {
  const wm = saved();
  wm.nodes = [node('c', NEW + 'icons/cisco/router.svg'), node('d', '')] as unknown as Weathermap['nodes'];
  wm.links = [];
  wm.settings.panel.backgroundImage = { url: OLD + 'img/example_00.png', fit: 'cover' };
  expect(withBundledPluginPaths(wm)).toBe(wm);
  expect(hasLegacyPluginPaths(wm)).toBe(false);
});

// Saved JSON can hold anything (hand-edited, provisioned, partial saves).
test.each([
  ['no map', undefined],
  ['a null map', null],
  ['no nodes or links', { version: 14 }],
  ['null entries', { nodes: [null, { id: 'x', nodeIcon: null }], links: [null, { nodes: null }] }],
  ['nodes that are not an array', { nodes: { a: 1 }, links: 'x' }],
  ['a null background', { nodes: [], links: [], settings: { panel: { backgroundImage: null } } }],
  ['a null panel', { nodes: [], links: [], settings: { panel: null } }],
  ['a numeric icon src', { nodes: [{ id: 'x', nodeIcon: { src: 7 } }], links: [] }],
])('%s passes through', (_what, wm) => {
  const w = wm as unknown as Weathermap;
  expect(withBundledPluginPaths(w)).toBe(w);
});
