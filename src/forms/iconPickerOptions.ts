import { SelectableValue } from '@grafana/data';
import { ICON_SETS, VendorIcons, VendorLogosOnLight } from './iconOptions';
import { iconDisplayName } from './iconNames';
import { PLUGIN_PATH } from '../legacyPluginPaths';

// What the icon picker lists (#557): each bundled icon under its set, with a
// name a person can read, a preview, and the text its search looks in.

/** One icon in the picker. `value` is what a node saves: "<set>/<file>". */
export interface IconOption extends SelectableValue<string> {
  label: string;
  value: string;
  /** The heading the icon is listed under; none for "Custom Icon". */
  group?: string;
  /** The file the preview is drawn from. */
  imgUrl?: string;
  /** Lower case, without accents: the readable name and the saved value. */
  search: string;
}

export interface IconGroup extends SelectableValue<string> {
  label: string;
  value: string;
  options: IconOption[];
}

export const CUSTOM_ICON = 'custom_icon';
const VENDORS = 'vendors';

// The sets in the order the picker lists them, by their folder under icons/.
const GROUP_LABELS: ReadonlyArray<[set: string, label: string]> = [
  ['cisco', 'Cisco Icons'],
  ['networking', 'Networking Icons'],
  ['optical', 'Optical Icons'],
  ['databases', 'Database Icons'],
  ['computers_monitors', 'Computer Icons'],
  ['flags', 'Country Flags (circle)'],
  ['flags_square', 'Country Flags (square)'],
  ['rack', 'Rack Parts'],
  ['platforms', 'Platforms & Apps'],
  ['languages', 'Programming Languages'],
  ['aerospace', 'Aerospace'],
  [VENDORS, 'Vendors'],
  ['cloud', 'Cloud'],
];

// Lower case and without accents, so "curacao" finds "Curaçao (CW)".
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const ON_LIGHT: ReadonlySet<string> = new Set(VendorLogosOnLight);

// The preview of an icon. On Grafana's light theme a vendor logo whose colour
// fades into a light background is previewed from its darker variant, the
// file the panel draws on a light map (nodeIconHref).
const previewOf = (set: string, file: string, lightTheme: boolean) =>
  set === VENDORS && lightTheme && ON_LIGHT.has(file)
    ? `${PLUGIN_PATH}icons/${VENDORS}/onlight/${file}.svg`
    : `${PLUGIN_PATH}icons/${set}/${file}.svg`;

const built = new Map<boolean, IconGroup[]>();

/**
 * The picker's groups, in their usual order, for Grafana's light or dark
 * theme. Built once per theme: 1,133 options are not made again each time the
 * editor renders.
 */
export function iconGroups(lightTheme: boolean): IconGroup[] {
  let groups = built.get(lightTheme);
  if (!groups) {
    groups = GROUP_LABELS.map(([set, group]) => ({
      label: group,
      value: set,
      options: ICON_SETS[set].map((file) => {
        const label = iconDisplayName(set, file);
        const value = `${set}/${file}`;
        return { label, value, group, imgUrl: previewOf(set, file, lightTheme), search: plain(`${label} ${value}`) };
      }),
    }));
    built.set(lightTheme, groups);
  }
  return groups;
}

/** "Custom Icon": an image from an address the user types, in no group. */
export const customIconOption: IconOption = {
  label: 'Custom Icon',
  value: CUSTOM_ICON,
  search: plain(`Custom Icon ${CUSTOM_ICON}`),
};

let lastTyped = '';
let lastSearch = '';
const searchOf = (typed: string) => {
  if (typed !== lastTyped) {
    lastTyped = typed;
    lastSearch = plain(typed.trim());
  }
  return lastSearch;
};

/**
 * Whether the picker's search finds an icon: the typed text is somewhere in
 * its readable name ("100BaseT hub") or in its saved value, set and file
 * name ("cisco/100baset-hub"), whatever the case or accents.
 */
export function iconMatches(option: Pick<IconOption, 'search'>, typed: string): boolean {
  return option.search.includes(searchOf(typed));
}

// A vendor is the first word of a Vendors file name ("juniper" of
// "juniper-router"), as the file and as the picker writes it ("palo alto").
const VENDOR_NAMES: readonly string[] = Array.from(
  new Set(
    VendorIcons.map((file) => file.split('-')[0]).flatMap((vendor) => [vendor, plain(iconDisplayName(VENDORS, vendor))])
  )
);

/**
 * Whether a search names a vendor: two or more characters that begin a
 * vendor's name ("ci", "junip", "palo") or begin with one ("cisco router",
 * "f5-load"). A search for a kind of device ("router", "firewall") does not,
 * though the Vendors set has routers and firewalls.
 */
export function searchNamesVendor(typed: string): boolean {
  const search = searchOf(typed);
  return search.length >= 2 && VENDOR_NAMES.some((vendor) => vendor.startsWith(search) || search.startsWith(vendor));
}

// The Vendors-first list of a list of groups, made once.
const vendorsFirst = new WeakMap<object, unknown[]>();

/**
 * The groups in the order the picker lists them for a search (#557): Vendors
 * first when the search names a vendor, so "cisco" lists the Cisco logo and
 * the Cisco router, switch and firewall before the 289 Cisco Icons; the usual
 * order otherwise.
 *
 * The Vendors-first list is made of copies. Grafana's Select keeps the
 * keyboard on the option it was on for as long as that option is listed:
 * with the same options in a new order, typing "c", "i" would leave the
 * keyboard on the sixth row, with the first rows scrolled away. Options it
 * has not seen put the keyboard on the first row.
 */
export function orderIconGroups<G extends SelectableValue<string>>(groups: G[], typed: string): G[] {
  if (!searchNamesVendor(typed)) {
    return groups;
  }
  let ordered = vendorsFirst.get(groups) as G[] | undefined;
  if (!ordered) {
    const copy = (group: G): G => ({
      ...group,
      options: group.options?.map((option: SelectableValue<string>) => ({ ...option })),
    });
    ordered = [...groups.filter((g) => g.value === VENDORS), ...groups.filter((g) => g.value !== VENDORS)].map(copy);
    vendorsFirst.set(groups, ordered);
  }
  return ordered;
}
