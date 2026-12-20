// #557: the icon picker's readable names. A name is derived from the file
// name by a few rules; it must not make up a product, and what a rule cannot
// read stays as the file has it.
import { ICON_SETS } from './iconOptions';
import { iconDisplayName } from './iconNames';

describe('iconDisplayName (#557)', () => {
  test.each([
    // The two names the to-do quotes.
    ['cisco', '100baset-hub', '100BaseT hub'],
    ['cisco', '7500ars7513', 'Cisco 7500 ARS 7513'],
    // Hyphens become spaces, and only the first word takes a capital.
    ['networking', 'wireless-access-point', 'Wireless access point'],
    ['cisco', 'router-with-silicon-switch', 'Router with silicon switch'],
    ['aerospace', 'satellite-dish', 'Satellite dish'],
    // A hyphen at the end of the file name leaves no trailing space.
    ['cisco', 'content-transformation-engine-', 'Content transformation engine'],
    // Acronyms and products are written as people write them, wherever
    // they stand in the name.
    ['cisco', 'atm-switch', 'ATM switch'],
    ['cisco', 'voice-atm-switch', 'Voice ATM switch'],
    ['cisco', 'iscsi-router', 'iSCSI router'],
    ['cisco', 'lan-to-lan', 'LAN to LAN'],
    ['cisco', 'pix-firewall', 'PIX firewall'],
    ['cisco', 'callmanager', 'CallManager'],
    ['cisco', 'wism', 'WiSM'],
    ['networking', 'voip-phone', 'VoIP phone'],
    ['networking', 'mpls-2', 'MPLS 2'],
    ['optical', 'roadm', 'ROADM'],
    ['rack', 'pdu-outlet', 'PDU outlet'],
    ['rack', 'rj45-port', 'RJ45 port'],
    ['computers_monitors', 'crt-monitor', 'CRT monitor'],
    // Letters and digits run together are split where they meet.
    ['cisco', 'me1100', 'ME 1100'],
    ['cisco', 'ons15500', 'ONS 15500'],
    ['rack', 'switch-1u-24port', 'Switch 1U 24 port'],
    ['cisco', 'virtual-switch-controller-vsc3', 'Virtual switch controller VSC 3'],
    // ...but not inside a word of its own.
    ['databases', 'neo4j', 'Neo4j'],
    ['cisco', 'ibm-mini-as400', 'IBM mini AS/400'],
    ['cisco', '10ge-fcoe', '10GE FCoE'],
    ['cisco', '3x74-floor-cluster-control', '3x74 floor cluster control'],
    // "Cisco" goes before a bare model number in the Cisco set, and nowhere else.
    ['cisco', '10700', 'Cisco 10700'],
    ['cisco', '6700-series', 'Cisco 6700 series'],
    ['cisco', 'asa-5500', 'ASA 5500'],
    ['cisco', 'nexus-7000', 'Nexus 7000'],
    ['cisco', 'layer-3-switch', 'Layer 3 switch'],
    // Products and brands: every word takes a capital, a brand its own.
    ['databases', 'apache-cassandra', 'Apache Cassandra'],
    ['databases', 'aws-rds-relational-database-service', 'AWS RDS Relational Database Service'],
    ['databases', 'mongodb-realm', 'MongoDB Realm'],
    ['databases', 'postgresql', 'PostgreSQL'],
    ['platforms', 'apache-kafka', 'Apache Kafka'],
    ['platforms', 'apache-httpd', 'Apache httpd'],
    ['languages', 'cplusplus', 'C++'],
    ['languages', 'csharp', 'C#'],
    ['languages', 'r', 'R'],
    ['languages', 'typescript', 'TypeScript'],
    // Vendors and clouds: the brand, then the device in lower case.
    ['vendors', 'juniper', 'Juniper'],
    ['vendors', 'juniper-router', 'Juniper router'],
    ['vendors', 'paloalto-firewall', 'Palo Alto firewall'],
    ['vendors', 'tplink-wireless', 'TP-Link wireless'],
    ['vendors', 'pfsense', 'pfSense'],
    ['vendors', 'f5-load-balancer', 'F5 load balancer'],
    ['vendors', 'cisco-aci', 'Cisco ACI'],
    ['cloud', 'aws-cloud', 'AWS cloud'],
    ['cloud', 'azure-switch', 'Azure switch'],
    // Names with punctuation a file name cannot hold.
    ['cisco', 'csu-dsu', 'CSU/DSU'],
    ['cisco', 'h323', 'H.323'],
    ['cisco', 'wi-fi-tag', 'Wi-Fi tag'],
    ['networking', 'a-b-switch', 'A/B switch'],
    // A plain misspelling in a file name is not repeated.
    ['cisco', 'sattelite-dish', 'Satellite dish'],
    ['cisco', 'congtent-switch-module', 'Content switch module'],
    ['cisco', 'accesspoint', 'Access point'],
  ])('%s/%s is "%s"', (set, file, name) => {
    expect(iconDisplayName(set, file)).toBe(name);
  });

  // What no rule can read is left as the file has it: no expansion, no
  // guessed product, no guessed capitals.
  test.each([
    ['cisco', 'rpsrps', 'Rpsrps'],
    ['cisco', 'hootphone', 'Hootphone'],
    ['cisco', 'fileserver', 'Fileserver'],
    ['cisco', 'simultlayer-switch', 'Simultlayer switch'],
    ['cisco', 'director-class-fibre-channel-di', 'Director class fibre channel di'],
    ['cisco', 'androgenous-person', 'Androgenous person'],
    ['cisco', 'car', 'Car'],
    ['cisco', 'cube', 'Cube'],
    ['cisco', 'mux', 'Mux'],
    ['cisco', 'class-4-5-switch', 'Class 4 5 switch'],
    ['databases', 'redsmin', 'Redsmin'],
    ['optical', 'mux-demux', 'Mux demux'],
    // A set this file does not know gets the same plain rules.
    ['future_set', 'some-new-thing', 'Some new thing'],
    ['future_set', '', ''],
  ])('%s/%s stays "%s"', (set, file, name) => {
    expect(iconDisplayName(set, file)).toBe(name);
  });

  describe('flags', () => {
    test.each(['flags', 'flags_square'])('%s: a country code is the country and the code', (set) => {
      expect(iconDisplayName(set, 'de')).toBe('Germany (DE)');
      expect(iconDisplayName(set, 'fr')).toBe('France (FR)');
      expect(iconDisplayName(set, 'jp')).toBe('Japan (JP)');
      expect(iconDisplayName(set, 'eu')).toBe('European Union (EU)');
    });

    // The browser reads an old or informal code as today's country ("su" as
    // Russia, "yu" as Serbia, "uk" as GB). The file is not that flag.
    test.each([
      ['su', 'SU'],
      ['yu', 'YU'],
      ['an', 'AN'],
      ['uk', 'UK'],
      ['xx', 'XX'],
    ])('the code "%s" that is no country of its own is "%s"', (file, name) => {
      expect(iconDisplayName('flags', file)).toBe(name);
    });

    test('a browser without region names shows the code', () => {
      jest.isolateModules(() => {
        const DisplayNames = Intl.DisplayNames;
        Object.defineProperty(Intl, 'DisplayNames', { value: undefined, configurable: true });
        try {
          const { iconDisplayName: fresh } = require('./iconNames');
          expect(fresh('flags', 'de')).toBe('DE');
          expect(fresh('cisco', 'atm-switch')).toBe('ATM switch');
        } finally {
          Object.defineProperty(Intl, 'DisplayNames', { value: DisplayNames, configurable: true });
        }
      });
    });
  });

  describe('every bundled icon', () => {
    const all = Object.entries(ICON_SETS).flatMap(([set, files]) => files.map((file) => ({ set, file })));

    test('has a name that starts with a letter or a digit, with no stray spaces or hyphens', () => {
      expect(all).toHaveLength(1133);
      for (const { set, file } of all) {
        const name = iconDisplayName(set, file);
        expect(name).toMatch(/^[\p{L}\p{N}]/u);
        expect(name).toBe(name.trim());
        expect(name).not.toMatch(/-$| {2}/);
      }
    });

    // Two icons of one set under one name could not be told apart.
    test.each(Object.keys(ICON_SETS))('the names of the %s set are all different', (set) => {
      const names = ICON_SETS[set].map((file) => iconDisplayName(set, file));
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    });

    // A name never drops or adds a word: its letters and digits are the
    // file name's, but for "Cisco" before the four bare model numbers and
    // the listed spellings.
    test('keeps the letters and digits of its file name, outside the listed rewrites', () => {
      const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      const ciscoModels = new Set(['cisco/10700', 'cisco/15200', 'cisco/6700-series', 'cisco/7500ars7513']);
      const rewritten = new Set([
        'cisco/congtent-switch-module',
        'cisco/sattelite',
        'cisco/sattelite-dish',
        'cisco/pc-sosftware',
        'cisco/storge-server',
        'cisco/wirelss-bridge',
        'languages/cplusplus',
        'languages/csharp',
      ]);
      const changed: string[] = [];
      for (const { set, file } of all) {
        if (set.startsWith('flags')) {
          continue;
        }
        const expected = (ciscoModels.has(`${set}/${file}`) ? 'cisco' : '') + squash(file);
        if (squash(iconDisplayName(set, file)) !== expected) {
          changed.push(`${set}/${file}`);
        }
      }
      expect(changed.sort()).toEqual([...rewritten].sort());
    });
  });
});
