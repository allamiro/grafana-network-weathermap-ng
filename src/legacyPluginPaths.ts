// Paths into the original knightss27 plugin's folder (#722).
//
// knightss27-weathermap-panel (v0.1 to v0.4.3) saved each built-in node icon
// as `public/plugins/knightss27-weathermap-panel/icons/<set>/<name>.svg`. This
// plugin drew that path as saved, so a migrated map's icons came from the old
// plugin, and broke (404) once it was uninstalled. Every icon the old plugin
// offered is bundled here under the same relative path, so such a path is
// drawn from this plugin instead.
//
// It runs on every map, whatever its schema version: v0.4.3 saved schema 14,
// the current one, so a versioned migration would never see those maps, and
// this plugin kept the paths as they were through 1.8.2. Like the other
// migrations it works on a copy: a viewed map draws from the copy and is never
// written, and the panel editor writes the copy back once.
import pluginJson from './plugin.json';
import { ICON_SETS } from './forms/iconOptions';
import { Weathermap } from './types';

/** The folder the original plugin's files were served from, exactly as it saved paths into it. */
export const LEGACY_PLUGIN_PATH = 'public/plugins/knightss27-weathermap-panel/';
/** This plugin's folder. */
export const PLUGIN_PATH = `public/plugins/${pluginJson.id}/`;

// The icons this plugin bundles, as paths relative to its folder.
const BUNDLED_ICONS: ReadonlySet<string> = new Set(
  Object.entries(ICON_SETS).flatMap(([set, names]) => names.map((name) => `icons/${set}/${name}.svg`))
);

/**
 * The path to draw for a saved image path: a path into the original plugin's
 * folder becomes the same path in this plugin's folder when this plugin has
 * that file. Anything else (custom URLs, other plugins' paths, an empty path,
 * an old-plugin path this plugin has no file for) is returned as saved.
 */
export function fromLegacyPluginPath<T>(src: T): T {
  if (typeof src !== 'string' || !src.startsWith(LEGACY_PLUGIN_PATH)) {
    return src;
  }
  const rest = src.slice(LEGACY_PLUGIN_PATH.length);
  return (BUNDLED_ICONS.has(rest) ? PLUGIN_PATH + rest : src) as T;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// A node (or a link's copy of one) with its icon path rewritten, or the same
// object when there is nothing to rewrite.
function withIconPath<N>(node: N): N {
  if (!isObject(node) || !isObject(node.nodeIcon)) {
    return node;
  }
  const src = fromLegacyPluginPath(node.nodeIcon.src);
  return src === node.nodeIcon.src ? node : ({ ...node, nodeIcon: { ...node.nodeIcon, src } } as N);
}

// The entries of a saved array, each passed through `fn`: the same array when
// none changed.
function mapSaved<T>(entries: T[], fn: (entry: T) => T): T[] {
  const out = entries.map(fn);
  return out.some((e, i) => e !== entries[i]) ? out : entries;
}

/**
 * A saved map with every path into the original plugin's folder that this
 * plugin can serve pointed at this plugin: each node's icon, the copy of each
 * end node a link keeps, and the background image. Returns the map itself
 * when it has none (the steady state), otherwise a copy; the saved map is
 * never changed. Shapes it doesn't expect (hand-edited JSON) pass through.
 */
export function withBundledPluginPaths<W extends Weathermap | undefined | null>(wm: W): W {
  if (!isObject(wm)) {
    return wm;
  }
  const nodes = Array.isArray(wm.nodes) ? mapSaved(wm.nodes, withIconPath) : wm.nodes;
  const links = Array.isArray(wm.links) ? mapSaved(wm.links, withLinkEnds) : wm.links;
  const panel = isObject(wm.settings) && isObject(wm.settings.panel) ? wm.settings.panel : undefined;
  const background = panel && isObject(panel.backgroundImage) ? panel.backgroundImage : undefined;
  const url = background && fromLegacyPluginPath(background.url);
  const newBackground = background && url !== background.url;
  if (nodes === wm.nodes && links === wm.links && !newBackground) {
    return wm;
  }
  const out = { ...wm, nodes, links } as NonNullable<W>;
  if (newBackground) {
    const backgroundImage = { ...background, url };
    out.settings = { ...wm.settings, panel: { ...panel, backgroundImage } } as Weathermap['settings'];
  }
  return out;
}

// A link with its copies of its end nodes rewritten, or the same link. Reads
// `link.nodes` once: the panel walks every link of the map with this.
function withLinkEnds<L>(link: L): L {
  if (!isObject(link)) {
    return link;
  }
  const ends = link.nodes;
  if (!Array.isArray(ends)) {
    return link;
  }
  const next = mapSaved(ends, withIconPath);
  return next === ends ? link : ({ ...link, nodes: next } as L);
}

/** Whether a saved map holds a path into the original plugin's folder that this plugin can serve. */
export function hasLegacyPluginPaths(wm: Weathermap | undefined | null): boolean {
  return withBundledPluginPaths(wm) !== wm;
}
