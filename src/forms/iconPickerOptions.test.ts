// #557: what the icon picker lists, what its search finds, and the order of
// the sets for a search.
import * as fs from 'fs';
import * as path from 'path';
import {
  AerospaceIcons,
  CiscoIcons,
  CloudIcons,
  ComputerIcons,
  DatabaseIcons,
  FlagIcons,
  FlagSquareIcons,
  LanguageIcons,
  NetworkingIcons,
  OpticalIcons,
  PlatformIcons,
  RackIcons,
  VendorIcons,
  VendorLogosOnLight,
} from './iconOptions';
import { customIconOption, iconGroups, iconMatches, orderIconGroups, searchNamesVendor } from './iconPickerOptions';

// The picker as it was before readable names: each set's heading, the folder
// its values start with, and its files. A node saves "<folder>/<file>".
const BEFORE: Array<[heading: string, folder: string, files: string[]]> = [
  ['Cisco Icons', 'cisco', CiscoIcons],
  ['Networking Icons', 'networking', NetworkingIcons],
  ['Optical Icons', 'optical', OpticalIcons],
  ['Database Icons', 'databases', DatabaseIcons],
  ['Computer Icons', 'computers_monitors', ComputerIcons],
  ['Country Flags (circle)', 'flags', FlagIcons],
  ['Country Flags (square)', 'flags_square', FlagSquareIcons],
  ['Rack Parts', 'rack', RackIcons],
  ['Platforms & Apps', 'platforms', PlatformIcons],
  ['Programming Languages', 'languages', LanguageIcons],
  ['Aerospace', 'aerospace', AerospaceIcons],
  ['Vendors', 'vendors', VendorIcons],
  ['Cloud', 'cloud', CloudIcons],
];

const optionOf = (value: string) =>
  iconGroups(false)
    .flatMap((g) => g.options)
    .find((o) => o.value === value)!;

describe('the icon picker options (#557)', () => {
  test.each([false, true])('the sets, their order and every saved value are as before (light theme: %s)', (light) => {
    const groups = iconGroups(light);
    expect(groups.map((g) => [g.label, g.value])).toEqual(BEFORE.map(([heading, folder]) => [heading, folder]));
    BEFORE.forEach(([, folder, files], i) => {
      expect(groups[i].options.map((o) => o.value)).toEqual(files.map((file) => `${folder}/${file}`));
    });
    expect(groups.flatMap((g) => g.options)).toHaveLength(1133);
  });

  test('"Custom Icon" keeps its name and its saved value', () => {
    expect(customIconOption).toMatchObject({ label: 'Custom Icon', value: 'custom_icon' });
    expect(customIconOption.group).toBeUndefined();
    expect(customIconOption.imgUrl).toBeUndefined();
  });

  test('an option has a readable name, its set, and its own file as preview', () => {
    expect(optionOf('cisco/7500ars7513')).toMatchObject({
      label: 'Cisco 7500 ARS 7513',
      group: 'Cisco Icons',
      imgUrl: 'public/plugins/tamirsuliman-weathermap-panel/icons/cisco/7500ars7513.svg',
    });
    expect(optionOf('flags/de')).toMatchObject({ label: 'Germany (DE)', group: 'Country Flags (circle)' });
  });

  test('the options are built once for a theme, not on every call', () => {
    expect(iconGroups(false)).toBe(iconGroups(false));
    expect(iconGroups(true)).toBe(iconGroups(true));
    expect(iconGroups(true)).not.toBe(iconGroups(false));
  });

  // The preview is the file the panel would draw: every one is in the plugin.
  test.each([false, true])('every preview is a bundled file (light theme: %s)', (light) => {
    const missing = iconGroups(light)
      .flatMap((g) => g.options)
      .filter((o) => {
        const prefix = 'public/plugins/tamirsuliman-weathermap-panel/';
        return (
          !o.imgUrl?.startsWith(prefix) || !fs.existsSync(path.join(__dirname, '..', o.imgUrl.slice(prefix.length)))
        );
      })
      .map((o) => o.value);
    expect(missing).toEqual([]);
  });

  // A logo whose colour fades into a light background is previewed, on
  // Grafana's light theme, from the darker file the panel draws on a light map.
  test('a vendor logo with a light-map variant is previewed from it on the light theme only', () => {
    const preview = (light: boolean, value: string) =>
      iconGroups(light)
        .flatMap((g) => g.options)
        .find((o) => o.value === value)!.imgUrl;
    const icons = 'public/plugins/tamirsuliman-weathermap-panel/icons/';
    expect(VendorLogosOnLight).toContain('cisco');
    expect(preview(false, 'vendors/cisco')).toBe(`${icons}vendors/cisco.svg`);
    expect(preview(true, 'vendors/cisco')).toBe(`${icons}vendors/onlight/cisco.svg`);
    // A device icon, a logo with no variant, and another set's file of the same name are not.
    expect(VendorLogosOnLight).not.toContain('dell');
    expect(preview(true, 'vendors/cisco-router')).toBe(`${icons}vendors/cisco-router.svg`);
    expect(preview(true, 'vendors/dell')).toBe(`${icons}vendors/dell.svg`);
    expect(preview(true, 'cisco/cloud')).toBe(`${icons}cisco/cloud.svg`);
    const variants = iconGroups(true)
      .flatMap((g) => g.options)
      .filter((o) => o.imgUrl!.includes('/onlight/'));
    expect(variants.map((o) => o.value)).toEqual(VendorLogosOnLight.map((name) => `vendors/${name}`));
  });
});

describe('the icon search (#557)', () => {
  test.each([
    // By file name, as before readable names.
    ['cisco/7500ars7513', '7500ars7513'],
    ['cisco/100baset-hub', '100baset-hub'],
    ['cisco/100baset-hub', '100baset'],
    ['optical/roadm', 'roadm'],
    ['vendors/paloalto-firewall', 'paloalto-firewall'],
    ['flags/de', 'de'],
    // By set folder, as before: "flags" lists the flags.
    ['flags/de', 'flags'],
    ['cisco/router', 'cisco'],
    ['cisco/router', 'cisco/router'],
    // By the readable name.
    ['cisco/7500ars7513', '7500 ars'],
    ['cisco/7500ars7513', 'Cisco 7500 ARS 7513'],
    ['cisco/100baset-hub', '100BaseT hub'],
    ['vendors/paloalto-firewall', 'palo alto'],
    ['vendors/tplink', 'tp-link'],
    ['flags/de', 'germany'],
    ['languages/cplusplus', 'c++'],
    // Whatever the case, the accents, or the spaces around it.
    ['cisco/router', '  ROUTER '],
    ['flags/cw', 'curacao'],
    ['flags/cw', 'Curaçao'],
    ['flags/ci', 'cote'],
  ])('finds %s for "%s"', (value, typed) => {
    expect(iconMatches(optionOf(value), typed)).toBe(true);
  });

  test.each([
    ['cisco/router', 'switch'],
    ['cisco/router', 'router x'],
    ['flags/de', 'france'],
    ['vendors/juniper', 'cisco'],
    // The heading is not searched: "icons" does not list every Cisco icon.
    ['cisco/router', 'cisco icons'],
  ])('does not find %s for "%s"', (value, typed) => {
    expect(iconMatches(optionOf(value), typed)).toBe(false);
  });

  test('an empty search finds everything', () => {
    expect(iconMatches(optionOf('cisco/router'), '')).toBe(true);
    expect(iconMatches(optionOf('cisco/router'), '   ')).toBe(true);
    expect(iconMatches(customIconOption, '')).toBe(true);
  });

  test('"Custom Icon" is found by its name', () => {
    expect(iconMatches(customIconOption, 'custom')).toBe(true);
    expect(iconMatches(customIconOption, 'cisco')).toBe(false);
  });
});

describe('the order of the sets for a search (#557)', () => {
  const usual = BEFORE.map(([, folder]) => folder);
  const vendorsFirst = ['vendors', ...usual.filter((f) => f !== 'vendors')];
  const order = (typed: string) => orderIconGroups(iconGroups(false), typed).map((g) => g.value);

  // A vendor's name, whole or as far as it is typed, or followed by more.
  test.each(['cisco', 'Cisco', ' cisco ', 'ci', 'junip', 'proxmox', 'f5', 'hp', 'palo', 'palo alto', 'paloalto'])(
    '"%s" names a vendor: Vendors is listed first, the other sets keep their order',
    (typed) => {
      expect(searchNamesVendor(typed)).toBe(true);
      expect(order(typed)).toEqual(vendorsFirst);
    }
  );
  test.each(['cisco router', 'cisco-router', 'juniper sw', 'tp-link wireless', 'check point firewall'])(
    '"%s" starts with a vendor: Vendors is listed first',
    (typed) => {
      expect(order(typed)).toEqual(vendorsFirst);
    }
  );

  // The Vendors set has routers, switches and firewalls of every vendor: a
  // search for the device keeps the plain icons on top.
  test.each(['router', 'switch', 'firewall', 'server', 'wireless', 'load balancer', 'roadm', '7500ars7513', 'germany'])(
    '"%s" names no vendor: the sets keep their usual order',
    (typed) => {
      expect(searchNamesVendor(typed)).toBe(false);
      expect(order(typed)).toEqual(usual);
    }
  );

  test('no search, or one letter, keeps the usual order', () => {
    expect(order('')).toEqual(usual);
    expect(order('  ')).toEqual(usual);
    // "c" begins cisco, cambium, citrix and checkpoint, and 600 other names.
    expect(order('c')).toEqual(usual);
    expect(orderIconGroups(iconGroups(false), '')).toBe(iconGroups(false));
  });

  test('the middle of a vendor name is not its name', () => {
    expect(searchNamesVendor('isco')).toBe(false);
    expect(searchNamesVendor('alto')).toBe(false);
  });

  test('a list without the Vendors set is left as it is, and "Custom Icon" stays last', () => {
    const groups = [...iconGroups(false), customIconOption];
    expect(orderIconGroups(groups, 'cisco').map((g) => g.value)).toEqual([...vendorsFirst, 'custom_icon']);
    const noVendors = groups.filter((g) => g.value !== 'vendors');
    expect(orderIconGroups(noVendors, 'cisco').map((g) => g.value)).toEqual(noVendors.map((g) => g.value));
  });

  test('the order is a new list: the built options are not changed', () => {
    const before = iconGroups(false).map((g) => g.value);
    orderIconGroups(iconGroups(false), 'cisco');
    expect(iconGroups(false).map((g) => g.value)).toEqual(before);
  });
});
