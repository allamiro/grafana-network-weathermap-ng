#!/usr/bin/env node
/*
 * Generates the MPLS core demo (#557), twice: with traffic animation
 * (testing/grafana/dashboards/wm-mpls-core.json) and without
 * (wm-mpls-core-static.json), so both render paths are exercised.
 *
 * A service provider's backbone: four P routers on 100G links (two parallel
 * ones between P-ATL and P-DAL), four PE routers and six customer sites of
 * three L3VPN customers, each VPN carried by an RSVP-TE LSP per direction
 * with a primary and a hot-standby backup path. Every link is colored by
 * utilization and labelled with its traffic each way, with its operational
 * status as the link status. Core and PE links show the RSVP-TE LSPs riding
 * them and their discards in the tooltip; customer access links show the
 * traffic on their VPN's primary and backup LSPs, so a reroute shows there.
 *
 * Fed by simulateMPLS in testing/exporter/sim/mpls.js. Panel and link defaults
 * come from the animated traffic demo, so run generate-animated-dashboard.py
 * first if that changes.
 *
 * Usage: node testing/scripts/generate-mpls-demo.js
 */
const fs = require('fs');
const path = require('path');

const DASH_DIR = path.join(__dirname, '..', 'grafana', 'dashboards');
const tmpl = JSON.parse(fs.readFileSync(path.join(DASH_DIR, 'wm-animated-traffic.json'), 'utf8'));
const panelT = tmpl.panels[0];
const wmT = panelT.options.weathermap;
const nodeT = wmT.nodes[0];
const linkT = wmT.links[0];
const ICON = 'public/plugins/tamirsuliman-weathermap-panel/icons/';
const clone = (o) => JSON.parse(JSON.stringify(o));
const G = 1e9;

// id (the exporter's name, lower case), icon, x, y
const N = [
  ['globex-chi', 'cisco/router-in-building', 1040, 80],
  ['pe-chi', 'cisco/router', 800, 80],
  ['acme-hq', 'cisco/router-in-building', 75, 240],
  ['p-nyc', 'cisco/carrier-routing-system', 450, 240],
  ['p-chi', 'cisco/carrier-routing-system', 800, 240],
  ['acme-dc', 'cisco/router-in-building', 1175, 240],
  ['pe-nyc', 'cisco/router', 240, 370],
  ['pe-dal', 'cisco/router', 1010, 370],
  ['globex-ny', 'cisco/router-in-building', 75, 500],
  ['p-atl', 'cisco/carrier-routing-system', 450, 500],
  ['p-dal', 'cisco/carrier-routing-system', 800, 500],
  ['initech-dal', 'cisco/router-in-building', 1175, 500],
  ['initech-mia', 'cisco/router-in-building', 220, 660],
  ['pe-mia', 'cisco/router', 450, 660],
];

// Core links: A, Z, the interfaces at each end, and the link offset of the
// two parallel P-ATL <-> P-DAL links. All 100G.
const CORE = [
  ['p-nyc', 'p-chi', '', 'Hu0/0/0/0', 'Hu0/0/0/0'],
  ['p-nyc', 'p-atl', '', 'Hu0/0/0/1', 'Hu0/0/0/1'],
  ['p-chi', 'p-dal', '', 'Hu0/0/0/1', 'Hu0/0/0/1'],
  ['p-atl', 'p-dal', '/1', 'Hu0/2/0/0', 'Hu0/2/0/0', -14],
  ['p-atl', 'p-dal', '/2', 'Hu0/2/0/1', 'Hu0/2/0/1', 14],
];
// PE uplinks, 100G: PE-NYC and PE-DAL are dual-homed.
const UPLINKS = [
  ['pe-nyc', 'p-nyc'],
  ['pe-nyc', 'p-atl'],
  ['pe-chi', 'p-chi'],
  ['pe-dal', 'p-chi'],
  ['pe-dal', 'p-dal'],
  ['pe-mia', 'p-atl'],
];
// Customer access: CE, PE, capacity, the VPN's far site, and the LSP that
// carries what this site sends and the one that brings what it receives.
const ACCESS = [
  ['acme-hq', 'pe-nyc', 100 * G, 'acme-dc', 'acme:nyc->dal', 'acme:dal->nyc'],
  ['globex-ny', 'pe-nyc', 40 * G, 'globex-chi', 'globex:ny->chi', 'globex:chi->ny'],
  ['globex-chi', 'pe-chi', 40 * G, 'globex-ny', 'globex:chi->ny', 'globex:ny->chi'],
  ['acme-dc', 'pe-dal', 100 * G, 'acme-hq', 'acme:dal->nyc', 'acme:nyc->dal'],
  ['initech-dal', 'pe-dal', 40 * G, 'initech-mia', 'initech:dal->mia', 'initech:mia->dal'],
  ['initech-mia', 'pe-mia', 40 * G, 'initech-dal', 'initech:mia->dal', 'initech:dal->mia'],
];

const upper = (id) => id.toUpperCase();

const nodes = N.map(([id, icon, x, y]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id}`, label: upper(id), position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 40, height: 40 } };
  delete n.tooltipMetrics;
  n.statusQuery = `STATUS ${upper(id)}`;
  n.nodeStatusColorTarget = 'both';
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

const baseLink = (a, z, name, cap) => {
  const l = clone(linkT);
  l.id = `link-${name}`;
  l.stroke = 5;
  l.units = 'bps';
  l.statusQuery = `LINK ${name}`;
  l.statusDownColor = '#8F3BB8';
  delete l.tooltipMetrics;
  l.sides.A = { ...l.sides.A, query: `${name} a-z`, bandwidth: cap, anchor: 0, directionLabel: `to ${upper(z)}` };
  l.sides.Z = { ...l.sides.Z, query: `${name} z-a`, bandwidth: cap, anchor: 0, directionLabel: `to ${upper(a)}` };
  delete l.sides.A.portLabel;
  delete l.sides.Z.portLabel;
  byId[a].anchors['0'].numLinks++;
  byId[z].anchors['0'].numLinks++;
  l.nodes = [a, z];
  return l;
};
// What core and PE links show in the tooltip: the LSPs riding them each way
// and the packets the sending end drops.
const transitMetrics = (name) => [
  // A count: no decimal places (#557).
  { label: 'RSVP-TE LSPs', queryA: `LSPS ${name} a-z`, queryZ: `LSPS ${name} z-a`, units: 'none', decimals: 0 },
  { label: 'Discards', queryA: `DISC ${name} a-z`, queryZ: `DISC ${name} z-a`, units: 'pps' },
];

const coreLinks = CORE.map(([a, z, suffix, portA, portZ, offset]) => {
  const name = `${a}<->${z}${suffix}`;
  const l = baseLink(a, z, name, 100 * G);
  l.stroke = 7;
  l.sides.A.portLabel = portA;
  l.sides.Z.portLabel = portZ;
  if (offset) {
    l.linkOffset = offset;
  }
  l.tooltipMetrics = transitMetrics(name);
  return l;
});
const uplinks = UPLINKS.map(([a, z]) => {
  const name = `${a}<->${z}`;
  const l = baseLink(a, z, name, 100 * G);
  l.tooltipMetrics = transitMetrics(name);
  return l;
});
const accessLinks = ACCESS.map(([ce, pe, cap, far, sends, receives]) => {
  const name = `${ce}<->${pe}`;
  const l = baseLink(ce, pe, name, cap);
  l.stroke = 4;
  // Name the sides after the VPN's other site: what goes to it and what
  // comes from it.
  l.sides.A.directionLabel = `to ${upper(far)}`;
  l.sides.Z.directionLabel = `from ${upper(far)}`;
  l.sides.Z.portLabel = `${cap / G}G`;
  l.tooltipMetrics = ['primary', 'backup'].map((p) => ({
    label: `${p === 'primary' ? 'Primary' : 'Backup'} LSP`,
    queryA: `LSP ${sends} ${p}`,
    queryZ: `LSP ${receives} ${p}`,
    units: 'bps',
  }));
  return l;
});

const links = [...coreLinks, ...uplinks, ...accessLinks];
for (const l of links) {
  l.nodes = l.nodes.map((id) => byId[id]);
}

const range = { instant: false, range: true };
const targets = [
  { expr: 'wm_mpls_link_bps', legendFormat: '{{link}} {{direction}}' },
  { expr: 'wm_mpls_link_up', legendFormat: 'LINK {{link}}' },
  { expr: 'wm_mpls_device_up', legendFormat: 'STATUS {{device}}' },
  { expr: 'wm_mpls_link_lsps', legendFormat: 'LSPS {{link}} {{direction}}' },
  { expr: 'wm_mpls_link_discards_pps', legendFormat: 'DISC {{link}} {{direction}}' },
  { expr: 'wm_mpls_lsp_bps', legendFormat: 'LSP {{lsp}} {{path}}' },
].map((t, i) => ({ ...panelT.targets[0], refId: String.fromCharCode(65 + i), ...range, ...t }));

const DESCRIPTION =
  'A service provider MPLS core: four P routers on 100G links, four PE routers and six sites of three L3VPN customers, each VPN on an RSVP-TE LSP per direction with a primary and a hot-standby backup path. Links are colored by utilization; core and PE links show their RSVP-TE LSPs and discards in the tooltip, customer links the traffic on their primary and backup LSP. One hour is one day. Every hour: the P-NYC to P-CHI fiber is cut (minutes 30 to 37), fast reroute carries the LSPs around it for a minute and the head ends then switch to their backup LSPs, emptying the primary path; PE-MIA reloads (minutes 42 to 46); and at the evening peak a live stream from the CDN behind P-CHI fills P-CHI to P-DAL (minutes 49 to 57).';

function dashboard(animated) {
  const panel = clone(panelT);
  panel.title = `MPLS core: traffic per link, RSVP-TE LSPs and fast reroute${animated ? '' : ' (no animation)'}`;
  panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
  panel.targets = targets;
  const wm = panel.options.weathermap;
  wm.id = animated ? 'wm-mpls-core' : 'wm-mpls-core-static';
  wm.nodes = nodes;
  wm.links = animated ? links : links.map((l) => ({ ...l, statusBlink: false }));
  wm.settings.link = {
    ...wm.settings.link,
    valueMappingMode: 'last',
    defaultUnits: 'bps',
    linkDecimals: 1,
    labelCollision: true,
    // The ATL-DAL pair's port labels each on its outer side (#557).
    portLabelsOutside: true,
    // Scrub the window to replay the hour's faults.
    timeline: { enabled: true },
  };
  // The animation legend is off, for a clearer map.
  wm.settings.animation = { ...wm.settings.animation, enabled: animated, showLegend: false };
  wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1250, height: 850 } };
  delete wm.settings.panel.backgroundImage;
  wm.settings.scale = {
    ...wm.settings.scale,
    title: 'Utilization',
    position: { x: 2, y: 2 },
    // Short enough to end above ACME-HQ on a wide panel, where the map is
    // drawn the panel's full height (#722).
    size: { width: 30, height: 110 },
  };
  const dash = {
    ...tmpl,
    uid: wm.id,
    title: `MPLS Demo — Core with RSVP-TE LSPs, fast reroute and a PE outage${animated ? '' : ' (static)'}`,
    description: animated ? DESCRIPTION : `${DESCRIPTION} This copy has traffic animation off.`,
    tags: ['weathermap', 'demo', 'mpls', 'scenario', ...(animated ? ['animation'] : ['static'])],
    time: { from: 'now-1h', to: 'now' },
    panels: [panel],
    version: 1,
  };
  delete dash.id;
  return dash;
}

for (const animated of [true, false]) {
  const dash = dashboard(animated);
  fs.writeFileSync(path.join(DASH_DIR, `${dash.uid}.json`), JSON.stringify(dash, null, 2) + '\n');
  console.log(`wrote ${dash.uid}.json: ${nodes.length} nodes, ${links.length} links`);
}
