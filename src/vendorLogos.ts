import { colorManipulator, GrafanaTheme2 } from '@grafana/data';
import { VendorLogosOnLight } from './forms/iconOptions';
import { PLUGIN_PATH } from './legacyPluginPaths';
import { fillOnMapColor } from './missingData';
import { contrastTextOn } from './utils';

const VENDORS = `${PLUGIN_PATH}icons/vendors/`;
const ON_LIGHT: ReadonlySet<string> = new Set(VendorLogosOnLight);

/**
 * Whether a map's background is light: read the way the node labels and the
 * colour-scale legend read it, from the map's own background colour (an image
 * background by its colour part, no colour as the panel colour). It is light
 * when the text that reads on it is dark.
 */
export function isLightMap(background: unknown, theme: GrafanaTheme2): boolean {
  return colorManipulator.getLuminance(contrastTextOn(background, theme)) < 0.5;
}

/**
 * What a node's icon is drawn on (#722): the map, or, for an icon drawn inside
 * the node's box (`insideBoxFill`, the fill MapNode paints the box with, a
 * status colour included), that fill laid over the map where it is
 * see-through. A box with no fill, or a transparent one, shows the map.
 */
export function iconBackground(mapBackground: string, insideBoxFill: string | undefined, theme: GrafanaTheme2): string {
  return insideBoxFill === undefined
    ? mapBackground
    : (fillOnMapColor(theme, insideBoxFill, mapBackground) ?? mapBackground);
}

/**
 * The file a node's icon is drawn from (#722). A bundled plain vendor logo
 * whose colour fades into a light background (a light brand colour, or the
 * light neutral used where the brand colour is too dark for dark maps) is drawn
 * from its darker variant in icons/vendors/onlight/ on a light one; the
 * background is what the icon is drawn on (iconBackground). Everything else
 * (device icons, other sets, custom URLs) is drawn as saved.
 */
export function nodeIconHref(src: string, background: unknown, theme: GrafanaTheme2): string {
  const name = src.startsWith(VENDORS) && src.endsWith('.svg') ? src.slice(VENDORS.length, -'.svg'.length) : '';
  return ON_LIGHT.has(name) && isLightMap(background, theme) ? `${VENDORS}onlight/${name}.svg` : src;
}
