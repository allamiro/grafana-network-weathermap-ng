#!/usr/bin/env node
/*
 * Generates testing/grafana/dashboards/wm-dwdm-ring.json: the DWDM transport
 * ring demo (#468). Six ROADMs in a ring, with in-line amplifier (ILA) huts
 * on the three longest hauls. Every fiber span is a link colored and labelled
 * by the per-channel receive power at its far end, in dBm, with span loss,
 * OSNR, pre-FEC BER and Q-factor in the tooltip and loss of signal as the
 * link status.
 *
 * Fed by simulateDWDM in testing/exporter/dwdm.go (wm_dwdm_rx_dbm,
 * wm_dwdm_span_loss_db, wm_dwdm_osnr_db, wm_dwdm_prefec_ber, wm_dwdm_q_db,
 * wm_dwdm_span_status). Panel and link defaults come from the animated
 * traffic demo, so run generate-animated-dashboard.py first if that changes.
 *
 * Usage: node testing/scripts/generate-dwdm-demo.js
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

// id, label, icon, x, y
const N = [
  ['roadm-1', 'ROADM-1', 'optical/roadm', 330, 120],
  ['ila-1', 'ILA-1', 'optical/amplifier', 625, 120],
  ['roadm-2', 'ROADM-2', 'optical/roadm', 920, 120],
  ['roadm-3', 'ROADM-3', 'optical/roadm', 1140, 435],
  ['ila-2', 'ILA-2', 'optical/amplifier', 1030, 600],
  ['roadm-4', 'ROADM-4', 'optical/roadm', 920, 760],
  ['roadm-5', 'ROADM-5', 'optical/roadm', 330, 760],
  ['ila-3', 'ILA-3', 'optical/amplifier', 220, 600],
  ['roadm-6', 'ROADM-6', 'optical/roadm', 110, 435],
];

// The ring, clockwise: A sends to Z on the "a-z" fiber, Z back to A on "z-a".
const L = [
  ['roadm-1', 'ila-1'],
  ['ila-1', 'roadm-2'],
  ['roadm-2', 'roadm-3'],
  ['roadm-3', 'ila-2'],
  ['ila-2', 'roadm-4'],
  ['roadm-4', 'roadm-5'],
  ['roadm-5', 'ila-3'],
  ['ila-3', 'roadm-6'],
  ['roadm-6', 'roadm-1'],
];

const nodes = N.map(([id, label, icon, x, y]) => {
  const n = clone(nodeT);
  Object.assign(n, { id: `node-${id}`, label, position: [x, y] });
  for (const k of Object.keys(n.anchors)) {
    n.anchors[k] = { numLinks: 0, numFilledLinks: 0 };
  }
  n.nodeIcon = { ...n.nodeIcon, src: `${ICON}${icon}.svg`, name: icon, size: { width: 40, height: 31 } };
  delete n.tooltipMetrics;
  delete n.statusQuery;
  delete n.nodeStatusColorTarget;
  return n;
});
const byId = Object.fromEntries(nodes.map((n) => [n.id.slice(5), n]));

const links = L.map(([a, z]) => {
  const span = `${a}<->${z}`;
  const l = clone(linkT);
  l.id = `link-${span}`;
  // Side A is the light A sends to Z, read at Z; side Z the light back to A.
  l.sides.A = {
    ...l.sides.A,
    query: `RX ${span} a-z`,
    bandwidth: 0,
    anchor: 0,
    directionLabel: `Rx at ${byId[z].label}`,
  };
  l.sides.Z = {
    ...l.sides.Z,
    query: `RX ${span} z-a`,
    bandwidth: 0,
    anchor: 0,
    directionLabel: `Rx at ${byId[a].label}`,
  };
  delete l.sides.A.portLabel;
  delete l.sides.Z.portLabel;
  l.units = 'dBm';
  l.stroke = 5;
  // The worst of each reading over the window (instant queries, see below).
  l.tooltipMetrics = [
    ['Span loss (max)', 'LOSS', 'dB'],
    ['OSNR (min)', 'OSNR', 'dB'],
    ['Pre-FEC BER (max)', 'BER', 'sci'],
    ['Q-factor (min)', 'Q', 'dB'],
  ].map(([label, key, units]) => ({
    label,
    queryA: `${key} ${span} a-z`,
    queryZ: `${key} ${span} z-a`,
    units,
  }));
  l.statusQuery = `LOS ${span}`;
  l.statusDownColor = '#F2495C';
  byId[a].anchors['0'].numLinks++;
  byId[z].anchors['0'].numLinks++;
  return l;
});
// Embed the final node objects (anchor counts included) in each link.
for (const l of links) {
  const [a, z] = l.id.slice(5).split('<->');
  l.nodes = [byId[a], byId[z]];
}

const panel = clone(panelT);
panel.title = 'DWDM ring: receive power per span (dBm), worst over the window';
panel.gridPos = { h: 26, w: 24, x: 0, y: 0 };
const range = { instant: false, range: true };
// Value Display Mode = Min (below) takes the lowest receive power of each fiber,
// and the lowest status, so a span that lost its light reads DOWN until the
// event leaves the window. For the tooltip readings the worst is the highest
// loss and BER but the lowest OSNR and Q, so they are instant queries that
// take that worst over the whole range themselves.
const instant = { instant: true, range: false };
panel.targets = [
  { expr: 'wm_dwdm_rx_dbm', legendFormat: 'RX {{span}} {{direction}}', ...range },
  { expr: 'wm_dwdm_span_status', legendFormat: 'LOS {{span}}', ...range },
  { expr: 'max_over_time(wm_dwdm_span_loss_db[$__range])', legendFormat: 'LOSS {{span}} {{direction}}', ...instant },
  { expr: 'min_over_time(wm_dwdm_osnr_db[$__range])', legendFormat: 'OSNR {{span}} {{direction}}', ...instant },
  { expr: 'max_over_time(wm_dwdm_prefec_ber[$__range])', legendFormat: 'BER {{span}} {{direction}}', ...instant },
  { expr: 'min_over_time(wm_dwdm_q_db[$__range])', legendFormat: 'Q {{span}} {{direction}}', ...instant },
].map((t, i) => ({
  ...panelT.targets[0],
  refId: String.fromCharCode(65 + i),
  ...t,
}));

const wm = panel.options.weathermap;
wm.id = 'wm-dwdm-ring';
wm.nodes = nodes;
wm.links = links;
// Per-channel receive power at an amplifier's input: below -25 dBm the
// channel runs out of OSNR margin, -25 to -22 dBm is low margin, -22 to
// -8 dBm normal, and -8 dBm and above overloads the preamplifier.
wm.scale = [
  { percent: -100, color: '#F2495C' },
  { percent: -25, color: '#FF9830' },
  { percent: -22, color: '#73BF69' },
  { percent: -8, color: '#A352CC' },
];
wm.settings.colorScaleMode = 'value';
wm.settings.link = {
  ...wm.settings.link,
  signedValues: true,
  defaultUnits: 'dBm',
  linkDecimals: 1,
  valueMappingMode: 'min',
  // Scrub the window to watch the degrading span drift and the cut happen.
  timeline: { enabled: true },
};
// Animation stays on for the down-link treatment (✕ badges and DOWN). With no
// bandwidth there is no utilization, so no dots move, and the legend that
// explains them is off.
wm.settings.animation = { ...wm.settings.animation, enabled: true, showLegend: false };
wm.settings.panel = { ...wm.settings.panel, panelSize: { width: 1250, height: 870 } };
delete wm.settings.panel.backgroundImage;
wm.settings.scale = {
  ...wm.settings.scale,
  title: 'Rx power',
  scaleUnit: 'dBm',
  position: { x: 44, y: 36 },
  size: { width: 40, height: 140 },
};

const dash = {
  ...tmpl,
  uid: 'wm-dwdm-ring',
  title: 'DWDM Demo — Transport ring (span loss, OSNR, LOS)',
  description:
    'A DWDM ring of six ROADMs with in-line amplifiers. Each span is colored and labelled by the worst per-channel receive power at its far end over the window (Value Display Mode = Min); the tooltip has the worst span loss, OSNR, pre-FEC BER and Q-factor. ROADM-2 to ROADM-3 degrades slowly in one fiber for 50 minutes of every hour, and ROADM-6 to ROADM-1 loses signal for 3 minutes at minute 20 of every hour.',
  tags: ['weathermap', 'demo', 'optical', 'dwdm', 'dbm'],
  time: { from: 'now-30m', to: 'now' },
  panels: [panel],
  version: 1,
};
delete dash.id;
fs.writeFileSync(path.join(DASH_DIR, 'wm-dwdm-ring.json'), JSON.stringify(dash, null, 2) + '\n');
console.log(`wrote wm-dwdm-ring.json: ${nodes.length} nodes, ${links.length} links`);
