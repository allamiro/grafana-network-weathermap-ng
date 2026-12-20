// The icon picker's name for a bundled icon (#557). The picker listed file
// names ("100baset-hub", "7500ars7513", "de"); it now lists a name a person
// can read ("100BaseT hub", "Cisco 7500 ARS 7513", "Germany (DE)"). The name
// is only what the picker shows: a node still saves the icon's set and file
// name, and the search still finds an icon by its file name.
//
// A name is derived from the file name by the rules in iconDisplayName. No
// rule adds a word the file name does not have, except "Cisco" before a bare
// model number in the Cisco set and the country a flag's code stands for.

// How a word of a file name is written when lower case is wrong: an acronym,
// a product or a brand with its own capitals, or a word the file misspells.
// A word that is not here stays as the file has it.
const WORDS: Readonly<Record<string, string>> = {
  // Network terms
  '100baset': '100BaseT',
  '10ge': '10GE',
  '1u': '1U',
  '2u': '2U',
  '3x74': '3x74',
  ap: 'AP',
  asic: 'ASIC',
  atm: 'ATM',
  ca: 'CA',
  cddi: 'CDDI',
  cpe: 'CPE',
  crt: 'CRT',
  dsl: 'DSL',
  dslam: 'DSLAM',
  dwdm: 'DWDM',
  fc: 'FC',
  fcoe: 'FCoE',
  fddi: 'FDDI',
  ip: 'IP',
  iptv: 'IPTV',
  iscsi: 'iSCSI',
  isdn: 'ISDN',
  jbod: 'JBOD',
  lan: 'LAN',
  lc: 'LC',
  lcd: 'LCD',
  mdu: 'MDU',
  moh: 'MoH',
  mpls: 'MPLS',
  oadm: 'OADM',
  odf: 'ODF',
  olt: 'OLT',
  ont: 'ONT',
  onu: 'ONU',
  otdr: 'OTDR',
  pbx: 'PBX',
  pc: 'PC',
  pda: 'PDA',
  pdu: 'PDU',
  psu: 'PSU',
  rf: 'RF',
  rj45: 'RJ45',
  roadm: 'ROADM',
  sc: 'SC',
  sfp: 'SFP',
  sip: 'SIP',
  ssl: 'SSL',
  stb: 'STB',
  stp: 'STP',
  tdm: 'TDM',
  tv: 'TV',
  ups: 'UPS',
  voip: 'VoIP',
  vpn: 'VPN',
  wlan: 'WLAN',
  www: 'WWW',
  // Cisco products and the acronyms in the Cisco set
  ace: 'ACE',
  aci: 'ACI',
  acs: 'ACS',
  adm: 'ADM',
  ars: 'ARS',
  as400: 'AS/400',
  asa: 'ASA',
  asr: 'ASR',
  ata: 'ATA',
  avs: 'AVS',
  axp: 'AXP',
  bbsm: 'BBSM',
  bts: 'BTS',
  callmanager: 'CallManager',
  cdm: 'CDM',
  dpt: 'DPT',
  fwsm: 'FWSM',
  iad: 'IAD',
  icm: 'ICM',
  ics: 'ICS',
  intelliswitch: 'IntelliSwitch',
  ios: 'IOS',
  iptc: 'IPTC',
  itp: 'ITP',
  localdirector: 'LocalDirector',
  longreach: 'LongReach',
  mas: 'MAS',
  mau: 'MAU',
  mcu: 'MCU',
  me: 'ME',
  meetingplace: 'MeetingPlace',
  mgc: 'MGC',
  mgx: 'MGX',
  mse: 'MSE',
  mxe: 'MXE',
  nac: 'NAC',
  nce: 'NCE',
  netflow: 'NetFlow',
  netranger: 'NetRanger',
  netsonar: 'NetSonar',
  ons: 'ONS',
  pad: 'PAD',
  pgw: 'PGW',
  pix: 'PIX',
  pmc: 'PMC',
  pxf: 'PXF',
  ratemux: 'RateMUX',
  slb: 'SLB',
  ssc: 'SSC',
  svx: 'SVX',
  tp: 'TP',
  transpath: 'TransPath',
  ubr: 'uBR',
  umg: 'UMG',
  upc: 'UPC',
  vax: 'VAX',
  vip: 'VIP',
  vsc: 'VSC',
  vss: 'VSS',
  wae: 'WAE',
  wism: 'WiSM',
  // Brands
  aws: 'AWS',
  checkpoint: 'Check Point',
  couchdb: 'CouchDB',
  crateio: 'Crate.io',
  dynamodb: 'DynamoDB',
  dynfi: 'DynFi',
  f5: 'F5',
  gcp: 'GCP',
  hbase: 'HBase',
  hp: 'HP',
  ibm: 'IBM',
  influxdb: 'InfluxDB',
  javascript: 'JavaScript',
  knexjs: 'Knex.js',
  leveldb: 'LevelDB',
  mariadb: 'MariaDB',
  memsql: 'MemSQL',
  mikrotik: 'MikroTik',
  mongodb: 'MongoDB',
  mysql: 'MySQL',
  neo4j: 'Neo4j',
  nuodb: 'NuoDB',
  nvidia: 'NVIDIA',
  openwrt: 'OpenWrt',
  opnsense: 'OPNsense',
  paloalto: 'Palo Alto',
  pfsense: 'pfSense',
  php: 'PHP',
  postgresql: 'PostgreSQL',
  pouchdb: 'PouchDB',
  pumpkindb: 'PumpkinDB',
  rds: 'RDS',
  rethinkdb: 'RethinkDB',
  rocksdb: 'RocksDB',
  rxdb: 'RxDB',
  scaledrone: 'ScaleDrone',
  sonicwall: 'SonicWall',
  sqldep: 'SQLdep',
  sqlite: 'SQLite',
  tplink: 'TP-Link',
  typescript: 'TypeScript',
  vmware: 'VMware',
  watchguard: 'WatchGuard',
  // Words the file names misspell or run together
  accesspoint: 'access point',
  congtent: 'content',
  sattelite: 'satellite',
  sosftware: 'software',
  storge: 'storage',
  wirelss: 'wireless',
};

// Whole file names that the word rules cannot write: the name has punctuation
// the file name cannot hold.
const NAMES: Readonly<Record<string, string>> = {
  'a-b-switch': 'A/B switch',
  'apache-httpd': 'Apache httpd',
  'cddi-fddi': 'CDDI/FDDI',
  'cisco-works': 'CiscoWorks',
  cplusplus: 'C++',
  'cs-mars': 'CS-MARS',
  csharp: 'C#',
  'csm-s': 'CSM-S',
  'csu-dsu': 'CSU/DSU',
  h323: 'H.323',
  'pad-x28': 'PAD X.28',
  'wi-fi-tag': 'Wi-Fi tag',
};

// Sets of products and brands, where every word takes a capital ("Apache
// Cassandra"); the other sets are things ("Wireless access point").
const TITLE_CASE_SETS: ReadonlySet<string> = new Set(['databases', 'platforms', 'languages']);
const FLAG_SETS: ReadonlySet<string> = new Set(['flags', 'flags_square']);

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
// A word from WORDS that brings its own capitals or punctuation ("iSCSI",
// "Crate.io") is written as it is; a spelling ("content") is a plain word.
const writtenAsIs = (word: string) => /[^a-z ]/.test(word);

// The words of one hyphen-separated piece of a file name. A piece that runs
// letters and digits together ("7500ars7513", "me1100") is split where they
// meet, unless the piece is a word of its own ("100baset", "neo4j").
const wordsOf = (piece: string): string[] => {
  if (WORDS[piece] !== undefined) {
    return [WORDS[piece]];
  }
  const parts = /^[a-z]+\d|^\d+[a-z]/.test(piece) ? (piece.match(/[a-z]+|\d+/g) ?? [piece]) : [piece];
  return parts.map((part) => WORDS[part] ?? part);
};

let regionNames: Intl.DisplayNames | null | undefined;
// The English name of a flag's ISO 3166 code, from the browser. Nothing for a
// code the browser does not know ("xx") or reads as another one: "su" comes
// back as Russia and "uk" as the United Kingdom, which is not what the file
// is named.
const regionName = (code: string): string | undefined => {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    } catch {
      regionNames = null;
    }
  }
  try {
    const canonical = Intl.getCanonicalLocales(`und-${code}`)[0];
    return canonical === `und-${code}` ? (regionNames?.of(code) ?? undefined) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The name the icon picker shows for the icon `file` of the set `set` (the
 * folder under icons/, as in ICON_SETS):
 *
 * 1. A flag is its country and its code, "Germany (DE)"; a code with no
 *    country of its own is the code, "XX".
 * 2. Hyphens become spaces, and a piece that runs letters and digits
 *    together is split where they meet: "7500ars7513" is "7500 ARS 7513".
 * 3. A word in WORDS is written as it is there: "atm" is "ATM", "mongodb"
 *    is "MongoDB". Any other word stays as the file has it.
 * 4. The first word takes a capital; in the sets of products and brands
 *    (databases, platforms, languages) every word does.
 * 5. A Cisco icon named by a bare model number says so: "Cisco 10700".
 */
export function iconDisplayName(set: string, file: string): string {
  if (FLAG_SETS.has(set)) {
    const code = file.toUpperCase();
    const country = /^[A-Z]{2}$/.test(code) ? regionName(code) : undefined;
    return country ? `${country} (${code})` : code;
  }
  if (NAMES[file] !== undefined) {
    return NAMES[file];
  }
  const words = file.split('-').filter(Boolean).flatMap(wordsOf);
  if (words.length === 0) {
    return file;
  }
  const titleCase = TITLE_CASE_SETS.has(set);
  const named = words.map((word, i) => (writtenAsIs(word) || (i > 0 && !titleCase) ? word : capital(word))).join(' ');
  return set === 'cisco' && /^\d+$/.test(words[0]) ? `Cisco ${named}` : named;
}
